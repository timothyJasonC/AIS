"""Per-user module access — the Odoo-style ACL layer (remake_access table).

Model: each user has at most one row per module; no row = NO access.
Ladder (linear): read < write < authorize.
  read      browse + export
  write     create/edit/delete, import, run postings that are not approvals
  authorize the approval gate itself (documents + masters /authorize, and
            period closing — closing moves P&L to retained earnings, so it
            belongs to the same authority as authorizing journals)

role='admin' in remake_users bypasses everything (and keeps Users admin-only),
which is also the lockout guard: an admin can never demote themselves out of
the system.

Enforcement lives in main.py's HTTP middleware (path prefix -> module, HTTP
verb -> level) plus per-entity checks inside routers/io.py, where the entity
is a query/body parameter rather than a path prefix.

Exception (QA2 2026-12-18): READ on /setup/* is implied by membership in any
module — setup masters are the picker reference data for every transaction
form (warehouse/unit/department/GL...), so a purchase-only user must be able
to list them. Setup writes/authorize and the per-entity IO guard keep the
full ladder; the FE setup pages stay cosmetically gated by the setup level.

Exception (2026-12-22): READ on /inventory/stock* is implied by sales OR
purchase membership — those users need to see item availability and the
in/out mutation card. The rest of the inventory module (transfers,
adjustments, orders, groupings) keeps the full ladder.
"""
from __future__ import annotations

from sqlalchemy import select, text

LEVEL_RANK = {"read": 1, "write": 2, "authorize": 3}
RANK_LABEL = {v: k for k, v in LEVEL_RANK.items()}
MAX_LEVEL = 3

MODULE_LABELS: dict[str, str] = {
    "masters": "Master Data (Item, Customer, Vendor, Rekening)",
    "sales": "Penjualan",
    "purchase": "Pembelian",
    "inventory": "Inventory",
    "assets": "Aset Tetap",
    "journal": "Jurnal, Pembayaran, Recon & Buku Kas",
    "reports": "Laporan Keuangan & Tutup Buku",
    "setup": "Setup / Data Reference",
}

# first path segment under /api -> module. Anything not listed (auth, health,
# dashboard) is not module-guarded; the routes keep their own auth checks.
FIRST_SEGMENT: dict[str, str] = {
    "items": "masters", "customers": "masters", "vendors": "masters",
    "bank-accounts": "masters",
    "sales": "sales",
    "purchase": "purchase",
    "inventory": "inventory",
    "assets": "assets",
    "journal": "journal", "payments": "journal", "recon": "journal",
    "cashbook": "journal", "transactions": "journal",
    "balance-sheet": "reports", "profit-loss": "reports", "reports": "reports",
    "setup": "setup",
}


def module_for_api_path(path: str) -> str | None:
    """/api/sales/orders or /sales/orders -> 'sales' (None when unguarded)."""
    p = path[len("/api"):] if path.startswith("/api") else path
    seg = p.strip("/").split("/")[0]
    return FIRST_SEGMENT.get(seg)


def required_rank(method: str, path: str) -> int:
    m = method.upper()
    if m in ("GET", "HEAD", "OPTIONS"):
        return 1
    # approval actions carry real accounting weight wherever they appear:
    # */authorize toggles and closing post/unpost (trial_balance.py).
    if path.rstrip("/").endswith("/authorize") or "/closing/" in path:
        return 3
    if m in ("POST", "PUT", "PATCH", "DELETE"):
        return 2
    return 1


async def load_levels(session, username: str) -> dict[str, int]:
    rows = (await session.execute(
        text("SELECT module, level FROM remake_access WHERE username = :u"),
        {"u": username},
    )).all()
    return {r.module: LEVEL_RANK.get(r.level, 0) for r in rows if r.module in MODULE_LABELS}


def can(levels: dict[str, int], module: str | None, rank: int) -> bool:
    if module is None or rank <= 0:
        return True
    return levels.get(module, 0) >= rank


async def set_levels(session, username: str, access: dict[str, str]) -> None:
    """Replace a user's whole access map (admin-only endpoint writes here)."""
    await session.execute(
        text("DELETE FROM remake_access WHERE username = :u"), {"u": username}
    )
    for module, level in access.items():
        if module not in MODULE_LABELS or level not in LEVEL_RANK:
            continue
        await session.execute(
            text("INSERT INTO remake_access (username, module, level) VALUES (:u, :m, :l)"),
            {"u": username, "m": module, "l": level},
        )
