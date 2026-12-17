"""Payment module (Pembayaran) — advance_payment + allocation lines.

Hand-written on top of core/service.py (same style as routers/journal.py):
sales receipts (transaction_type=1, customer) and vendor payments
(transaction_type=2, vendor) live in `advance_payment`; which invoices they
pay live in `transaction_invoice_advance_payment` (one row per allocation,
`grand_total` = amount allocated to that invoice).

GL is ONLY written through posting.post_pairs (kode JPAY, no_dokumen =
id_advance_payment, one balanced pair per allocation line, ref_sys PAYN ->
PAY-nnnnn packages):
  type 1 (receipt) : cash_account DEBIT      , 1103 Piutang Dagang CREDIT
  type 2 (payment) : 2101 Hutang Dagang DEBIT, cash_account      CREDIT
Un-authorize voids the legs (posting.void_legs) and walks invoice.total_paid
back. invoice.total_paid is kept in sync in BOTH directions so the AR/AP
reconciliation (recon.py) and the open-invoice picker never see stale numbers.

Schema note: advance_payment has no cash-account column — the chosen GL
(1101 Kas / 1102 Bank / custom) is persisted in `id_reference_form` (an
unused free-text varchar). Fallback on authorize: TRANSFER -> 1102, else 1101.

advance_payment's PK includes transaction_type, so the same id could exist
for both flows; every single-document endpoint accepts an optional `type`
and only proceeds when the id is unambiguous without it.

Endpoints:
  GET    /payments?field2&type&q1&page..      slim list + partner_name + line count
  GET    /payments/open-invoices?type=&q1=    authorized invoices with remaining>0
                                              (label "INV... · sisa <rp>" for pickers)
  GET    /payments/{id}?type=                 header + allocation lines (invoice info)
  POST   /payments                            create (counter PAYMT, status_otorisasi=0)
  PUT    /payments                            edit while NOT authorized (lines replaced)
  DELETE /payments/{id}?type=                 soft delete while NOT authorized
  POST   /payments/{id}/authorize {status}    1 -> set_authorized + post_pairs + total_paid
                                   0 -> void_legs + total_paid rollback
"""
from datetime import date

from fastapi import APIRouter, Body, Depends, Query
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.accounts import AccountCtx
from ..core.db import get_session
from ..core.metadata import get_table
from ..core.posting import post_pairs, resolve_journal, void_legs
from ..core.security import get_current_user
from ..core.service import (
    ApiLogicError,
    add_detail,
    clear_details,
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

AR_ACCOUNT = "1103"   # Piutang Dagang — credit side of a customer receipt
AP_ACCOUNT = "2101"   # Hutang Dagang — debit side of a vendor payment
CASH_DEFAULT = "1101"  # Kas (TUNAI)
BANK_DEFAULT = "1102"  # Bank (TRANSFER/BANK)


def _norm_metode(v) -> str:
    """payment_type is legacy varchar(5) — 'TRANSFER' would not fit. Normalize
    to short codes: TRANSFER/BANK -> BANK, TUNAI/CASH/empty -> TUNAI."""
    s = str(v or "").strip().upper()
    if s in ("TRANSFER", "BANK", "TRF", "REKENING", "GIRO", "TTG"):
        return "BANK"
    if s in ("", "TUNAI", "CASH"):
        return "TUNAI"
    if len(s) <= 5:
        return s
    raise ApiLogicError(f"payment_type {s!r} terlalu panjang (maks 5 karakter)")


def _rp(n: float) -> str:
    return f"{round(float(n or 0)):,}".replace(",", ".")


async def _partner_map(session, kantor: str, tt: int) -> dict:
    """id -> name for the partner master matching the flow (1 customer / 2 vendor)."""
    table, key, name = ("customer", "id_customer", "nama_customer") if tt == 1 \
        else ("vendor", "id_vendor", "nama_vendor")
    tbl = await get_table(table)
    res = await session.execute(
        select(tbl.c[key], tbl.c[name]).where(tbl.c.id_kantor == kantor, tbl.c.status_data == 1)
    )
    return {str(r._mapping[key]): r._mapping[name] for r in res}


async def _gl_leaves(session, kantor: str) -> set:
    sg = await get_table("setup_gl_master")
    res = await session.execute(
        select(sg.c.account_no).where(
            sg.c.id_kantor == kantor, sg.c.status_data == 1, sg.c.header_status == 0
        )
    )
    return {str(r._mapping.account_no).strip() for r in res}


async def _line_counts(session, kantor: str, cabang: str, ids: list) -> dict:
    """allocation-row count per payment id (decorates the slim list)."""
    if not ids:
        return {}
    ti = await get_table("transaction_invoice_advance_payment")
    res = await session.execute(
        select(ti.c.id_advance_payment, func.count().label("n")).where(
            ti.c.id_kantor == kantor,
            ti.c.id_advance_payment.in_(ids),
        ).group_by(ti.c.id_advance_payment)
    )
    return {str(r.id_advance_payment): int(r.n) for r in res}


async def _load_payment(session, ap, kantor, cabang, pid: str, tt: int | None):
    """Fetch the active advance_payment row; resolves (and returns) the flow
    type when the caller left it out — errors when the id is ambiguous."""
    conds = [ap.c.id_kantor == kantor,
             ap.c.id_advance_payment == pid, ap.c.status_data == 1]
    if tt is not None:
        conds.append(ap.c.transaction_type == tt)
    rows = (await session.execute(select(ap).where(*conds))).all()
    if not rows:
        raise ApiLogicError("data not found")
    if len(rows) > 1:
        raise ApiLogicError("payment id exists for both flows — pass transaction_type/type")
    return rows[0]


# ---------------------------------------------------------------------- list

@router.get("/payments")
async def payments_list(
    field2: str = Query("All", description="All / AllAktif / StatusOtorisasi(+q2)"),
    q2: str = Query(""),
    q1: str = Query("", description="ILIKE id_advance_payment / po_number / deskripsi"),
    type: int | None = Query(None, description="filter alur: 1 penjualan / 2 pembelian"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    if type is not None and type not in (1, 2):
        raise ApiLogicError("type must be 1 (penjualan) or 2 (pembelian)")
    ap = await get_table("advance_payment")
    conds = [ap.c.id_kantor == kantor, ap.c.status_data == 1]
    if type is not None:
        conds.append(ap.c.transaction_type == type)
    if field2 == "AllAktif":
        conds += [ap.c.status_aktif == 1, ap.c.status_otorisasi == 1]
    elif field2 == "StatusOtorisasi" and q2 in ("0", "1"):
        conds.append(ap.c.status_otorisasi == int(q2))
    if q1:
        conds.append(or_(ap.c.id_advance_payment.ilike(f"%{q1}%"),
                         ap.c.po_number.ilike(f"%{q1}%"),
                         ap.c.deskripsi.ilike(f"%{q1}%")))
    cols = [ap.c[c] for c in (
        "id_advance_payment", "transaction_type", "advance_payment_date", "due_date",
        "po_number", "id_customer_and_vendor", "payment_type", "id_reference_form",
        "grand_total", "total_paid", "deskripsi", "status_aktif", "status_otorisasi",
    ) if c in ap.c]
    total = await session.scalar(select(func.count()).select_from(ap).where(*conds)) or 0
    res = await session.execute(
        select(*cols).where(*conds)
        .order_by(ap.c.advance_payment_date.desc(), ap.c.id_advance_payment.desc())
        .limit(page_size).offset((page - 1) * page_size)
    )
    rows = [row_to_json(dict(r._mapping)) for r in res]
    cust = await _partner_map(session, kantor, 1)
    vend = await _partner_map(session, kantor, 2)
    counts = await _line_counts(session, kantor, cabang,
                                [str(r["id_advance_payment"]) for r in rows])
    for r in rows:
        pid = str(r.get("id_customer_and_vendor") or "")
        r["partner_name"] = (cust if int(r.get("transaction_type") or 1) == 1 else vend).get(pid)
        r["line_count"] = counts.get(str(r["id_advance_payment"]), 0)
    return {"rows": rows, "total": int(total), "page": page, "page_size": page_size}


# -------------------------------------------------------- open-invoice picker

@router.get("/payments/open-invoices")
async def open_invoices(
    type: int = Query(1, description="1 sales / 2 purchase"),
    q1: str = Query("", description="ILIKE invoice id or partner name"),
    page_size: int = Query(10, ge=1, le=200, description="SearchSelect sends its own; oldest due first"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Faktur ber-otorisasi dengan sisa > 0 — sumber picker baris pembayaran.
    `label` sudah gabungan "ID · sisa <rp>" supaya SearchSelect langsung tampil
    informatif (valueKey id_transaction_invoice, labelKey label)."""
    if type not in (1, 2):
        raise ApiLogicError("type must be 1 (penjualan) or 2 (pembelian)")
    kantor, cabang = ctx(user)
    inv = await get_table("transaction_invoice")
    conds = [inv.c.id_kantor == kantor,
             inv.c.transaction_type == type, inv.c.status_data == 1,
             inv.c.status_otorisasi == 1,
             inv.c.grand_total - func.coalesce(inv.c.total_paid, 0) > 0]
    partners = await _partner_map(session, kantor, type)
    if q1:
        name_ids = [pid for pid, nm in partners.items()
                    if q1.lower() in str(nm or "").lower()]
        like = inv.c.id_transaction_invoice.ilike(f"%{q1}%")
        if name_ids:
            conds.append(or_(like, inv.c.id_customer_and_vendor.in_(name_ids)))
        else:
            conds.append(like)
    res = await session.execute(
        select(inv.c.id_transaction_invoice, inv.c.transaction_invoice_date,
               inv.c.due_date, inv.c.id_customer_and_vendor, inv.c.grand_total,
               inv.c.total_paid).where(*conds)
        .order_by(inv.c.transaction_invoice_date, inv.c.id_transaction_invoice)
        .limit(page_size)
    )
    rows = []
    for r in res:
        m = r._mapping
        rem = float(m.grand_total or 0) - float(m.total_paid or 0)
        rows.append({
            "id_transaction_invoice": m.id_transaction_invoice,
            "transaction_invoice_date": row_to_json({"d": m.transaction_invoice_date})["d"],
            "due_date": row_to_json({"d": m.due_date})["d"],
            "id_customer_and_vendor": m.id_customer_and_vendor,
            "partner_name": partners.get(str(m.id_customer_and_vendor or "")),
            "grand_total": row_to_json({"v": m.grand_total})["v"],
            "total_paid": row_to_json({"v": m.total_paid})["v"],
            "remaining": round(rem, 2),
            "label": f"{m.id_transaction_invoice} · sisa {_rp(rem)}",
        })
    return {"rows": rows}


# ------------------------------------------------- payments of one invoice

@router.get("/payments/by-invoice/{invoice_id}")
async def payments_by_invoice(
    invoice_id: str,
    type: int = Query(1, description="1 sales / 2 purchase"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Alokasi pembayaran untuk SATU faktur — kartu "Status Pembayaran" di
    halaman detail invoice (/sales/invoices/{id} & /purchase/invoices/{id}).
    Baris = transaction_invoice_advance_payment join advance_payment aktif;
    pembayaran belum-otorisasi ikut tampil (ditandai) supaya user melihat
    alokasi yang masih menunggu, tapi total_paid hanya menghitung yang otor."""
    if type not in (1, 2):
        raise ApiLogicError("type must be 1 (penjualan) or 2 (pembelian)")
    kantor, cabang = ctx(user)
    ti = await get_table("transaction_invoice_advance_payment")
    ap = await get_table("advance_payment")
    res = await session.execute(
        select(ti.c.id_advance_payment, ti.c.grand_total,
               ap.c.advance_payment_date, ap.c.payment_type,
               ap.c.status_otorisasi, ap.c.deskripsi, ap.c.id_reference_form)
        .select_from(ti.join(
            ap,
            (ap.c.id_kantor == ti.c.id_kantor)
            & (ap.c.id_advance_payment == ti.c.id_advance_payment)
            & (ap.c.transaction_type == type),
        ))
        .where(ti.c.id_kantor == kantor,
               ti.c.id_transaction_invoice == invoice_id,
               ap.c.status_data == 1)
        .order_by(ap.c.advance_payment_date, ti.c.id_advance_payment)
    )
    rows = []
    for r in res:
        m = r._mapping
        rows.append({
            "id_advance_payment": m.id_advance_payment,
            "advance_payment_date": row_to_json({"d": m.advance_payment_date})["d"],
            "payment_type": m.payment_type,
            "cash_account": str(m.id_reference_form or "").strip() or None,
            "status_otorisasi": int(m.status_otorisasi or 0),
            "deskripsi": m.deskripsi,
            "amount": row_to_json({"v": m.grand_total})["v"],
        })
    return {"rows": rows}


# --------------------------------------------------------------------- detail

@router.get("/payments/{pid}")
async def payment_detail(
    pid: str,
    type: int | None = Query(None, description="1 sales / 2 purchase"),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    ap = await get_table("advance_payment")
    row = await _load_payment(session, ap, kantor, cabang, pid, type)
    header = row_to_json(dict(row._mapping))
    tt = int(header.get("transaction_type") or 0)
    partners = await _partner_map(session, kantor, tt)
    header["partner_name"] = partners.get(str(header.get("id_customer_and_vendor") or ""))

    ti = await get_table("transaction_invoice_advance_payment")
    inv = await get_table("transaction_invoice")
    res = await session.execute(
        select(ti.c.id_transaction_invoice, ti.c.grand_total,
               inv.c.transaction_invoice_date, inv.c.grand_total.label("invoice_total"),
               inv.c.total_paid.label("invoice_paid"))
        .select_from(ti.outerjoin(
            inv,
            (inv.c.id_kantor == ti.c.id_kantor)
            & (inv.c.id_transaction_invoice == ti.c.id_transaction_invoice),
        ))
        .where(ti.c.id_kantor == kantor,
               ti.c.id_advance_payment == pid)
        .order_by(ti.c.id_transaction_invoice)
    )
    lines, allocated = [], 0.0
    for r in res:
        m = r._mapping
        amt = float(m.grand_total or 0)
        allocated += amt
        lines.append({
            "id_transaction_invoice": m.id_transaction_invoice,
            "amount": row_to_json({"v": m.grand_total})["v"],
            "invoice_date": row_to_json({"d": m.transaction_invoice_date})["d"],
            "invoice_grand_total": row_to_json({"v": m.invoice_total})["v"],
            "invoice_paid": row_to_json({"v": m.invoice_paid})["v"],
        })
    header["cash_account"] = str(header.get("id_reference_form") or "").strip() or None
    header["allocated_total"] = round(allocated, 2)
    return {"header": header, "lines": lines}


# ------------------------------------------------------- create / update / delete

def _as_tt(raw) -> int:
    tt = int(raw or 0)
    if tt not in (1, 2):
        raise ApiLogicError("transaction_type must be 1 (penjualan) or 2 (pembelian)")
    return tt


async def _clean_lines(session, body, kantor, cabang, pid: str, tt: int, partner: str):
    """Validate + normalize body['lines'] against live invoice state.

    Rules (checked on BOTH create and update): invoice authorized + active,
    right flow type, same partner as the payment header, not fully paid,
    amount > 0, and per-invoice sum(lines) <= remaining. Returns
    [(invoice_id, amount)] with duplicates merged. NB: no "line == payment id"
    guard — invoice and payment ids are separate namespaces that merely share
    the zero-padded format, so payment PAYMT-00001 legitimately allocates to
    invoice 00001 (the lookup below already pins the line to transaction_invoice).
    """
    lines = body.get("lines")
    if not isinstance(lines, list) or not lines:
        raise ApiLogicError("minimal satu baris alokasi invoice wajib diisi")
    inv = await get_table("transaction_invoice")
    merged: dict[str, float] = {}
    for i, ln in enumerate(lines, start=1):
        inv_id = str((ln or {}).get("id_transaction_invoice") or "").strip()
        if not inv_id:
            raise ApiLogicError(f"baris {i}: invoice wajib dipilih")
        try:
            amount = round(float((ln or {}).get("amount") or 0), 2)
        except (TypeError, ValueError):
            raise ApiLogicError(f"baris {i}: amount harus angka")
        if amount <= 0:
            raise ApiLogicError(f"baris {i}: amount harus > 0")
        merged[inv_id] = round(merged.get(inv_id, 0) + amount, 2)

    res = await session.execute(
        select(inv.c.id_transaction_invoice, inv.c.transaction_type,
               inv.c.status_otorisasi, inv.c.id_customer_and_vendor,
               inv.c.grand_total, inv.c.total_paid)
        .where(inv.c.id_kantor == kantor,
               inv.c.status_data == 1, inv.c.id_transaction_invoice.in_(list(merged)))
    )
    found = {str(r._mapping.id_transaction_invoice): r._mapping for r in res}
    out = []
    for inv_id, amount in merged.items():
        m = found.get(inv_id)
        if m is None:
            raise ApiLogicError(f"invoice {inv_id} tidak ditemukan")
        if int(m.transaction_type or 0) != tt:
            raise ApiLogicError(f"invoice {inv_id} bukan invoice {'penjualan' if tt == 1 else 'pembelian'}")
        if int(m.status_otorisasi or 0) != 1:
            raise ApiLogicError(f"invoice {inv_id} belum diotorisasi")
        if str(m.id_customer_and_vendor or "") != partner:
            raise ApiLogicError(
                f"invoice {inv_id} bukan milik partner {partner} — ganti partner pembayaran atau invoice-nya")
        remaining = float(m.grand_total or 0) - float(m.total_paid or 0)
        if amount > remaining + 0.001:
            raise ApiLogicError(
                f"invoice {inv_id}: alokasi {_rp(amount)} melebihi sisa {_rp(remaining)}")
        out.append((inv_id, amount))
    return out


async def _insert_allocations(session, user: dict, pid: str, clean: list) -> float:
    """Replace-style: drop the payment's old allocation rows, insert `clean`."""
    kantor, cabang = ctx(user)
    await clear_details(session, "transaction_invoice_advance_payment",
                        "id_advance_payment", pid, kantor, cabang)
    total = 0.0
    for inv_id, amount in clean:
        await add_detail(session, "transaction_invoice_advance_payment",
                         "id_advance_payment", pid,
                         {"id_transaction_invoice": inv_id, "grand_total": amount}, user)
        total += amount
    return round(total, 2)


@router.post("/payments")
async def payments_create(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    tt = _as_tt(body.get("transaction_type"))
    raw_date = str(body.get("advance_payment_date") or "").strip()
    if not raw_date:
        raise ApiLogicError("field 'advance_payment_date' is required")
    try:
        tgl = date.fromisoformat(raw_date[:10])
    except ValueError:
        raise ApiLogicError(f"invalid advance_payment_date: {raw_date!r} (use yyyy-mm-dd)")
    partner = str(body.get("id_customer_and_vendor") or "").strip()
    if not partner:
        raise ApiLogicError("field 'id_customer_and_vendor' is required")
    if (await _partner_map(session, kantor, tt)).get(partner) is None:
        what = "customer" if tt == 1 else "vendor"
        raise ApiLogicError(f"{what} {partner} tidak ditemukan (harus aktif)")

    cash = str(body.get("cash_account") or CASH_DEFAULT).strip()
    if cash not in await _gl_leaves(session, kantor):
        raise ApiLogicError(f"akun kas {cash} tidak dikenal / bukan akun rincian untuk kantor ini")

    pid = await next_id(session, kantor, "PAYMT", "advance_payment", "id_advance_payment")
    clean = await _clean_lines(session, body, kantor, cabang, pid, tt, partner)
    total = round(sum(a for _i, a in clean), 2)

    values = {
        "id_advance_payment": pid,
        "transaction_type": tt,
        "advance_payment_date": tgl.isoformat(),
        "due_date": str(body.get("due_date") or "").strip(),
        "po_number": str(body.get("po_number") or "").strip(),
        "id_customer_and_vendor": partner,
        "payment_type": _norm_metode(body.get("payment_type")),
        "id_reference_form": cash,  # cash GL lives here (no dedicated column)
        "grand_total": total,
        "total_paid": 0,
        "deskripsi": str(body.get("deskripsi") or "").strip(),
        # jurnal ala Odoo (2026-12-02): kosong = pakai mapping kode JPAY saat posting
        "journal_code": str(body.get("journal") or "").strip().upper() or None,
    }
    await insert_row(session, "advance_payment", values, user)
    await _insert_allocations(session, user, pid, clean)
    await commit_or_400(session)
    return envelope(id_register=pid)


@router.put("/payments")
async def payments_update(
    body: dict = Body(...),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Lengkap-simpan: header di-update, baris alokasi diganti total.
    Hanya selama belum diotorisasi (guard legacy 'Cant modify' periode juga
    ikut berlaku lewat date_field)."""
    kantor, cabang = ctx(user)
    pid = str(body.get("id_advance_payment") or "").strip()
    if not pid:
        raise ApiLogicError("field 'id_advance_payment' is required")
    ap = await get_table("advance_payment")
    row = await _load_payment(session, ap, kantor, cabang, pid,
                              _as_tt(body.get("transaction_type")) if body.get("transaction_type") else None)
    tt = int(row.transaction_type or 0)
    if int(row.status_otorisasi or 0) == 1:
        raise ApiLogicError("payment is authorized; un-authorize it first")
    if not str(body.get("advance_payment_date") or "").strip():
        raise ApiLogicError("field 'advance_payment_date' is required")

    partner = str(body.get("id_customer_and_vendor") or "").strip() or \
        str(row.id_customer_and_vendor or "")
    if (await _partner_map(session, kantor, tt)).get(partner) is None:
        what = "customer" if tt == 1 else "vendor"
        raise ApiLogicError(f"{what} {partner} tidak ditemukan (harus aktif)")
    cash = str(body.get("cash_account") or row.id_reference_form or CASH_DEFAULT).strip()
    if cash not in await _gl_leaves(session, kantor):
        raise ApiLogicError(f"akun kas {cash} tidak dikenal / bukan akun rincian untuk kantor ini")

    clean = await _clean_lines(session, body, kantor, cabang, pid, tt, partner)
    total = round(sum(a for _i, a in clean), 2)

    values = {
        "id_advance_payment": pid,
        "advance_payment_date": str(body.get("advance_payment_date") or "").strip(),
        "due_date": str(body.get("due_date") or "").strip(),
        "po_number": str(body.get("po_number") or "").strip(),
        "id_customer_and_vendor": partner,
        "payment_type": _norm_metode(body.get("payment_type")),
        "id_reference_form": cash,
        "grand_total": total,
        "deskripsi": str(body.get("deskripsi") or "").strip(),
        "journal_code": str(body.get("journal") or row.journal_code or "").strip().upper() or None,
    }
    await update_row(session, "advance_payment", "id_advance_payment", pid, values, user,
                     date_field="advance_payment_date",
                     extra_where=[ap.c.transaction_type == tt])
    await _insert_allocations(session, user, pid, clean)
    await commit_or_400(session)
    return envelope(id_register=pid)


@router.delete("/payments/{pid}")
async def payments_delete(
    pid: str,
    type: int | None = Query(None),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    kantor, cabang = ctx(user)
    ap = await get_table("advance_payment")
    row = await _load_payment(session, ap, kantor, cabang, pid, type)
    tt = int(row.transaction_type or 0)
    await soft_delete(session, "advance_payment", "id_advance_payment", pid, user,
                      date_field="advance_payment_date",
                      extra_where=[ap.c.transaction_type == tt])
    await clear_details(session, "transaction_invoice_advance_payment",
                        "id_advance_payment", pid, kantor, cabang)
    await commit_or_400(session)
    return envelope(id_register=pid)


# ---------------------------------------------------------------- authorize

@router.post("/payments/{pid}/authorize")
async def payments_authorize(
    pid: str,
    body: dict = Body(default={"status": 1}),
    type: int | None = Query(None),
    user: dict = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """status=1: set_authorized + post_pairs per alokasi + invoice.total_paid naik.
    status=0: void_legs semua kaki JPAY dokumen ini + total_paid turun lagi.
    Semua dalam satu transaksi; commit_or_400 menggerombol error DB."""
    kantor, cabang = ctx(user)
    status = int(body.get("status", 1))
    if status not in (0, 1):
        raise ApiLogicError("status must be 0 or 1")
    if type is None and body.get("transaction_type"):
        type = _as_tt(body.get("transaction_type"))
    ap = await get_table("advance_payment")
    row = await _load_payment(session, ap, kantor, cabang, pid, type)
    tt = int(row.transaction_type or 0)

    ti = await get_table("transaction_invoice_advance_payment")
    alloc = (await session.execute(
        select(ti.c.id_transaction_invoice, ti.c.grand_total)
        .where(ti.c.id_kantor == kantor,
               ti.c.id_advance_payment == pid)
    )).all()
    if status == 1 and not alloc:
        raise ApiLogicError("payment has no allocation lines to post")
    if status == 1:
        # re-check saat posting: pembayaran lain bisa saja menghabiskan faktur
        # yang sama (atau fakturnya di-unauthorize) setelah draft ini disimpan
        inv_now = await get_table("transaction_invoice")
        now = {
            str(r._mapping.id_transaction_invoice): r._mapping
            for r in (await session.execute(
                select(inv_now.c.id_transaction_invoice, inv_now.c.grand_total,
                       inv_now.c.total_paid, inv_now.c.status_otorisasi)
                .where(inv_now.c.id_kantor == kantor,
                       inv_now.c.status_data == 1,
                       inv_now.c.id_transaction_invoice.in_(
                           [a.id_transaction_invoice for a in alloc]))
            ))
        }
        for a in alloc:
            iid = str(a.id_transaction_invoice)
            m = now.get(iid)
            if m is None:
                raise ApiLogicError(f"invoice {iid} tidak ditemukan")
            if int(m.status_otorisasi or 0) != 1:
                raise ApiLogicError(f"invoice {iid} belum/tidak lagi diotorisasi")
            amt = round(float(a.grand_total or 0), 2)
            rem = float(m.grand_total or 0) - float(m.total_paid or 0)
            if amt > rem + 0.001:
                raise ApiLogicError(
                    f"invoice {iid}: sisa tinggal {_rp(rem)} — alokasi {_rp(amt)} tidak muat")

    # Akun (Odoo-style, 2026-12-09): kas/bank = pilihan dokumen > sisi jurnal
    # pembayaran (Setup>Journals: D utk terima, K utk bayar) > tipe (TRANSFER->
    # 1102, else 1101). Lawan (piutang/hutang) = Setup>Akun Default > demo COA.
    jctx = await AccountCtx.load(
        session, kantor,
        await resolve_journal(session, kantor, "JPAY",
                              str(getattr(row, "journal_code", "") or "") or None))
    cash = str(row.id_reference_form or "").strip()
    if not cash:
        cash = jctx.journal_debit if tt == 1 else jctx.journal_credit
    if not cash:
        cash = BANK_DEFAULT if str(row.payment_type or "").upper() in ("BANK", "TRANSFER", "TRF", "GIRO") else CASH_DEFAULT
    accounts = await _gl_leaves(session, kantor)
    if cash not in accounts:
        raise ApiLogicError(f"akun kas {cash} tidak dikenal / bukan akun rincian untuk kantor ini")
    counter = jctx.resolve("receivable" if tt == 1 else "payable")

    await set_authorized(session, "advance_payment", "id_advance_payment", pid, user, status,
                         date_field="advance_payment_date",
                         extra_where=[ap.c.transaction_type == tt])
    inv = await get_table("transaction_invoice")
    if status == 1:
        lines = []
        for a in alloc:
            amt = round(float(a.grand_total or 0), 2)
            if amt <= 0:
                continue
            # one balanced pair per allocation: kas/bank lawan piutang/hutang
            d, c = (cash, counter) if tt == 1 else (counter, cash)
            lines.append((d, c, amt, f"Pembayaran {pid} {a.id_transaction_invoice}"))
        await post_pairs(session, user, tgl=row.advance_payment_date, kode="JPAY",
                         no_dok=pid, lines=lines,
                         journal=getattr(row, "journal_code", None))
        for a in alloc:
            amt = round(float(a.grand_total or 0), 2)
            if amt <= 0:
                continue
            await session.execute(
                update(inv)
                .where(inv.c.id_kantor == kantor,
                       inv.c.id_transaction_invoice == a.id_transaction_invoice)
                .values(total_paid=func.coalesce(inv.c.total_paid, 0) + amt)
            )
    else:
        voided = await void_legs(session, user, kode="JPAY", no_dok=pid)
        if voided:
            for a in alloc:
                amt = round(float(a.grand_total or 0), 2)
                if amt <= 0:
                    continue
                await session.execute(
                    update(inv)
                    .where(inv.c.id_kantor == kantor,
                           inv.c.id_transaction_invoice == a.id_transaction_invoice)
                    .values(total_paid=func.greatest(
                        func.coalesce(inv.c.total_paid, 0) - amt, 0))
                )
    await commit_or_400(session)
    return envelope(id_register=pid)
