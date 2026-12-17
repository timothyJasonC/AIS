"""Manual GL journal (Jurnal Umum) — replacement for the broken legacy
`transaksi_general_entries_create` SP (it referenced a missing Setup_Transaksi).

Every row of master_transaksi is a balanced pair (acc_debit + acc_credit +
nominal), so custom journals can never unbalance the books — each line
balances by construction and the Balance Sheet plug stays consistent.

Scoped to the token's company (master_transaksi.id_kantor; id_cabang is a write-tag only):
  GET    /journal        newest-first list: from/to, kode, q (ket/no_dok/paket),
                         page/page_size; rows decorated with account names,
                         plus page totals (total_debit / total_kredit)
  GET    /journal/codes  distinct kode_transaksi for the filter dropdown
  POST   /journal        create a manual journal:
                         {tanggal_transaksi, kode_transaksi=JU, keterangan,
                          no_dokumen?, lines:[{acc_debit, acc_credit,
                                               nominal, keterangan?}]}
                         one MJE-nnnnn no_package per journal (ref_sys MJEN).
                         Accounts must exist for the kantor and not be group
                         headers. Deliberately NO period gate: opening-balance
                         entries are dated BEFORE the open EOM window by design
                         (Odoo does the same with its opening journal).
  DELETE /journal/{no_package}            void (status_transaksi=0) — since the
                         2026-11-21 adjustment ONLY RVL-* reversal packages may
                         be deleted here (that is the undo path for a reverse).
                         Real journals are never deleted: use POST .../reverse,
                         which keeps the original visible with status 2.
"""
import io as _io
import secrets
import time as _time
from datetime import date, datetime

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.db import get_session
from ..core.metadata import get_table
from ..core.posting import next_package, resolve_journal
from ..core.security import get_current_user
from ..core.service import ApiLogicError, commit_or_400, ctx, envelope, row_to_json
from ..core.uploadgrid import read_grid
from .io import _resp, _sheet, _short_err

router = APIRouter()

MANUAL_CODES = ("JU", "OB")  # Jurnal Umum / Opening Balance — deletable via this API


async def _gl_accounts(session, kantor: str) -> dict[str, dict]:
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg.c.account_no, sg.c.account_name, sg.c.header_status).where(
            sg.c.id_kantor == kantor, sg.c.status_data == 1
        )
    )
    return {
        str(r._mapping.account_no).strip(): {
            "name": r._mapping.account_name,
            "header": int(r._mapping.header_status or 0),
        }
        for r in res
    }


@router.get("/journal")
async def journal_list(
    date_from: str = Query("", alias="from", description="yyyy-mm-dd inclusive"),
    date_to: str = Query("", alias="to"),
    kode: str = Query("", description="exact kode_transaksi"),
    no_dokumen: str = Query("", description="exact no_dokumen (jurnal terkait satu dokumen)"),
    q: str = Query("", description="ILIKE keterangan / no_dokumen / no_package"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    conds = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1]
    if date_from:
        conds.append(mt.c.tanggal_transaksi >= date.fromisoformat(date_from))
    if date_to:
        conds.append(mt.c.tanggal_transaksi <= date.fromisoformat(date_to))
    if kode:
        conds.append(mt.c.kode_transaksi == kode)
    if no_dokumen:
        conds.append(mt.c.no_dokumen == no_dokumen)
    if q:
        conds.append(
            or_(mt.c.keterangan.ilike(f"%{q}%"),
                mt.c.no_dokumen.ilike(f"%{q}%"),
                mt.c.no_package.ilike(f"%{q}%"))
        )
    total = await session.scalar(
        select(func.count()).select_from(mt).where(*conds)
    ) or 0
    res = await session.execute(
        select(mt).where(*conds)
        .order_by(mt.c.tanggal_transaksi.desc(), mt.c.no_package.desc(), mt.c.reg_no.desc())
        .limit(page_size).offset((page - 1) * page_size)
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    accounts = await _gl_accounts(session, kantor)
    for r in rows:
        r["acc_debit_name"] = accounts.get(str(r.get("acc_debit") or "").strip(), {}).get("name")
        r["acc_credit_name"] = accounts.get(str(r.get("acc_credit") or "").strip(), {}).get("name")
    page_debit = sum(float(r["nominal"] or 0) for r in rows if r.get("acc_debit"))
    page_kredit = sum(float(r["nominal"] or 0) for r in rows if r.get("acc_credit"))
    return {
        "rows": rows, "total": int(total), "page": page, "page_size": page_size,
        "page_total_debit": round(page_debit, 2), "page_total_kredit": round(page_kredit, 2),
    }


@router.get("/journal/codes")
async def journal_codes(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, _ = ctx(user)
    mt = await get_table("master_transaksi")
    res = await session.execute(
        select(mt.c.kode_transaksi).where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1)
        .group_by(mt.c.kode_transaksi).order_by(mt.c.kode_transaksi)
    )
    return {"rows": [{"kode": r._mapping.kode_transaksi} for r in res]}


@router.get("/journal/entry/{no_package}")
async def journal_entry_detail(
    no_package: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Satu ENTRI jurnal utuh — dipakai list 'Jurnal Umum' untuk melihat rincian
    debit/kredit. Satu entri = semua baris dengan (kode_transaksi + no_dokumen +
    tanggal) yang sama: dokumen (JINV/PINV/...) memposting beberapa paket
    sekaligus (penjualan, PPN, HPP) yang di Odoo tampil sebagai satu entry; jurnal
    manual (MJE-nnnnn) selalu satu paket. Entri tanpa no_dokumen fallback ke
    no_package saja."""
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    # status 2 = jurnal asli yang sudah di-reverse: tetap bisa dibuka supaya
    # halaman entri bisa menampilkan pill "Dibalik" + stepper reversal (sesi 32);
    # kaki-kakinya ikut status yang sama agar tabel tidak kosong.
    seed = (await session.execute(
        select(mt).where(mt.c.id_kantor == kantor, mt.c.no_package == no_package,
                         mt.c.status_transaksi.in_((1, 2)))
    )).first()
    if seed is None:
        raise HTTPException(status_code=404, detail="journal entry not found")
    s = seed._mapping
    dok = str(s.no_dokumen or "").strip()
    conds = [mt.c.id_kantor == kantor, mt.c.status_transaksi == s.status_transaksi,
             mt.c.kode_transaksi == s.kode_transaksi]
    if dok:
        conds += [mt.c.no_dokumen == dok, mt.c.tanggal_transaksi == s.tanggal_transaksi]
    else:
        conds.append(mt.c.no_package == no_package)
    res = await session.execute(select(mt).where(*conds).order_by(mt.c.no_package, mt.c.reg_no))
    rows = [row_to_json(dict(r._mapping)) for r in res]
    accounts = await _gl_accounts(session, kantor)
    total = 0.0
    for r in rows:
        total += float(r.get("nominal") or 0)
        r["acc_debit_name"] = accounts.get(str(r.get("acc_debit") or "").strip(), {}).get("name")
        r["acc_credit_name"] = accounts.get(str(r.get("acc_credit") or "").strip(), {}).get("name")
    manual = s.kode_transaksi in MANUAL_CODES or any(
        str(r["no_package"]).startswith("MJE-") for r in rows
    )
    # reversal lineage (sesi reverse 2026-11-13): this package IS a reversal of X
    # when its legs carry no_package_reverse = X; it was reversed BY Y when any
    # still-tracked package lists this one as its reversal.
    # NB: journal_reverse menulis no_package_reverse di DUA sisi (cermin DAN
    # asli). Pembedanya status: asli yang sudah dibalik = status 2, jadi field
    # itu berarti "dibalik OLEH pkg", bukan "reversal DARI pkg" (sesi 32).
    if s.status_transaksi == 2:
        reversed_of = ""
        reversed_by = str(s.no_package_reverse or "").strip()
    else:
        reversed_of = str(s.no_package_reverse or "").strip()
        reversed_by = ""
    if not reversed_of and not reversed_by:
        rev_row = (await session.execute(
            select(mt.c.no_package).where(mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                                          mt.c.no_package_reverse == no_package)
            .limit(1))).first()
        if rev_row is None:  # mirror legs may already be voided; also check status 2
            rev_row = (await session.execute(
                select(mt.c.no_package).where(mt.c.id_kantor == kantor,
                                              mt.c.no_package_reverse == no_package)
                .limit(1))).first()
        reversed_by = str(rev_row._mapping.no_package if rev_row else "")
    can_reverse = bool(manual and not reversed_of and not reversed_by)
    return {
        "header": {
            "no_package": no_package,
            "kode_transaksi": s.kode_transaksi,
            "tanggal_transaksi": s.tanggal_transaksi,
            "no_dokumen": s.no_dokumen,
            "keterangan": s.keterangan,
            "manual": manual,
            "reversed_of": reversed_of,
            "reversed_by": reversed_by,
            "can_reverse": can_reverse,
        },
        "lines": rows,
        "total": round(total, 2),  # tiap baris balance -> debit total = kredit total
    }


async def _next_package(session, kantor: str) -> str:
    """ref_sys counter MJEN -> MJE-00001 style package numbers (shared shape with
    the legacy counter system; master_transaksi itself has no sequence)."""
    ref = await get_table("ref_sys")
    pk = [ref.c.id_kantor == kantor, ref.c.id_cabang == "000000",
          ref.c.id_ref == "MJEN", ref.c.id_produk == "00000"]
    row = (await session.execute(
        select(ref.c.data_counter).where(*pk).with_for_update()
    )).first()
    if row is None:
        counter = 0
        await session.execute(insert(ref).values(
            id_kantor=kantor, id_cabang="000000", id_ref="MJEN", id_produk="00000",
            data_counter=0, data_value="0", deskripsi="Manual Journal Counter",
        ))
    else:
        counter = int(row.data_counter or 0)
    counter += 1
    await session.execute(update(ref).where(*pk).values(data_counter=counter))
    return f"MJE-{counter:05d}"


@router.post("/journal")
async def journal_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    raw_date = str(body.get("tanggal_transaksi") or "").strip()
    try:
        tgl = date.fromisoformat(raw_date[:10]) if raw_date else date.today()
    except ValueError:
        raise ApiLogicError(f"invalid tanggal_transaksi: {raw_date!r} (use yyyy-mm-dd)")
    kode = (str(body.get("kode_transaksi") or "JU").strip().upper())
    if not (1 <= len(kode) <= 6 and kode.isalnum()):
        raise ApiLogicError("kode_transaksi must be 1-6 letters/digits")
    ket = str(body.get("keterangan") or "").strip()
    no_dok = str(body.get("no_dokumen") or "").strip()
    lines = body.get("lines") or []
    if not isinstance(lines, list) or not lines:
        raise ApiLogicError("at least one journal line is required")

    accounts = await _gl_accounts(session, kantor)
    clean_lines = []
    for i, ln in enumerate(lines, start=1):
        d = str(ln.get("acc_debit") or "").strip()
        c = str(ln.get("acc_credit") or "").strip()
        try:
            nominal = round(float(ln.get("nominal") or 0), 2)
        except (TypeError, ValueError):
            raise ApiLogicError(f"line {i}: nominal must be a number")
        if not d or not c:
            raise ApiLogicError(f"line {i}: acc_debit and acc_credit are required")
        if d == c:
            raise ApiLogicError(f"line {i}: acc_debit and acc_credit must differ")
        if nominal <= 0:
            raise ApiLogicError(f"line {i}: nominal must be > 0")
        for acc in (d, c):
            info = accounts.get(acc)
            if info is None:
                raise ApiLogicError(f"line {i}: account {acc} not found for kantor {kantor}")
            if info["header"]:
                raise ApiLogicError(f"line {i}: account {acc} is a group header, post on a leaf account")
        clean_lines.append((d, c, nominal, str(ln.get("keterangan") or "").strip() or ket))

    # jurnal ala Odoo (2026-12-02): body.journal overriding; kosong = mapping
    # kode_transaksi default dari setup_journal (lihat core/posting.resolve_journal)
    jcode = await resolve_journal(session, kantor, kode, str(body.get("journal") or ""))
    mt = await get_table("master_transaksi")
    pkg = await _next_package(session, kantor)
    base_reg = int(await session.scalar(
        select(func.coalesce(func.max(mt.c.reg_no), 0)).where(mt.c.id_kantor == kantor)
    ) or 0)
    now = datetime.now()
    userid, username = user.get("sub", ""), user.get("fullname", "")
    for i, (d, c, nominal, ln_ket) in enumerate(clean_lines, start=1):
        await session.execute(insert(mt).values(
            id_kantor=kantor, id_cabang=cabang, flag_status=0, userid=userid, username=username,
            tanggal_transaksi=tgl, reg_no=base_reg + i, no_package=pkg,
            no_package_reverse="", kode_transaksi=kode,
            no_account_debit="", no_account_credit="",
            acc_debit=d, acc_credit=c, no_dokumen=no_dok or pkg,
            nominal=nominal, keterangan=ln_ket, status_transaksi=1,
            journal_code=jcode, create_date=now, create_user=userid,
        ))
    await commit_or_400(session)
    return envelope(id_register=pkg)


@router.delete("/journal/{no_package}")
async def journal_delete(
    no_package: str,
    kode: str = Query("", description="deprecated — tidak dipakai lagi"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Jurnal TIDAK BOLEH dihapus (adjustment 2026-11-21) — pembatalan jurnal
    lewat POST /journal/{pkg}/reverse, yang menyisakan jejak audit. Endpoint ini
    hanya tersisa sebagai UNDO reverse: hapus paket RVL-* memunculkan kembali
    jurnal aslinya (status 2 -> 1) persis seperti reverse yang tidak pernah
    terjadi."""
    kantor, _ = ctx(user)
    if not no_package.startswith("RVL-"):
        raise HTTPException(
            status_code=400,
            detail="jurnal tidak boleh dihapus — gunakan Reverse (entri cermin). "
                   "Hanya paket reversal RVL-* yang bisa dihapus untuk membatalkan sebuah reverse.",
        )
    mt = await get_table("master_transaksi")
    res = await session.execute(
        update(mt).where(mt.c.id_kantor == kantor, mt.c.no_package == no_package)
        .values(status_transaksi=0, delete_user=user.get("sub", ""), delete_date=datetime.now())
    )
    if not res.rowcount:
        raise HTTPException(status_code=404, detail="journal not found")
    # REVERSE-parity (sesi 2026-11-13): deleting an RVL-* reversal package is
    # the undo path for a reverse — the reversed original (status_transaksi=2)
    # goes back to active, exactly as if the reverse never happened.
    if no_package.startswith("RVL-"):
        orig = (str((await session.execute(
            select(mt.c.no_package_reverse).where(
                mt.c.id_kantor == kantor, mt.c.no_package == no_package)
            .limit(1)))
            .scalar() or "")).strip()
        if orig:
            await session.execute(
                update(mt).where(mt.c.id_kantor == kantor, mt.c.no_package == orig,
                                 mt.c.status_transaksi == 2)
                .values(status_transaksi=1, no_package_reverse="",
                        update_user=user.get("sub", ""), update_date=datetime.now())
            )
    await commit_or_400(session)
    return envelope(id_register=no_package)


# ------------------------------------------------------- reverse (parity 2026-11-13)
# Legacy Pages/Transaction/Reverse.aspx -> SP transaksi_reverse_create which
# cancelled a posted journal: every active leg (status_transaksi=1) was copied
# as a MIRROR with the nominal sign-flipped, then the original legs were set to
# status_transaksi=2 (an audit-visible "reversed" state, never 0).
# Remake port with two deliberate deviations:
#   * the mirror SWAPS acc_debit/acc_credit (same net effect on reports, but
#     the T-account layout stays all-positive and readable);
#   * NO period gate — the whole journal module is deliberately gate-free
#     (opening balances predate the EOM window by design), unlike documents.
# Only manual journals (JU/OB / MJE-*, same guard as DELETE) can be reversed;
# document journals are cancelled via the document's Batal Otorisasi, which
# also rolls back payments/consumed marks — reverse here would desync those.
# RVL-* packages are themselves not reversible (ping-pong guard), but can be
# deleted (see journal_delete above — deleting a reversal revives the original).

@router.post("/journal/{no_package}/reverse")
async def journal_reverse(
    no_package: str,
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    legs = (await session.execute(
        select(mt).where(mt.c.id_kantor == kantor, mt.c.no_package == no_package,
                         mt.c.status_transaksi == 1)
    )).all()
    if not legs:
        raise HTTPException(status_code=404, detail=(
            "jurnal tidak ditemukan — sudah batal/reversed, atau bukan jurnal aktif"))
    kode = str(legs[0]._mapping.kode_transaksi or "").strip()
    if kode not in MANUAL_CODES and not no_package.startswith("MJE-") \
            and not no_package.startswith("OB-"):
        raise HTTPException(status_code=400, detail=(
            "hanya jurnal manual (JU/OB atau paket MJE-/OB-xxxxx) yang bisa di-reverse "
            "dari sini; jurnal dokumen dibatalkan lewat tombol Batal Otorisasi dokumennya"))
    if any(str(r._mapping.no_package_reverse or "").strip() for r in legs):
        raise HTTPException(status_code=400, detail=(
            f"paket {no_package} adalah hasil reversal atau sudah pernah di-reverse "
            "— tidak bisa di-reverse lagi"))

    pkg = await next_package(session, kantor, "RVLN", "RVL")
    # reversal mengikuti jurnal baris aslinya (fallback mapping kode — lihat
    # core/posting.resolve_journal)
    jcode = str(legs[0]._mapping.journal_code or "").strip() or \
        await resolve_journal(session, kantor, kode)
    base_reg = int(await session.scalar(
        select(func.coalesce(func.max(mt.c.reg_no), 0)).where(mt.c.id_kantor == kantor)
    ) or 0)
    now = datetime.now()
    userid, username = user.get("sub", ""), user.get("fullname", "")
    for i, r in enumerate(legs, start=1):
        m = r._mapping
        base_reg += 1
        await session.execute(insert(mt).values(
            id_kantor=kantor, id_cabang=cabang, flag_status=0, userid=userid, username=username,
            tanggal_transaksi=m.tanggal_transaksi, reg_no=base_reg, no_package=pkg,
            no_package_reverse=no_package, kode_transaksi=m.kode_transaksi,
            no_account_debit="", no_account_credit="",
            acc_debit=m.acc_credit, acc_credit=m.acc_debit,  # SWAP = mirror
            no_dokumen=m.no_dokumen or pkg, nominal=m.nominal,
            keterangan=("Reversal " + str(m.keterangan or "")).strip(),
            status_transaksi=1, journal_code=jcode,
            create_date=now, create_user=userid,
        ))
    await session.execute(
        update(mt).where(mt.c.id_kantor == kantor, mt.c.no_package == no_package,
                         mt.c.status_transaksi == 1)
        .values(status_transaksi=2, no_package_reverse=pkg,
                update_user=userid, update_date=now)
    )
    await commit_or_400(session)
    return envelope(id_register=pkg, message=f"Jurnal {no_package} dibalik — reversal {pkg}")


# ------------------------------------------------------------- import / export
# Import is INSERT-only with hard anti-double-posting guards (accounting rule:
# a posted journal is never silently modified — hence no update/void checklist):
#   * explicit no_package that already exists (status=1)  -> row SKIPPED
#   * identical active leg (kode+tanggal+dokumen+pair+nominal) -> row SKIPPED
# Rows sharing one no_package become one entry; blank no_package rows each get
# a fresh MJE-nnnnn. Same dry-run pattern as routers/io.py (preview -> token).

IMPORT_CAP = 5000
JPENDING: dict[str, dict] = {}
JALIAS = {
    "no_package": "no_package", "paket": "no_package", "no jurnal": "no_package",
    "no. jurnal": "no_package",
    "tanggal_transaksi": "tanggal_transaksi", "tanggal": "tanggal_transaksi",
    "kode_transaksi": "kode_transaksi", "kode": "kode_transaksi",
    "no_dokumen": "no_dokumen", "dokumen": "no_dokumen", "no. dokumen": "no_dokumen",
    "acc_debit": "acc_debit", "debit": "acc_debit", "akun debit": "acc_debit",
    "acc_credit": "acc_credit", "kredit": "acc_credit", "akun kredit": "acc_credit",
    "nominal": "nominal", "jumlah": "nominal", "amount": "nominal",
    "keterangan": "keterangan",
}


def _jdate(raw):
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    s = str(raw or "").strip()
    try:
        return date.fromisoformat(s)
    except ValueError:
        try:
            d, m, y = s.split("/")
            return date(int(y), int(m), int(d))
        except ValueError:
            raise ApiLogicError(f"tanggal {s!r} tidak valid (pakai yyyy-mm-dd)")


@router.get("/journal/export")
async def journal_export(
    date_from: str = Query("", alias="from"),
    date_to: str = Query("", alias="to"),
    kode: str = Query(""),
    q: str = Query(""),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    conds = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1]
    if date_from:
        conds.append(mt.c.tanggal_transaksi >= date.fromisoformat(date_from))
    if date_to:
        conds.append(mt.c.tanggal_transaksi <= date.fromisoformat(date_to))
    if kode:
        conds.append(mt.c.kode_transaksi == kode)
    if q:
        conds.append(or_(mt.c.keterangan.ilike(f"%{q}%"),
                         mt.c.no_dokumen.ilike(f"%{q}%"),
                         mt.c.no_package.ilike(f"%{q}%")))
    res = await session.execute(
        select(mt).where(*conds)
        .order_by(mt.c.tanggal_transaksi.desc(), mt.c.no_package.desc(), mt.c.reg_no.desc())
        .limit(IMPORT_CAP)
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    accounts = await _gl_accounts(session, kantor)
    for r in rows:
        r["acc_debit_name"] = accounts.get(str(r.get("acc_debit") or "").strip(), {}).get("name")
        r["acc_credit_name"] = accounts.get(str(r.get("acc_credit") or "").strip(), {}).get("name")
    cols = ["tanggal_transaksi", "no_package", "kode_transaksi", "no_dokumen",
            "acc_debit", "acc_debit_name", "acc_credit", "acc_credit_name",
            "keterangan", "nominal"]
    wb = Workbook()
    _sheet(wb, "Jurnal", cols, rows)
    return _resp(wb, f"jurnal_{date.today().isoformat()}.xlsx")


@router.get("/journal/import/template")
async def journal_import_template(user: dict = Depends(get_current_user)):
    wb = Workbook()
    _sheet(wb, "Jurnal", ["tanggal_transaksi", "kode_transaksi", "no_package", "no_dokumen",
                          "acc_debit", "acc_credit", "nominal", "keterangan"], [])
    info = wb.create_sheet("Info")
    info.append(["kolom", "catatan"])
    for c in info[1]:
        c.font = Font(bold=True)
    info.append(["format", "upload menerima .xlsx ATAU .csv (pemisah koma / titik-koma); baris 1 = header"])
    for row in [
        ("tanggal_transaksi", "wajib; yyyy-mm-dd"),
        ("kode_transaksi", "opsional (default JU); 1-6 huruf/angka"),
        ("no_package", "opsional; baris dengan paket sama = SATU entri. Paket yang sudah "
                       "diposting -> baris dilewati (guard)"),
        ("no_dokumen", "opsional"),
        ("acc_debit / acc_credit", "wajib; kode akun rincian (bukan akun induk)"),
        ("nominal", "wajib; angka > 0, tiap baris otomatis balance"),
        ("keterangan", "opsional"),
    ]:
        info.append(row)
    return _resp(wb, "template_jurnal.xlsx")


@router.post("/journal/import/preview")
async def journal_import_preview(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, _ = ctx(user)
    content = await file.read()
    try:
        grid = read_grid(file.filename, content)
    except Exception:
        raise ApiLogicError("file bukan Excel (.xlsx) atau CSV yang valid")
    if not grid or not grid[0]:
        raise ApiLogicError("sheet pertama kosong / tanpa header")
    canon, unknown = {}, []
    for i, h in enumerate(grid[0]):
        key = str(h).strip().lower() if h is not None else ""
        if not key:
            continue
        col = JALIAS.get(key)
        if col:
            canon[i] = col
        else:
            unknown.append(str(h))
    have = set(canon.values())
    for need in ("tanggal_transaksi", "acc_debit", "acc_credit", "nominal"):
        if need not in have:
            raise ApiLogicError(f"file wajib punya kolom header '{need}'")

    accounts = await _gl_accounts(session, ctx(user)[0])
    mt = await get_table("master_transaksi")
    verdicts, payload = [], []
    counts = {"insert": 0, "skip": 0, "error": 0}
    for n, raw in enumerate(grid[1:], start=2):
        if raw is None or all(v is None or (isinstance(v, str) and not v.strip()) for v in raw):
            continue
        vals = {col: (raw[i] if i < len(raw) else None) for i, col in canon.items()}
        errs, action = [], "error"
        tgl = kode = None
        d = c = ""
        nominal = 0.0
        try:
            tgl = _jdate(vals.get("tanggal_transaksi"))
            d = str(vals.get("acc_debit") or "").strip()
            c = str(vals.get("acc_credit") or "").strip()
            try:
                nominal = round(float(str(vals.get("nominal") or 0).replace(",", ".")), 2)
            except ValueError:
                raise ApiLogicError(f"nominal {str(vals.get('nominal'))!r} tidak valid")
            kode = (str(vals.get("kode_transaksi") or "JU").strip().upper() or "JU")
            if not (1 <= len(kode) <= 6 and kode.isalnum()):
                raise ApiLogicError(f"kode {kode!r} harus 1-6 huruf/angka")
            if not d or not c:
                raise ApiLogicError("acc_debit & acc_credit wajib")
            if d == c:
                raise ApiLogicError("acc_debit dan acc_credit tidak boleh sama")
            if nominal <= 0:
                raise ApiLogicError("nominal harus > 0")
            for acc in (d, c):
                info = accounts.get(acc)
                if info is None:
                    raise ApiLogicError(f"akun {acc} tidak dikenal untuk kantor ini")
                if info["header"]:
                    raise ApiLogicError(f"akun {acc} adalah akun induk (header), posting di akun rincian")
        except ApiLogicError as ex:
            errs.append(ex.message)

        dok = str(vals.get("no_dokumen") or "").strip()
        pkg = str(vals.get("no_package") or "").strip()
        entry = pkg or f"__row{n}"
        if not errs:
            if pkg:
                dup = await session.scalar(
                    select(func.count()).select_from(mt).where(
                        mt.c.id_kantor == kantor, mt.c.no_package == pkg,
                        mt.c.status_transaksi == 1)
                ) or 0
                if dup:
                    action, _ = "skip", errs.append(
                        f"paket {pkg} sudah diposting — dilewati (guard anti dobel-posting)")
            if action == "error" and not errs:
                same = [mt.c.id_kantor == kantor, mt.c.status_transaksi == 1,
                        mt.c.kode_transaksi == kode, mt.c.tanggal_transaksi == tgl,
                        mt.c.acc_debit == d, mt.c.acc_credit == c, mt.c.nominal == nominal]
                same.append(mt.c.no_dokumen == dok if dok else mt.c.no_dokumen.is_(None))
                ident = await session.scalar(
                    select(func.count()).select_from(mt).where(*same)) or 0
                if ident:
                    action, _ = "skip", errs.append(
                        "baris identik sudah diposting — dilewati (guard anti dobel-posting)")
            if action == "error":
                action = "insert"
        counts[action] += 1
        verdicts.append({"n": n, "id": pkg or entry if pkg else kode, "action": action,
                         "messages": errs})
        payload.append({"n": n, "action": action, "entry": entry, "pkg": pkg,
                        "vals": {"tgl": tgl, "kode": kode, "dok": dok, "d": d, "c": c,
                                 "nominal": nominal,
                                 "ket": str(vals.get("keterangan") or "").strip()}})
    token = secrets.token_urlsafe(9)
    JPENDING[token] = {"rows": payload, "user_sub": user.get("sub", ""),
                       "created": _time.time()}
    return {"token": token, "unknown_columns": unknown, "rows": verdicts,
            "summary": counts}


@router.post("/journal/import/commit")
async def journal_import_commit(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    job = JPENDING.pop(str(body.get("token") or ""), None)
    if not job:
        raise ApiLogicError("token validasi tidak ditemukan — jalankan 'Validasi' lagi")
    if job["user_sub"] != user.get("sub", ""):
        raise ApiLogicError("token validasi bukan milik user ini")
    if _time.time() - job["created"] > 900:
        raise ApiLogicError("token validasi kedaluwarsa — jalankan 'Validasi' lagi")
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    base_reg = int(await session.scalar(
        select(func.coalesce(func.max(mt.c.reg_no), 0)).where(mt.c.id_kantor == kantor)
    ) or 0)
    groups: dict[str, dict] = {}
    for r in job["rows"]:
        if r["action"] != "insert":
            continue
        groups.setdefault(r["entry"], {"pkg": r["pkg"], "rows": []})["rows"].append(r["vals"])

    now = datetime.now()
    userid, username = user.get("sub", ""), user.get("fullname", "")
    inserted, results = 0, []
    jcache: dict[str, str] = {}  # jurnal per kode dari mapping default (import tidak punya picker)
    for key, g in groups.items():
        pkg = g["pkg"]
        try:
            async with session.begin_nested():
                if pkg:
                    dup = await session.scalar(
                        select(func.count()).select_from(mt).where(
                            mt.c.id_kantor == kantor, mt.c.no_package == pkg,
                            mt.c.status_transaksi == 1)
                    ) or 0
                    if dup:
                        raise ApiLogicError(
                            f"paket {pkg} sudah diposting (muncul setelah validasi) — grup dilewati")
                else:
                    pkg = await _next_package(session, kantor)
                for v in g["rows"]:
                    kode_str = str(v["kode"])
                    if kode_str not in jcache:
                        jcache[kode_str] = await resolve_journal(session, kantor, kode_str)
                    base_reg += 1
                    await session.execute(insert(mt).values(
                        id_kantor=kantor, id_cabang=cabang, flag_status=0, userid=userid, username=username,
                        tanggal_transaksi=v["tgl"], reg_no=base_reg, no_package=pkg,
                        no_package_reverse="", kode_transaksi=v["kode"],
                        no_account_debit="", no_account_credit="",
                        acc_debit=v["d"], acc_credit=v["c"], no_dokumen=v["dok"] or pkg,
                        nominal=v["nominal"], keterangan=v["ket"], status_transaksi=1,
                        journal_code=jcache[kode_str],
                        create_date=now, create_user=userid,
                    ))
                    inserted += 1
            results.append({"entry": pkg, "ok": True, "lines": len(g["rows"])})
        except Exception as ex:  # savepoint: a poisoned group never kills the rest
            results.append({"entry": g["pkg"] or key, "ok": False, "pesan": _short_err(ex)})
    await session.commit()
    failed = sum(1 for r in results if not r["ok"])
    return envelope(message=f"{inserted} baris jurnal diimpor, {failed} grup ditolak",
                    rows=results)
