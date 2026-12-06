"""Backfill jurnal Saldo Awal item (kode OB) — one-time / repair tool.

  docker compose exec -T be python -m app.scripts.post_item_openings
  docker compose exec -T be python -m app.scripts.post_item_openings --kantor 02040001 --dry-run

For every AUTHORIZED inventory item that has item_opening_balance rows but no
active OB journal yet, posts the balanced pair(s) (debit akun persediaan item,
kredit akun saldo awal kantor — resolution in core/opening.py) and marks the
rows status_otorisasi=1. This is the migration path for items authorized
BEFORE the feature existed (the authorize hook only runs on new toggles).

Idempotent: items that already have an active OB journal are skipped (the
core function would also only pick un-marked rows). --dry-run reports what
would be posted without writing.
"""
import argparse
import asyncio

from sqlalchemy import func, select

from ..core.db import close_engine, get_session_factory, init_engine
from ..core.metadata import get_table
from ..core.opening import opening_accounts, post_item_opening
from ..core.stock import NON_STOCK_TYPES


async def main() -> None:
    ap = argparse.ArgumentParser(
        description="post OB opening-balance journals for authorized items")
    ap.add_argument("--kantor", default=None, help="filter id_kantor (default: all)")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    await init_engine()
    factory = await get_session_factory()
    async with factory() as session:
        it = await get_table("item")
        conds = [it.c.status_otorisasi == 1, it.c.status_data == 1]
        if args.kantor:
            conds.append(it.c.id_kantor == args.kantor)
        items = (await session.execute(select(it).where(*conds).order_by(
            it.c.id_kantor, it.c.id_item))).all()

        ob = await get_table("item_opening_balance")
        mt = await get_table("master_transaksi")
        posted = skipped = zeros = 0
        for r in items:
            m = r._mapping
            if str(m.item_type or "").strip() in NON_STOCK_TYPES:
                continue
            has_ob = await session.scalar(
                select(func.count()).select_from(ob).where(
                    ob.c.id_kantor == m.id_kantor, ob.c.id_item == m.id_item)
            ) or 0
            if not has_ob:
                continue
            has_journal = await session.scalar(
                select(func.count()).select_from(mt).where(
                    mt.c.id_kantor == m.id_kantor, mt.c.kode_transaksi == "OB",
                    mt.c.no_dokumen == m.id_item, mt.c.status_transaksi == 1)
            ) or 0
            unmarked = await session.scalar(
                select(func.count()).select_from(ob).where(
                    ob.c.id_kantor == m.id_kantor, ob.c.id_item == m.id_item,
                    ob.c.status_otorisasi == 0)
            ) or 0
            if has_journal and not unmarked:
                skipped += 1
                continue
            user = {"id_kantor": str(m.id_kantor), "id_cabang": str(m.id_cabang),
                    "sub": "system", "fullname": "backfill post_item_openings"}
            if args.dry_run:
                debit, kredit = await opening_accounts(
                    session, str(m.id_kantor), str(m.id_item))
                print(f"  [dry] {m.id_kantor}/{m.id_item} {str(m.nama_item or '')[:30]}"
                      f" -> debit {debit} kredit {kredit} (journal={'ada' if has_journal else 'belum'})")
                posted += 1
                continue
            res = await post_item_opening(session, user, str(m.id_item))
            await session.commit()
            if res["posted"]:
                posted += 1
                print(f"  {m.id_kantor}/{m.id_item}: {res['posted']} journal "
                      f"{','.join(res['packages'])} dr {res['acc_debit']} / kr {res['acc_credit']}")
            else:
                zeros += 1  # rows tanpa nilai (qty/harga 0) — ditandai, tanpa jurnal
        await close_engine()
    mode = "DRY-RUN" if args.dry_run else "OK"
    print(f"BACKFILL OB {mode}: posted={posted} sudah-ada-jurnal={skipped} "
          f"tanpa-nilai={zeros} scanned={len(items)}")


if __name__ == "__main__":
    asyncio.run(main())
