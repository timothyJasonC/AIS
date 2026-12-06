"""Jurnal Saldo Awal item — port of the legacy "jurnal umum dari item" flow.

Legacy chain (verified against the old MariaDB dump 2026-12-04):
  Pages/Items.aspx act=4 (otorisasi) -> transaksi_item_opening_balance_create
  -> per item_opening_balance row (flag_data=0, status_otorisasi=0, current
  month): kode transaksi 007002000, DEBIT = item inventory account
  (item_gl_account.acc_item_inventory, fallback setup_references.acc_item_inventory),
  CREDIT = setup_kantor_gl.gl_opening_balance, nominal = qty x unit_price;
  master_transaksi_create -> module 007 (stock) + module 002 (GL). Update/delete
  cancelled via master_transaksi_cancel.

Remake adaptation (service layer, no stored programs):
  * trigger = the item AUTHORIZE endpoint (masters.py after_authorize hook):
    status 1 posts, status 0 voids the legs again (void_legs). The stock side
    already ran at create (core/stock apply_movements) — only the GL journal
    is added here; reports read master_transaksi directly (no gl_saldo).
  * kode_transaksi "OB" (TRX_KODE_LABELS / setup_journal_default already know
    it) instead of legacy's 007002000, package counter ref_sys OBIN -> OBI-nnnnn.
  * Legacy only posted rows inside the open EOM window and silently skipped
    the rest; the remake posts every opening row of the item (opening balances
    predate the window by design — same call journal.py makes for manual OB).
  * Legacy bug deliberately NOT ported: the old SP swallowed posting errors and
    still marked the rows authorized (jurnal hilang, status bohong). Here the
    whole authorize request fails atomically (ApiLogicError -> 400, rollback).
  * Deviation from legacy's status_transaksi=2 cancel: the remake voids with
    status 0 via void_legs (payments/closing do the same).
  * Idempotency marker = item_opening_balance.status_otorisasi (legacy
    semantics: "row sudah diposting") + "item belum punya jurnal OB aktif".
    Demo/seed rows arrive pre-marked with no journal, so an item without an
    active OB journal posts ALL its rows; afterwards only unmarked new rows.
"""
from __future__ import annotations

import datetime as dt
from decimal import Decimal

from sqlalchemy import func, select, update

from .metadata import get_table
from .posting import post_pairs, void_legs
from .service import ApiLogicError, ctx

OPENING_KODE = "OB"

# Demo-COA leaf fallbacks when neither item_gl_account nor the company
# references are configured (same v1-hardcode style as doc_crud's INV_* codes).
DEFAULT_STOCK_ACCOUNT = "1104"   # Persediaan Barang
DEFAULT_CONTRA_ACCOUNT = "3101"  # Modal Pemilik — saldo awal persediaan lawan akun ini


async def _gl_leaf(session, kantor: str, acc: str) -> str:
    """Validate a configured account: must exist, active-ish (status_data=1)
    and be a posting leaf, never a group header."""
    sg = await get_table("setup_gl_master")
    row = (await session.execute(
        select(sg.c.account_no, sg.c.header_status).where(
            sg.c.id_kantor == kantor, sg.c.account_no == acc, sg.c.status_data == 1)
    )).first()
    if row is None:
        raise ApiLogicError(f"akun GL {acc!r} tidak dikenal untuk kantor ini")
    if int(row.header_status or 0) == 1:
        raise ApiLogicError(f"akun GL {acc!r} adalah header, bukan akun posting")
    return acc


async def gl_leaf_or_none(session, kantor: str, acc: str) -> bool:
    """Soft check for setup forms (no exception)."""
    sg = await get_table("setup_gl_master")
    row = (await session.execute(
        select(sg.c.header_status).where(
            sg.c.id_kantor == kantor, sg.c.account_no == acc, sg.c.status_data == 1)
    )).first()
    return row is not None and int(row.header_status or 0) == 0


async def opening_accounts(session, kantor: str, item: str) -> tuple[str, str]:
    """(debit persediaan, kredit saldo awal) for one item's opening journal.

    debit : item_gl_account.acc_item_inventory > setup_references
            .acc_item_inventory > DEFAULT_STOCK_ACCOUNT ("1104")
    kredit: setup_kantor_gl.gl_opening_balance > setup_references
            .acc_opening_balance > DEFAULT_CONTRA_ACCOUNT ("3101")

    Configured values are validated (leaf + exists); blank config falls to the
    demo default. Mirrors the legacy SP chain plus a safe final fallback so
    fresh companies (no setup_kantor_gl row yet) still post.
    """
    igl = await get_table("item_gl_account")
    acc_item = (await session.execute(
        select(igl.c.acc_item_inventory).where(
            igl.c.id_kantor == kantor, igl.c.id_item == item,
            igl.c.acc_item_inventory.isnot(None), igl.c.acc_item_inventory != "")
        .order_by(igl.c.id_cabang).limit(1)
    )).scalar()

    ref = await get_table("setup_references")
    refrow = (await session.execute(
        select(ref.c.acc_item_inventory, ref.c.acc_opening_balance).where(
            ref.c.id_kantor == kantor).limit(1)
    )).first()
    ref_stock = str((refrow.acc_item_inventory if refrow else "") or "").strip()
    ref_open = str((refrow.acc_opening_balance if refrow else "") or "").strip()

    # setup_kantor_gl is keyed (kantor, cabang); prefer the branch-specific
    # configured account, then any branch that has one set (empty cells ignored)
    skg = await get_table("setup_kantor_gl")
    gl_open = (await session.execute(
        select(skg.c.gl_opening_balance).where(
            skg.c.id_kantor == kantor,
            skg.c.gl_opening_balance.isnot(None), skg.c.gl_opening_balance != "")
        .order_by(skg.c.id_cabang).limit(1)
    )).scalar()

    debit = str(acc_item or "").strip()
    if debit:
        await _gl_leaf(session, kantor, debit)
    elif ref_stock:
        await _gl_leaf(session, kantor, ref_stock)
        debit = ref_stock
    else:
        debit = DEFAULT_STOCK_ACCOUNT

    kredit = str(gl_open or "").strip()
    if kredit:
        await _gl_leaf(session, kantor, kredit)
    elif ref_open:
        await _gl_leaf(session, kantor, ref_open)
        kredit = ref_open
    else:
        kredit = DEFAULT_CONTRA_ACCOUNT
    return debit, kredit


async def post_item_opening(session, user: dict, item_id: str) -> dict:
    """Post every unposted opening-balance row of one item as balanced OB
    journal pairs. Returns {"posted", "skipped_zero", "packages",
    "acc_debit", "acc_credit"}. Caller owns the transaction."""
    from .stock import NON_STOCK_TYPES  # local: opening is imported by masters too

    kantor, _ = ctx(user)
    it = await get_table("item")
    hdr = (await session.execute(
        select(it.c.nama_item, it.c.item_type).where(
            it.c.id_kantor == kantor, it.c.id_item == item_id, it.c.status_data == 1)
    )).first()
    if hdr is None:
        raise ApiLogicError("item tidak ditemukan")
    if str(hdr.item_type or "").strip() in NON_STOCK_TYPES:
        # service/non-inventory never touch the warehouse — nothing to journal
        return {"posted": 0, "skipped_zero": 0, "packages": [],
                "acc_debit": "", "acc_credit": ""}

    mt = await get_table("master_transaksi")
    active = int(await session.scalar(
        select(func.count()).select_from(mt).where(
            mt.c.id_kantor == kantor, mt.c.kode_transaksi == OPENING_KODE,
            mt.c.no_dokumen == item_id, mt.c.status_transaksi == 1)
    ) or 0)

    ob = await get_table("item_opening_balance")
    # Only flag_data=1 rows feed the stock ledger (core/stock rebuild_stock and
    # _carry read exactly these), so journaling exactly them keeps GL Persediaan
    # == item.current_total. flag_data=0 rows are legacy transient/draft and are
    # ignored here (journaling them would debit inventory with no stock behind
    # it). This is the remake's divergence from the old SP, which used
    # flag_data=0 as its "opening" set because the old app had no flag_data=1.
    conds = [ob.c.id_kantor == kantor, ob.c.id_item == item_id, ob.c.flag_data == 1]
    if active:
        # sudah pernah di-post: hanya baris baru (belum ditandai) yang ikut
        conds.append(ob.c.status_otorisasi == 0)
    rows = (await session.execute(
        select(ob).where(*conds).order_by(ob.c.tanggal, ob.c.reg_no)
    )).all()

    debit, kredit = await opening_accounts(session, kantor, item_id)
    packages: list[str] = []
    skipped_zero = 0
    now_user = user.get("sub", "")
    for r in rows:
        m = r._mapping
        qty = Decimal(str(m.qty or 0))
        price = Decimal(str(m.unit_price or 0))
        nominal = (qty * price).quantize(Decimal("0.01"))
        if qty <= 0 or nominal <= 0:
            skipped_zero += 1  # opening tanpa nilai: tidak ada kaki jurnal
            continue
        ket = f"Saldo Awal Item {item_id}"
        if hdr.nama_item:
            ket = f"{ket} — {str(hdr.nama_item).strip()}"
        pkg = await post_pairs(
            session, user, tgl=m.tanggal, kode=OPENING_KODE, no_dok=item_id,
            lines=[(debit, kredit, float(nominal), ket)],
            counter_ref="OBIN", prefix="OBI",
        )
        packages.append(pkg)

    # mark processed rows (legacy semantics: status_otorisasi = "sudah diposting
    # ke GL"); zero-value rows are marked too so authorize stays idempotent
    if rows:
        mark_conds = [ob.c.id_kantor == kantor, ob.c.id_item == item_id,
                      ob.c.flag_data == 1, ob.c.status_otorisasi == 0]
        await session.execute(update(ob).where(*mark_conds).values(
            status_otorisasi=1, otorisasi_date=dt.datetime.now(),
            otorisasi_user=now_user,
        ))

    return {"posted": len(packages), "skipped_zero": skipped_zero,
            "packages": packages, "acc_debit": debit, "acc_credit": kredit}


async def void_item_opening(session, user: dict, item_id: str) -> int:
    """Un-authorize path: void the item's active OB legs and un-mark the rows
    so a re-authorize posts them again."""
    kantor, _ = ctx(user)
    n = await void_legs(session, user, kode=OPENING_KODE, no_dok=item_id)
    ob = await get_table("item_opening_balance")
    await session.execute(update(ob).where(
        ob.c.id_kantor == kantor, ob.c.id_item == item_id, ob.c.flag_data == 1
    ).values(status_otorisasi=0, otorisasi_date=None, otorisasi_user=None))
    return n
