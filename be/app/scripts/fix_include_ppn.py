"""Migrasi semantik include_ppn (keputusan user 2026-12-19) + backfill HPP.

  docker compose exec -T be python -m app.scripts.fix_include_ppn

Semantik BARU: include_ppn=1 = PPN ditagihkan ke customer (grand_total =
subtotal - diskon + total_vat); 0 = PPN tidak ditagihkan (total_vat tetap
tampil sebagai informasi). Semantik LAMA kebalik (include=1 dianggap harga
sudah tax-inclusive sehingga vat TIDAK ditambah), jadi dokumen lama yang
memakai PPN (total_vat > 0, include_ppn 0/NULL — seed demo & dokumen QA)
di-flip ke include_ppn=1 supaya grand_total tersimpannya tetap benar dan
jurnal JINV/PINV yang sudah posted tidak berubah makna.

Langkah (idempotent, aman diulang):
1. include_ppn=1 untuk baris status_data=1 dengan total_vat > 0 dan
   include_ppn masih 0/NULL, di semua tabel dokumen berkolom include_ppn.
2. grand_total dihitung ulang HANYA untuk draft (status_otorisasi=0/NULL):
   dokumen authorized tidak disentuh supaya tetap cocok dengan jurnalnya.
3. Backfill item_cost baris sales invoice DRAFT yang masih kosong/0 =
   quantity × item.current_price (harga rata-rata berjalan), lalu total_cost
   header ikut dihitung ulang. Invoice authorized sengaja tidak di-backfill:
   jurnalnya sudah posted tanpa kaki HPP, mengubah cost sekarang tidak
   mem-posting ulang — dilaporkan sebagai warning saja.
"""
import argparse
import asyncio

from sqlalchemy import func, select, update

from ..core.db import close_engine, get_session_factory, init_engine
from ..core.metadata import get_table

DOC_TABLES = (
    "transaction_invoice", "sales_quotation", "sales_order",
    "purchase_quotation", "purchase_order", "sales_return", "purchase_return",
)


def _disc(hm) -> float:
    subtotal = float(hm.get("subtotal") or 0)
    if hm.get("discount_percent"):
        return round(float(hm["discount_percent"]) * subtotal / 100.0, 2)
    return round(float(hm.get("discount_decimal") or 0), 2)


async def main() -> None:
    ap = argparse.ArgumentParser(description="migrasi include_ppn + backfill HPP invoice draft")
    ap.add_argument("--dry-run", action="store_true", help="lapor saja, tanpa menulis")
    args = ap.parse_args()

    await init_engine()
    factory = await get_session_factory()
    flipped = drafts = costs = 0
    async with factory() as session:
        for name in DOC_TABLES:
            t = await get_table(name)
            if "include_ppn" not in t.c or "total_vat" not in t.c:
                continue
            live = [t.c.status_data == 1] if "status_data" in t.c else []
            res = await session.execute(update(t).where(
                *live, func.coalesce(t.c.total_vat, 0) > 0,
                func.coalesce(t.c.include_ppn, 0) == 0,
            ).values(include_ppn=1))
            flipped += res.rowcount
            print(f"{name}: include_ppn=1 untuk {res.rowcount} baris ber-PPN")

            if "grand_total" not in t.c:
                continue
            auth_col = t.c.status_otorisasi if "status_otorisasi" in t.c else None
            conds = list(live)
            if auth_col is not None:
                conds.append(func.coalesce(auth_col, 0) == 0)
            id_col = next(c for c in ("id_transaction_invoice", "id_sales_order",
                                      "id_sales_quotation", "id_purchase_order",
                                      "id_purchase_quotation", "id_sales_return",
                                      "id_purchase_return") if c in t.c)
            for r in (await session.execute(select(t).where(*conds))).all():
                hm = r._mapping
                vat = float(hm.get("total_vat") or 0)
                charged = int(hm.get("include_ppn") or 0) == 1
                grand = max(round(float(hm.get("subtotal") or 0) - _disc(hm)
                                  + (vat if charged else 0.0), 2), 0.0)
                if abs(grand - float(hm.get("grand_total") or 0)) < 0.005:
                    continue
                drafts += 1
                print(f"  draft {name} {hm[id_col]}: grand_total "
                      f"{hm.get('grand_total')} -> {grand}")
                if not args.dry_run:
                    await session.execute(update(t).where(
                        t.c.id_kantor == hm["id_kantor"],
                        t.c[id_col] == hm[id_col]).values(grand_total=grand))

        # ---- backfill HPP baris sales invoice draft ----
        h = await get_table("transaction_invoice")
        d = await get_table("transaction_invoice_item_details")
        it = await get_table("item")
        rows = (await session.execute(
            select(d.c.id_kantor, d.c.id_transaction_invoice, d.c.id_item,
                   d.c.quantity, it.c.current_price)
            .join(h, (h.c.id_transaction_invoice == d.c.id_transaction_invoice)
                  & (h.c.id_kantor == d.c.id_kantor))
            .join(it, (it.c.id_kantor == d.c.id_kantor) & (it.c.id_item == d.c.id_item))
            .where(h.c.transaction_type == 1, h.c.status_data == 1,
                   func.coalesce(h.c.status_otorisasi, 0) == 0,
                   func.coalesce(d.c.item_cost, 0) == 0)
        )).all()
        touched: dict[str, float] = {}
        for r in rows:
            q = float(r.quantity or 0)
            price = float(r.current_price or 0)
            if q <= 0 or price <= 0:
                continue
            cost = round(q * price, 2)
            costs += 1
            inv = str(r.id_transaction_invoice)
            touched[inv] = round(touched.get(inv, 0.0) + cost, 2)
            print(f"  HPP invoice {r.id_transaction_invoice} item {r.id_item}: "
                  f"item_cost 0 -> {cost}")
            if not args.dry_run:
                await session.execute(update(d).where(
                    d.c.id_kantor == r.id_kantor,
                    d.c.id_transaction_invoice == r.id_transaction_invoice,
                    d.c.id_item == r.id_item).values(item_cost=cost))
        for inv, added in sorted(touched.items()):
            total = float(await session.scalar(
                select(func.coalesce(func.sum(d.c.item_cost), 0)).where(
                    d.c.id_transaction_invoice == inv)) or 0)
            if args.dry_run:
                total += added  # tulisan baris belum terjadi di dry-run
            if not args.dry_run:
                await session.execute(update(h).where(
                    h.c.id_transaction_invoice == inv,
                    h.c.transaction_type == 1).values(total_cost=round(total, 2)))
            print(f"  total_cost invoice {inv} -> {round(total, 2)}")

        warn = (await session.execute(
            select(h.c.id_transaction_invoice).where(
                h.c.transaction_type == 1, h.c.status_data == 1,
                h.c.status_otorisasi == 1, func.coalesce(h.c.total_cost, 0) == 0)
        )).scalars().all()
        for inv in warn:
            print(f"  WARNING invoice authorized {inv}: total_cost 0 — jurnalnya "
                  f"sudah posted tanpa kaki HPP; un-authorize + otorisasi ulang "
                  f"setelah barisnya diisi cost bila ingin kaki HPP muncul")

        if args.dry_run:
            await session.rollback()
        else:
            await session.commit()
        await close_engine()
    print(f"FIX INCLUDE_PPN {'(dry-run) ' if args.dry_run else ''}OK: "
          f"flip={flipped} draft-grand={drafts} baris-HPP={costs}")


if __name__ == "__main__":
    asyncio.run(main())