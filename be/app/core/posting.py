"""Shared GL posting primitive for every document-driven journal.

master_transaksi rows are balanced PAIRS (acc_debit + acc_credit + nominal), so
each posted line is self-balancing by construction. post_pairs() is the single
writer used by payments (JPAY), invoice posting (JINV/PINV), depreciation
(DEPR), closing (JCL) and the manual journal module.

Package numbers come from ref_sys counters (MJEN manual journal, PAYN payments,
IVYN invoices, DEPRn depreciation, JCLN closing) -> "{prefix}-{counter:05d}".
"""
from datetime import date, datetime

from sqlalchemy import func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_session  # noqa: F401  (kept for parity with sibling modules)
from .metadata import get_table
from .service import ApiLogicError, ctx


async def next_package(session, kantor: str, counter_ref: str, prefix: str) -> str:
    ref = await get_table("ref_sys")
    pk = [ref.c.id_kantor == kantor, ref.c.id_cabang == "000000",
          ref.c.id_ref == counter_ref, ref.c.id_produk == "00000"]
    row = (await session.execute(
        select(ref.c.data_counter).where(*pk).with_for_update()
    )).first()
    if row is None:
        counter = 0
        await session.execute(insert(ref).values(
            id_kantor=kantor, id_cabang="000000", id_ref=counter_ref, id_produk="00000",
            data_counter=0, data_value="0", deskripsi=f"{prefix} Journal Counter",
        ))
    else:
        counter = int(row.data_counter or 0)
    counter += 1
    await session.execute(update(ref).where(*pk).values(data_counter=counter))
    return f"{prefix}-{counter:05d}"


async def post_pairs(
    session: AsyncSession, user: dict, *, tgl, kode: str, no_dok: str,
    lines: list[tuple[str, str, float, str]],
    no_package: str | None = None, counter_ref: str = "PAYN", prefix: str = "PAY",
) -> str:
    """Insert balanced debit/credit pair lines for one journal entry.

    lines: [(acc_debit, acc_credit, nominal, keterangan), ...]. `tgl` is a date.
    Returns the no_package used. Does NOT commit (caller owns the transaction).
    """
    if not lines:
        raise ApiLogicError("no journal lines to post")
    if isinstance(tgl, str):  # row_to_json serializes dates to iso strings
        tgl = date.fromisoformat(tgl[:10])
    elif isinstance(tgl, datetime):
        tgl = tgl.date()
    kantor, cabang = ctx(user)
    mt = await get_table("master_transaksi")
    pkg = no_package or await next_package(session, kantor, counter_ref, prefix)
    # reg_no allocates across the COMPANY (sesi 25: the journal is company-
    # scoped; id_cabang is only the writer tag). The PK starts with id_kantor,
    # so packages from different companies can never collide.
    base_reg = int(await session.scalar(
        select(func.coalesce(func.max(mt.c.reg_no), 0)).where(mt.c.id_kantor == kantor)
    ) or 0)
    now = datetime.now()
    userid, username = user.get("sub", ""), user.get("fullname", "")
    for i, (d, c, nominal, ket) in enumerate(lines, start=1):
        if not d or not c or d == c:
            raise ApiLogicError(f"line {i}: akun debit/kredit wajib & harus berbeda")
        if float(nominal) <= 0:
            raise ApiLogicError(f"line {i}: nominal harus > 0")
        base_reg += 1
        await session.execute(insert(mt).values(
            id_kantor=kantor, id_cabang=cabang, flag_status=0, userid=userid, username=username,
            tanggal_transaksi=tgl, reg_no=base_reg, no_package=pkg,
            no_package_reverse="", kode_transaksi=kode,
            no_account_debit="", no_account_credit="",
            acc_debit=d, acc_credit=c, no_dokumen=no_dok or pkg,
            nominal=round(float(nominal), 2), keterangan=ket, status_transaksi=1,
            create_date=now, create_user=userid,
        ))
    return pkg


async def void_legs(session, user: dict, *, kode: str, no_dok: str) -> int:
    """Status-out all active legs of a document journal (un-authorize path).
    Matched per COMPANY (sesi 25) so an identically-named document in another
    company can never be voided from here."""
    kantor, _ = ctx(user)
    mt = await get_table("master_transaksi")
    res = await session.execute(
        update(mt).where(mt.c.id_kantor == kantor, mt.c.kode_transaksi == kode,
                         mt.c.no_dokumen == no_dok, mt.c.status_transaksi == 1)
        .values(status_transaksi=0, delete_user=user.get("sub", ""),
                delete_date=datetime.now())
    )
    return res.rowcount
