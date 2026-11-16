"""Full rebuild of the stock ledger — repair / one-time migration tool.

  docker compose exec -T be python -m app.scripts.recalc_stock
  docker compose exec -T be python -m app.scripts.recalc_stock --kantor 02040001
  docker compose exec -T be python -m app.scripts.recalc_stock --kantor 02040001 --cabang 000001

Wipes item_saldo / qty_item_by_warehouse / item_history, zeroes
item.current_qty/current_total, then re-derives everything from
item_opening_balance rows + every AUTHORIZED stock document, in document-date
order (core/stock.rebuild_stock). Availability checks are off during the
rebuild; resulting negative on-hand balances are reported instead.

Run ONCE after deploying stock posting (documents authorized before the
feature never wrote the ledger), and whenever the ledger needs repair
(e.g. after direct SQL surgery).
"""
import argparse
import asyncio

from sqlalchemy import select

from ..core.db import close_engine, get_session_factory, init_engine
from ..core.metadata import get_table
from ..core.stock import STOCK_DOCS, rebuild_stock


async def _pairs(session, kantor: str | None, cabang: str | None) -> list[tuple[str, str]]:
    pairs: set[tuple[str, str]] = set()
    tables = [sdoc.table for sdoc in STOCK_DOCS.values()] + ["item_opening_balance"]
    for name in tables:
        t = await get_table(name)
        if "id_cabang" not in t.c:
            continue
        conds = []
        if kantor:
            conds.append(t.c.id_kantor == kantor)
        if cabang:
            conds.append(t.c.id_cabang == cabang)
        for r in await session.execute(
            select(t.c.id_kantor, t.c.id_cabang).where(*conds).distinct()
        ):
            pairs.add((str(r.id_kantor), str(r.id_cabang)))
    return sorted(pairs)


async def main() -> None:
    ap = argparse.ArgumentParser(description="rebuild stock ledger from opening balances + authorized docs")
    ap.add_argument("--kantor", default=None, help="filter id_kantor (default: all found in data)")
    ap.add_argument("--cabang", default=None, help="filter id_cabang")
    args = ap.parse_args()

    await init_engine()
    factory = await get_session_factory()
    async with factory() as session:
        pairs = await _pairs(session, args.kantor, args.cabang)
        if not pairs:
            print("nothing to rebuild (no stock data found)")
        totals = {"openings": 0, "documents": 0, "movements": 0, "negatives": 0}
        for kantor, cabang in pairs:
            try:
                stats = await rebuild_stock(session, kantor, cabang)
                await session.commit()
            except Exception:
                await session.rollback()
                raise
            for k in totals:
                totals[k] += stats.get(k, 0)
        await close_engine()
    print(f"RECALC STOK OK: pairs={len(pairs)} openings={totals['openings']} "
          f"documents={totals['documents']} movements={totals['movements']} "
          f"negatif={totals['negatives']}")


if __name__ == "__main__":
    asyncio.run(main())
