"""Setup / data-reference masters (kantor, warehouse, department, GL, taxes...).

Now service-layer: the legacy setup_*_display/_create/_update/_delete/_otorisasi
stored procedures are gone (PostgreSQL move — no stored programs). List behavior
keeps the legacy FieldName combo semantics the FE relies on:
  field2=AllAktif  -> status_aktif=1 AND status_otorisasi=1
  field2=All       -> everything with status_data=1
  field2=StatusOtorisasi -> filter by q2
q1 LIKE-matches the id column and the name column.

Grid decoration aliases re-created from the legacy display SPs:
  departments  -> nama_department_parent
  gl-accounts  -> keterangan_account_class (static class labels),
                 keterangan_account_flag (ref_umum_detil 00004)
  taxes        -> account_name_sales_tax / account_name_purchase_tax (COA names)

Legacy quirk kept: /setup/terms has no DELETE (the setup_terms_delete SP never
existed in this DB); rows are effectively removed by soft-deleting via SQL.
"""
import calendar
from datetime import date

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.company import create_company, list_companies
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.models import RefUmumDetil
from ..core.params import map_payload
from ..core.registry import register_io
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    commit_or_400,
    ctx,
    envelope,
    insert_row,
    next_id,
    row_to_json,
    set_authorized,
    soft_delete,
    update_row,
)

router = APIRouter()

CLASS_LABELS = {
    "1": "Aset", "2": "Kewajiban", "3": "Modal",
    "4": "Pendapatan", "5": "Harga Pokok", "6": "Beban",
}


async def _list(
    path_table: str, id_col: str, name_col: str | None,
    field2: str, q1: str, q2: str, kantor: str, cabang: str,
    session: AsyncSession, *, kantor_only: bool = False, order: str | None = None,
    columns: tuple[str, ...] | None = None, page: int = 1, page_size: int = 25,
) -> tuple[list[dict], int]:
    """Slim paginated list: returns (rows, total). `columns` projects the
    SELECT down to the columns the grid/form read (None = full row)."""
    tbl = await get_table(path_table)
    conds = [tbl.c.id_kantor == kantor]
    # setup_day_off (dan warisan lain yang sama) tidak punya status_data —
    # filter soft-delete cuma boleh dipasang kalau kolomnya ada
    if "status_data" in tbl.c:
        conds.append(tbl.c.status_data == 1)
    if field2 == "AllAktif":
        if "status_aktif" in tbl.c:  # setup_terms/setup_taxes/... lack the column
            conds.append(tbl.c.status_aktif == 1)
        conds.append(tbl.c.status_otorisasi == 1)
    elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
        conds.append(tbl.c.status_otorisasi == int(q2))
    if q1:
        like = [tbl.c[id_col].ilike(f"%{q1}%")]
        if name_col:
            like.append(tbl.c[name_col].ilike(f"%{q1}%"))
        conds.append(or_(*like))
    total = await session.scalar(
        select(func.count()).select_from(tbl).where(*conds)
    ) or 0
    sel_cols = [tbl.c[c] for c in columns if c in tbl.c] if columns else []
    stmt = (select(*sel_cols) if sel_cols else select(tbl)).where(*conds)
    stmt = stmt.order_by(tbl.c[order or id_col]).limit(int(page_size)).offset((page - 1) * int(page_size))
    res = await session.execute(stmt)
    return [row_to_json(dict(r._mapping)) for r in res], int(total)


def register_setup(
    path: str, table: str, id_col: str, *,
    name_col: str | None = None,
    required: tuple[str, ...] | None = None,
    kantor_only: bool = False,
    allow_delete: bool = True,
    list_cols: tuple[str, ...] = (),
    ref_code: str | None = None,
    id_width: int = 5,
    pre_save=None,
):
    """`ref_code` mirrors the legacy *_create SP: when set, an empty id is
    allocated from the ref_sys counter (setup_kantor/CBG assigns the branch
    code itself — the old SP had no IDCabang param at all). `id_width` is the
    counter's zero-pad width (6 for id_cabang, 5 for most legacy masters).

    `pre_save(values, kantor, session)` runs after mapping on BOTH create and
    update — used by /setup/journals to reject akun default jurnal codes that
    are not posting leaves (addition 2026-12-09)."""
    required = required if required is not None else (id_col,)
    @router.get(path)
    async def lst(
        field2: str = Query("AllAktif"),
        q1: str = Query(""),
        q2: str = Query(""),
        q3: str = Query(""),
        page: int = Query(1, ge=1),
        page_size: int = Query(25, ge=1, le=200),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        rows, total = await _list(table, id_col, name_col, field2, q1, q2, kantor, cabang,
                                  session, kantor_only=kantor_only,
                                  columns=list_cols or None, page=page, page_size=page_size)
        rows = await _decorate(table, rows, kantor, session)
        return {"rows": rows, "total": total, "page": page, "page_size": page_size,
                "result_sets": 1}

    @router.post(path)
    async def create(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        kantor, cabang = ctx(user)
        values = await map_payload(body, table, None)
        ident = str(values.get(id_col, "") or "").strip()
        if not ident and ref_code:
            ident = await next_id(session, kantor, ref_code, table, id_col, width=id_width)
            values[id_col] = ident
        if not ident:
            raise ApiLogicError(f"field '{id_col}' is required")
        tbl = await get_table(table)
        dup = await session.scalar(
            select(func.count()).select_from(tbl).where(
                tbl.c.id_kantor == kantor, tbl.c[id_col] == ident, tbl.c.status_data == 1
            )
        )
        if dup:
            raise ApiLogicError("ID already exists.")
        for f in required:
            if not str(values.get(f, "") or "").strip():
                raise ApiLogicError(f"field '{f}' is required")
        if pre_save:
            await pre_save(values, kantor, session)
        await pre_create(table, values, kantor, session)
        await insert_row(session, table, values, user)
        await commit_or_400(session)
        return envelope(id_register=ident)

    @router.put(path)
    async def upd(
        body: dict = Body(...),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        values = await map_payload(body, table, None)
        ident = str(values.get(id_col, "") or "").strip()
        ident_col = None
        if table == "setup_gl_master":
            # setup_gl_master PK is reg_no (db/pg/schema.sql) while account_no
            # is a mutable code — locate the row by RegNumber (the FE edit form
            # prefills it read-only) so renaming No. Akun edits that row
            # instead of 404-ing on the new number (or worse: silently updating
            # the row that already owns it). Without RegNumber (older FE build)
            # fall back to the legacy "ID immutable" semantics.
            reg = str(values.pop("reg_no", "") or "").strip()
            new_no = str(values.get("account_no", "") or "").strip()
            if not new_no:
                raise ApiLogicError("No. Akun wajib diisi")
            if reg:
                kantor, _ = ctx(user)
                tbl = await get_table(table)
                conds = [tbl.c.id_kantor == kantor, tbl.c.account_no == new_no,
                         tbl.c.status_data == 1]
                try:
                    reg_int = int(float(reg))
                except ValueError:
                    raise ApiLogicError(f"RegNumber tidak valid: {reg!r}")
                conds.append(tbl.c.reg_no != reg_int)  # int col: bind MUST be int
                if await session.scalar(select(func.count()).select_from(tbl).where(*conds)):
                    raise ApiLogicError(f"No. Akun '{new_no}' sudah dipakai akun lain.")
                values["account_no_flag"] = new_no  # legacy mirror (pre_create)
                ident, ident_col = reg_int, "reg_no"
        if not ident:
            raise ApiLogicError(f"field '{id_col}' is required")
        if pre_save:
            await pre_save(values, ctx(user)[0], session)
        await update_row(session, table, id_col, ident, values, user,
                         ident_col=ident_col)
        await commit_or_400(session)
        return envelope(id_register=str(ident))

    if allow_delete:
        @router.delete(f"{path}/{{row_id}}")
        async def dele(
            row_id: str,
            user: dict = Depends(get_current_user),
            session: AsyncSession = Depends(get_session),
        ):
            await soft_delete(session, table, id_col, row_id, user,
                              )
            await commit_or_400(session)
            return envelope(id_register=row_id)

    @router.post(f"{path}/{{row_id}}/authorize")
    async def authorize(
        row_id: str,
        body: dict = Body(default={"status": 1}),
        user: dict = Depends(get_current_user),
        session: AsyncSession = Depends(get_session),
    ):
        await set_authorized(session, table, id_col, row_id, user, int(body.get("status", 1)),
                             )
        await commit_or_400(session)
        return envelope(id_register=row_id)

    register_io(path, kind="setup", table=table, id_col=id_col, name_col=name_col,
                list_cols=list_cols, required=required)


async def pre_create(table: str, values: dict, kantor: str, session: AsyncSession) -> None:
    """setup_gl_master primary key includes reg_no — the legacy create SP
    assigned max(reg_no)+1; do the same here. Also mirror account_no_flag."""
    if table == "setup_kantor":
        # SP setup_kantor_create: an active branch never carries a non-aktif date.
        if str(values.get("status_aktif", "") or "").strip() in ("1", "true", "True"):
            values["tanggal_non_aktif"] = None
        return
    if table != "setup_gl_master":
        return
    sg = await get_table("setup_gl_master")
    if not values.get("reg_no"):
        nxt = await session.scalar(
            select(func.coalesce(func.max(sg.c.reg_no), 0) + 1).where(sg.c.id_kantor == kantor)
        )
        values["reg_no"] = int(nxt)
    values.setdefault("account_no_flag", values.get("account_no", ""))


async def _decorate(table: str, rows: list[dict], kantor: str, session: AsyncSession) -> list[dict]:
    if not rows:
        return rows
    if table == "setup_department":
        names = {r["id_department"]: r.get("nama_department") for r in rows}
        for r in rows:
            r["nama_department_parent"] = names.get(r.get("id_department_parent") or "")
    elif table == "setup_gl_master":
        ru = await session.execute(
            select(RefUmumDetil.kode, RefUmumDetil.keterangan).where(
                RefUmumDetil.kode_referensi_umum == "00004"
            )
        )
        flags = {str(k): v for k, v in ru.all()}
        for r in rows:
            r["keterangan_account_class"] = CLASS_LABELS.get(str(r.get("account_class")))
            r["keterangan_account_flag"] = flags.get(str(r.get("account_flag") or ""))
    elif table == "setup_taxes":
        sg = await get_table("setup_gl_master")
        names = {
            str(r._mapping.account_no): r._mapping.account_name
            for r in (await session.execute(
                select(sg.c.account_no, sg.c.account_name).where(sg.c.id_kantor == kantor)
            ))
        }
        for r in rows:
            r["account_name_sales_tax"] = names.get(str(r.get("sales_tax_account") or ""))
            r["account_name_purchase_tax"] = names.get(str(r.get("purchase_tax_account") or ""))
    return rows


# ---------- companies (multi-company management) ---------------------------
# NB: the company SWITCH endpoint lives under /api/auth/company (login-only,
# no module ACL — everyone needs the header switcher). These two are the
# admin management side: browse all companies + create a new one. Creating
# bootstraps the new kantor exactly like the startup seed does (period
# windows, default COA, employee types) — see core/company.py.

@router.get("/setup/companies")
async def companies_list(user: dict = Depends(get_current_user),
                         session: AsyncSession = Depends(get_session)):
    return {"rows": await list_companies(session)}


@router.post("/setup/companies")
async def companies_create(body: dict = Body(...), user: dict = Depends(get_current_user),
                           session: AsyncSession = Depends(get_session)):
    """Admin-only: creating a company rewrites the global kantor table, not
    just the caller's company row — keep it in admin hands (same guard as
    Setup>Users)."""
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="admin only")
    kantor = await create_company(session, user, body)
    await commit_or_400(session)
    return envelope(id_register=kantor)


# ---------- entity wiring ----------
# list_cols = grid columns + decoration sources + edit-form prefill columns;
# entities with no FE page (item-categories, working-areas, employees) keep
# the full select. Audit/geo columns are never selected by a list.

# NB: kode cabang is system-assigned, never typed — the legacy SP
# setup_kantor_create has no IDCabang param, it pulls the next code from the
# ref_sys 'CBG' counter and zero-pads to 6 (id_cabang is varchar(6)).
register_setup("/setup/warehouses", "setup_warehouse", "id_warehouse",
               name_col="warehouse_name",
               list_cols=("id_warehouse", "warehouse_name", "warehouse_type", "address",
                          "id_negara", "dati2", "kodepos", "person_in_charge", "deskripsi",
                          "status_aktif", "status_otorisasi"))
register_setup("/setup/departments", "setup_department", "id_department",
               name_col="nama_department", kantor_only=True,
               list_cols=("id_department", "id_department_parent", "nama_department",
                          "department_head", "department_sector", "deskripsi",
                          "status_aktif", "status_otorisasi"))
# analytic account (remake addition, bukan legacy — lihat analytic_account di
# schema.sql + bootstrap seed): penanda biaya per baris PO / invoice.
register_setup("/setup/analytic-accounts", "analytic_account", "id_analytic_account",
               name_col="nama_analytic_account", kantor_only=True,
               list_cols=("id_analytic_account", "nama_analytic_account", "deskripsi",
                          "status_aktif", "status_otorisasi"))
register_setup("/setup/gl-accounts", "setup_gl_master", "account_no",
               name_col="account_name", kantor_only=True,
               required=("account_no", "account_name", "account_class"),
               list_cols=("account_no", "reg_no", "account_class", "account_no_parent",
                          "account_no_flag", "account_name", "normal_balance", "gl_value",
                          "account_flag", "header_status", "deskripsi", "status_aktif", "status_otorisasi"))
@router.get("/setup/coa")
async def coa_board(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Payload halaman Chart of Accounts ala referensi AIS Web (sesi 31):
    semua akun hidup + saldo sisi normal per hari ini (induk = rollup subtree,
    sama dengan Neraca) + jejak create/update untuk panel Detail Akun.
    Filter/sort/paging dikerjakan FE — COA per kantor puluhan s/d ratusan
    baris, satu fetch cukup dan interaksinya instan."""
    from .reports import _apply_balances, _coa_accounts, _signed_balances
    kantor, cabang = ctx(user)
    today = date.today()
    accounts = await _coa_accounts(session, kantor)
    signed = await _signed_balances(session, kantor, cabang, today)
    _apply_balances(accounts, signed)
    by_no = {a.account_no: a for a in accounts}
    sg = await get_table("setup_gl_master")
    raw = (await session.execute(
        select(sg).where(sg.c.id_kantor == kantor, sg.c.status_data == 1)
        .order_by(sg.c.account_no)
    )).all()
    rows = []
    for r in raw:
        m = r._mapping
        no = str(m.account_no or "").strip()
        a = by_no.get(no)
        parent = str(m.account_no_parent or "").strip()
        rows.append({
            "account_no": no,
            "reg_no": m.reg_no,
            "account_name": m.account_name or "",
            "account_class": str(m.account_class or ""),
            "parent": parent,
            "parent_name": by_no[parent].account_name if parent in by_no else "",
            "header_status": int(m.header_status or 0),
            "normal_balance": (m.normal_balance or "D").upper(),
            "account_flag": str(m.account_flag or ""),
            "gl_value": str(m.gl_value or ""),
            "deskripsi": m.deskripsi or "",
            "status_aktif": int(m.status_aktif or 0),
            "level": (a.level + 1) if a else 1,
            "saldo": round(a.total, 2) if a else 0.0,
            "create_date": m.create_date.isoformat() if m.create_date else None,
            "create_user": m.create_user or "",
            "update_date": m.update_date.isoformat() if m.update_date else None,
            "update_user": m.update_user or "",
        })
    return {"as_of": today.isoformat(), "rows": rows}


register_setup("/setup/taxes", "setup_taxes", "tax_code",
               name_col="tax_name", kantor_only=True, required=("tax_code", "tax_name"),
               list_cols=("tax_code", "tax_name", "tax_rate", "deskripsi",
                          "sales_tax_account", "purchase_tax_account", "status_otorisasi"))
register_setup("/setup/item-units", "setup_item_unit", "kode",
               name_col="keterangan", kantor_only=True,
               list_cols=("kode", "keterangan", "deskripsi", "status_otorisasi"))
register_setup("/setup/item-categories", "setup_item_category", "kode",
               name_col="keterangan", kantor_only=True)
register_setup("/setup/working-areas", "setup_working_area", "id_area",
               name_col="nama_area")
register_setup("/setup/terms", "setup_terms", "id_terms",
               name_col="terms_name", kantor_only=True, allow_delete=False,
               list_cols=("id_terms", "terms_name", "if_paid_within", "discount",
                          "net_due_in", "cash_on_delivery", "deskripsi", "status_otorisasi"))
register_setup("/setup/employees", "setup_employee", "id_employee",
               name_col="employee_name", kantor_only=True,
               required=(),
               list_cols=("id_employee", "employee_name", "employee_type", "address",
                          "dati2", "kodepos", "id_negara", "no_telp", "no_hp", "email",
                          "status_aktif", "status_otorisasi"))
register_setup("/setup/employee-types", "setup_employee_type", "id_type",
               name_col="keterangan", kantor_only=True,
               list_cols=("id_type", "keterangan", "deskripsi", "status_otorisasi"))
# fixed-asset masters (routers/assets.py reads these for asset_type/fiscal info;
# both tables are kantor-scoped with no id_cabang column)
register_setup("/setup/fiscal-types", "setup_fixed_asset_fiscal_type", "id_fiscal_type", name_col="fiscal_type_name", required=("id_fiscal_type","fiscal_type_name"))
register_setup("/setup/asset-types", "setup_fixed_asset_type", "id_asset_type", name_col="asset_type_name", required=("id_asset_type","asset_type_name"))

# ---------------------------------------------------------------- journals
# Odoo-style journal master (addition 2026-12-02 — setup_journal +
# setup_journal_default ada di schema.sql & bootstrap seed.py). CRUD-nya
# generik; di bawah ada editor mapping kode_transaksi -> jurnal default yang
# dipakai core/posting.resolve_journal kalau dokumen tidak memilih sendiri.
async def _validate_journal_accounts(values: dict, kantor: str, session) -> None:
    """Akun default per jurnal (addition 2026-12-09): kalau diisi harus akun
    rincian posting yang hidup — sama aturan yang dipakai setup_references /
    item_gl_account (core/opening.py::_gl_leaf)."""
    from ..core.opening import _gl_leaf
    for col in ("acc_debit", "acc_credit"):
        acc = str(values.get(col, "") or "").strip()
        if acc:
            await _gl_leaf(session, kantor, acc)
        else:
            values[col] = None  # kosong = simpan NULL, bukan "" (parity refs)


register_setup("/setup/journals", "setup_journal", "journal_code",
               name_col="journal_name", kantor_only=True,
               required=("journal_code", "journal_name"),
               list_cols=("journal_code", "journal_name", "journal_type", "deskripsi",
                          "acc_debit", "acc_credit",
                          "status_aktif", "status_otorisasi"),
               pre_save=_validate_journal_accounts)

# Kode GL posting yang dikenal app (konstanta ada di call-site: doc_crud
# JINV/PINV, payments JPAY, assets FAS/DEPR/DSP, journal JU/OB, closing JCL —
# setup_transaksi legacy tidak dikonsumsi posting, jadi label diambil dari
# tabel kecil ini + kode yang benar-benar pernah dipakai di GL).
TRX_KODE_LABELS = {
    "JU": "Jurnal manual", "OB": "Saldo awal (opening balance)",
    "JCL": "Penutupan buku (closing)", "JINV": "Invoice penjualan",
    "PINV": "Invoice pembelian", "JPAY": "Pembayaran kas/bank",
    "FAS": "Akuisisi aset tetap", "DEPR": "Penyusutan aset", "DSP": "Disposisi aset",
}


@router.get("/setup/journal-defaults")
async def journal_defaults(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Baris editor mapping: union(kode known, kode pernah dipakai di GL, kode
    yang sudah dipetakan). journal_code kosong = belum dipetakan (posting
    jatuh ke GENERAL)."""
    kantor, _ = ctx(user)
    mt = await get_table("master_transaksi")
    sjd = await get_table("setup_journal_default")
    used = {str(r[0]) for r in await session.execute(
        select(mt.c.kode_transaksi).where(mt.c.id_kantor == kantor).distinct())}
    mapped = {str(r.kode_transaksi): str(r.journal_code or "")
              for r in (await session.execute(
                  select(sjd).where(sjd.c.id_kantor == kantor))).all()}
    rows = [{"kode_transaksi": kode,
             "label": TRX_KODE_LABELS.get(kode, ""),
             "journal_code": mapped.get(kode, "")}
            for kode in sorted(set(TRX_KODE_LABELS) | used | set(mapped))]
    return {"rows": rows}


@router.put("/setup/journal-defaults")
async def journal_defaults_save(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Bulk upsert: [{kode_transaksi, journal_code}] — journal_code kosong
    menghapus mapping (reset ke default GENERAL)."""
    from sqlalchemy import delete, insert, update
    kantor, _ = ctx(user)
    sjd = await get_table("setup_journal_default")
    sj = await get_table("setup_journal")
    active = {str(r[0]) for r in await session.execute(
        select(sj.c.journal_code).where(sj.c.id_kantor == kantor,
                                        sj.c.status_data == 1))}
    for row in body.get("rows") or []:
        kode = str(row.get("kode_transaksi") or "").strip().upper()
        jcode = str(row.get("journal_code") or "").strip().upper()
        if not kode:
            continue
        if jcode and jcode not in active:
            raise ApiLogicError(f"journal {jcode!r} tidak dikenal untuk kode {kode}")
        exists = await session.scalar(
            select(func.count()).select_from(sjd).where(
                sjd.c.id_kantor == kantor, sjd.c.kode_transaksi == kode)
        )
        if not jcode:
            if exists:
                await session.execute(delete(sjd).where(
                    sjd.c.id_kantor == kantor, sjd.c.kode_transaksi == kode))
        elif exists:
            await session.execute(update(sjd).where(
                sjd.c.id_kantor == kantor, sjd.c.kode_transaksi == kode
            ).values(journal_code=jcode))
        else:
            await session.execute(insert(sjd).values(
                id_kantor=kantor, kode_transaksi=kode, journal_code=jcode))
    await commit_or_400(session)
    return envelope(message="Mapping jurnal default disimpan.")


# ---------------------------------------------------------------------------
# Company GL defaults (setup_kantor_gl / setup_references) — the KREDIT side
# of the item opening-balance journal (core/opening.py). Legacy read
# setup_kantor_gl.gl_opening_balance per kantor+branch, then fell back to
# setup_references.acc_opening_balance; the remake exposes BOTH columns per
# kantor (setup_references is PK id_kantor only). Blank = demo default 3101.
# ---------------------------------------------------------------------------


async def _company_gl_row(session, kantor: str):
    skg = await get_table("setup_kantor_gl")
    ref = await get_table("setup_references")
    gl = (await session.execute(
        select(skg.c.gl_opening_balance).where(
            skg.c.id_kantor == kantor).limit(1)
    )).scalar()
    ro = (await session.execute(
        select(ref.c.acc_opening_balance).where(
            ref.c.id_kantor == kantor).limit(1)
    )).scalar()
    return str(gl or "").strip(), str(ro or "").strip()


@router.get("/setup/company-gl")
async def company_gl_get(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Akun saldo-awal efektif kantor: setup_kantor_gl.gl_opening_balance >
    setup_references.acc_opening_balance > default demo (3101)."""
    from ..core.opening import DEFAULT_CONTRA_ACCOUNT
    kantor, _ = ctx(user)
    gl, ref = await _company_gl_row(session, kantor)
    effective = gl or ref or DEFAULT_CONTRA_ACCOUNT
    sg = await get_table("setup_gl_master")
    name = await session.scalar(
        select(sg.c.account_name).where(
            sg.c.id_kantor == kantor, sg.c.account_no == effective)
    )
    return {"gl_opening_balance": gl or None,
            "acc_opening_balance_ref": ref or None,
            "effective": effective, "effective_name": name,
            "default": DEFAULT_CONTRA_ACCOUNT}


@router.put("/setup/company-gl")
async def company_gl_put(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Set kantor default KREDIT untuk jurnal saldo awal item. Kosong =
    hapus preferensi (jatuh ke setup_references/demo)."""
    from ..core.opening import _gl_leaf
    kantor, cabang = ctx(user)
    acc = str(body.get("gl_opening_balance") or "").strip() or None
    skg = await get_table("setup_kantor_gl")
    row = (await session.execute(
        select(skg).where(skg.c.id_kantor == kantor).limit(1)
    )).first()
    if acc:
        await _gl_leaf(session, kantor, acc)  # must be an existing posting leaf
        if row is None:
            await session.execute(insert(skg).values(
                id_kantor=kantor, id_cabang=cabang, gl_opening_balance=acc)
            )
        else:
            await session.execute(update(skg).where(
                skg.c.id_kantor == kantor, skg.c.id_cabang == row._mapping.id_cabang
            ).values(gl_opening_balance=acc))
    elif row is not None:
        await session.execute(update(skg).where(
            skg.c.id_kantor == kantor, skg.c.id_cabang == row._mapping.id_cabang
        ).values(gl_opening_balance=None))
    await commit_or_400(session)
    return envelope(message="Akun saldo awal kantor disimpan.", id_register=kantor)


# ---------------------------------------------------------------------------
# "Akun Default" global (addition 2026-12-09) — halaman settings ala Odoo:
# section Company / Taxation / Currency / Fixed Assets / Project / Item
# Default Account disimpan per kantor di setup_references (tier GLOBAL dari
# rantai resolusi core/accounts.py; akun "wajah jurnal" seperti Piutang/
# Penjualan per jurnal diatur terpisah di form Journal, setup_journal.
# acc_debit/acc_credit). read_all/save_all menegakkan leaf+exist.
# ---------------------------------------------------------------------------

@router.get("/setup/accounts")
async def accounts_defaults_get(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    from ..core.accounts import read_all
    kantor, _ = ctx(user)
    return await read_all(session, kantor)


@router.put("/setup/accounts")
async def accounts_defaults_put(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    from ..core.accounts import save_all
    kantor, _ = ctx(user)
    values = body.get("values") if isinstance(body.get("values"), dict) else body
    n = await save_all(session, kantor, values or {})
    await commit_or_400(session)
    return envelope(message="Akun default tersimpan.", id_register=kantor)


# ---------------------------------------------------------------------------
# Periode akuntansi terbuka (addition 2026-12-09) — jendela dokumen yang boleh
# dibuat/diubah, disimpan di system_date baris 'EOM' per kantor
# (core/service.period_window → check_period memblokir "date outside the open
# accounting period"). Sebelum ada endpoint ini satu-satunya cara geser jendela
# adalah SQL manual. Aturan: window SELALU sebulan penuh (mulai tanggal 1,
# berakhir akhir bulan) — mengikuti konvensi legacy FOM..EOM, bukan tanggal bebas.
# GET  /setup/period -> {date_01, date_02, days}
# PUT  /setup/period {date_01, date_02}  (keduanya wajib; tanggal clamp ke 1..akhir bulan)
# ---------------------------------------------------------------------------

def _month_window(raw, *, end=False) -> date | None:
    """Parse yyyy-mm-dd lalu paksa ke bulan penuh: awal=tanggal 1,
    akhir=hari terakhir bulan itu. '' / None -> None."""
    s = str(raw or "").strip()[:10]
    if not s:
        return None
    try:
        d = date.fromisoformat(s)
    except ValueError:
        raise ApiLogicError(f"tanggal '{raw}' tidak valid (pakai yyyy-mm-dd)")
    if end:
        return d.replace(day=calendar.monthrange(d.year, d.month)[1])
    return d.replace(day=1)


async def _period_row(session, kantor: str):
    sd = await get_table("system_date")
    return (await session.execute(
        select(sd).where(sd.c.id_kantor == kantor, sd.c.id_date == "EOM")
    )).first()


@router.get("/setup/period")
async def period_get(
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, _ = ctx(user)
    row = await _period_row(session, kantor)
    if row is None or row._mapping.date_01 is None or row._mapping.date_02 is None:
        raise ApiLogicError("periode akuntansi belum dikonfigurasi untuk kantor ini")
    lo, hi = row._mapping.date_01, row._mapping.date_02
    return {"date_01": lo.isoformat(), "date_02": hi.isoformat(),
            "days": (hi - lo).days + 1}


@router.put("/setup/period")
async def period_put(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Geser jendela periode terbuka. Tanggal di-clamp ke bulan penuh (1 s/d
    akhir bulan) sehingga user tak bisa salah isi tanggal tengah bulan.
    Guard: window baru harus mengandung hari 'ini' tidak wajib — yang dilarang
    window terbalik (date_01 > date_02) dan mundur melewati jurnal yang sudah
    diposting (check_period menolak mutasi di luar window, tapi kita tak ingin
    window dibuka lalu data lama ikut 'terbuka' secara tak sengaja di tengah
    jalan). Validitas nomor: bulan harus >= bulan data terakhir? Tidak — legacy
    mengizinkan; kita cuma jaga urutan + bulan penuh + tidak melewati tahun
    closing (JCL) yang sudah diposting.
    """
    kantor, _ = ctx(user)
    lo = _month_window(body.get("date_01"), end=False)
    hi = _month_window(body.get("date_02"), end=True)
    if lo is None or hi is None:
        raise ApiLogicError("date_01 dan date_02 wajib diisi")
    if lo > hi:
        raise ApiLogicError(f"awal periode ({lo}) tidak boleh lewat akhir ({hi})")

    # guard: jangan tutup/mundur melewati tahun yang sudah di-closing (JCL aktif)
    row = await _period_row(session, kantor)
    if row is not None:
        cur_lo = row._mapping.date_01
        # membuka kembali periode SEBELUM window lama yang berisi jurnal penutupan
        # adalah red flag — tampilkan saja sebagai guard lunak: window baru tak boleh
        # menyertakan tanggal di mana closing berjalan. (closing = kode JCL no_dok JCL-YYYY)
        mt = await get_table("master_transaksi")
        closed = (await session.execute(
            select(func.distinct(func.extract("year", mt.c.tanggal_transaksi)))
            .where(mt.c.id_kantor == kantor, mt.c.kode_transaksi == "JCL",
                   mt.c.delete_date.is_(None))
        )).scalars().all()
        closed_years = {int(y) for y in closed if y}
        # window tak boleh menyertakan tahun yang JCL-nya masih hidup
        for yr in closed_years:
            if lo.year <= yr <= hi.year and (cur_lo is None or lo < cur_lo):
                raise ApiLogicError(
                    f"tahun {yr} sudah ditutup (jurnal JCL aktif) — unpost closing "
                    "di Laporan Neraca sebelum membuka periode ke/lewat tahun itu")

    sd = await get_table("system_date")
    if row is None:
        await session.execute(insert(sd).values(
            id_kantor=kantor, id_date="EOM", date_01=lo, date_02=hi))
    else:
        await session.execute(update(sd).where(
            sd.c.id_kantor == kantor, sd.c.id_date == "EOM"
        ).values(date_01=lo, date_02=hi))
    await commit_or_400(session)
    return envelope(message=f"Periode terbuka diubah ke {lo} s/d {hi}.",
                    id_register=kantor)


# ref_valuta / ref_negara / ref_dati2 are standalone legacy lookup tables (NOT
# ref_umum_detil). FE pickers hit this with SearchSelect's contract: q1 ILIKE
# Kode OR Keterangan + page/page_size envelope. Bootstrap seeds all three from
# core/ref_lokasi.py (rows extracted from the 2023 legacy backup).
_REF_TABLES = {"valuta": "ref_valuta", "negara": "ref_negara", "dati2": "ref_dati2"}


@router.get("/setup/lookups")
async def setup_lookups(
    name: str = Query(..., description="valuta | negara | dati2"),
    q1: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    table = _REF_TABLES.get(name.lower().strip())
    if table is None:
        raise ApiLogicError(f"lookup '{name}' tidak dikenal (valuta|negara|dati2)")
    tbl = await get_table(table)
    conds = []
    if q1:
        conds.append(or_(tbl.c["Kode"].ilike(f"%{q1}%"), tbl.c["Keterangan"].ilike(f"%{q1}%")))
    total = await session.scalar(select(func.count()).select_from(tbl).where(*conds)) or 0
    rows = (await session.execute(
        select(tbl.c["Kode"].label("kode"), tbl.c["Keterangan"].label("keterangan"))
        .where(*conds).order_by(tbl.c["Kode"]).limit(int(page_size)).offset((page - 1) * int(page_size))
    )).all()
    return {"rows": [dict(r._mapping) for r in rows], "total": total,
            "page": page, "page_size": page_size, "result_sets": 1}


@router.get("/setup/refs")
async def setup_refs(
    code: str = Query(..., min_length=1, max_length=5),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Dropdown values from ref_umum_detil (no SP for this in the legacy app).

    Frequently used codes: 00015 item types, 00016 inventory part types,
    00017 time units, 00001/00002 status flags, 00024 FOB.
    Ordered by Kode (the legacy `Nomor` column does not exist in this DB).
    """
    rows = (
        await session.execute(
            select(RefUmumDetil.kode, RefUmumDetil.keterangan)
            .where(RefUmumDetil.kode_referensi_umum == code)
            .order_by(RefUmumDetil.kode)
        )
    ).all()
    return {"rows": [{"Kode": k, "Keterangan": ket} for k, ket in rows]}
