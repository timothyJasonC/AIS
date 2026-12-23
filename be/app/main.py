from contextlib import asynccontextmanager

import jwt as pyjwt
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from fastapi.responses import JSONResponse

from sqlalchemy import text

from .core.access import (RANK_LABEL, load_levels, module_for_api_path,
                          required_rank)
from .core.access import can as access_can
from .core.config import settings
from .core.db import close_engine, get_session_factory, init_engine
from .core.seed import seed
from .core.service import ApiLogicError, envelope
from .routers import (assets, auth, budget, cashbook, dayoff, inventory, io,
                      item_grouping, journal, masters, payments, purchase,
                      recon, reports, sales, setup, sysconfig, trial_balance,
                      trx_type)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_engine()
    await seed()
    yield
    await close_engine()


app = FastAPI(title="BeMediOn API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.exception_handler(ApiLogicError)
async def api_logic_error_handler(request, exc: ApiLogicError):
    """Business-rule rejection -> legacy-style envelope, not a bare 500."""
    return JSONResponse(status_code=400, content=envelope(proses=0, message=exc.message))


# Paths outside the module ACL: auth carries its own checks (admin gates in
# auth.py), /api/io resolves the module from the ENTITY parameter inside
# io.py, and /api/dashboard is an always-safe aggregate.
_UNGUARDED_API = ("/api/health", "/api/auth", "/api/io", "/api/dashboard")


@app.middleware("http")
async def module_access_guard(request: Request, call_next):
    """Odoo-style module ACL: no remake_access row = no access; the ladder is
    read < write < authorize (see core/access.py). role=admin bypasses — that
    is also the lockout guard, admins can never demote themselves away."""
    path = request.url.path
    if not path.startswith("/api/") or path.startswith(_UNGUARDED_API):
        return await call_next(request)
    auth = request.headers.get("authorization") or ""
    if not auth.lower().startswith("bearer "):
        return await call_next(request)  # the routes' own deps answer 401
    try:
        payload = pyjwt.decode(auth[7:], settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except pyjwt.PyJWTError:
        return await call_next(request)  # invalid/expired -> route deps 401
    if payload.get("role") == "admin":
        return await call_next(request)
    module = module_for_api_path(path)
    if module is None:
        return await call_next(request)
    need = required_rank(request.method, path)
    factory = await get_session_factory()
    async with factory() as session:
        levels = await load_levels(session, payload.get("sub", ""))
    if access_can(levels, module, need):
        return await call_next(request)
    # Setup masters are the reference data behind pickers on EVERY module's
    # forms (warehouse/unit/department on PO/RI/DO lines, GL on other fees,
    # terms/journals on invoices...). Reading them is implied by membership in
    # any module — otherwise a purchase-only user opens the Warehouse picker
    # and sees "Tidak ditemukan" (the 403 was swallowed by SearchSelect).
    # Managing setup (write/authorize) still needs the setup ladder, and a
    # user with no remake_access row at all still gets nothing.
    if module == "setup" and need == 1 and any(v >= 1 for v in levels.values()):
        return await call_next(request)
    # Stock READ is implied by sales/purchase membership (2026-12-22): those
    # users need to see whether items are available / shipped (saldo + kartu
    # mutasi masuk/keluar). Only the read-only /inventory/stock* endpoints —
    # transfers, adjustments, groupings etc. keep the full inventory ladder.
    p = path[len("/api"):]
    if (module == "inventory" and need == 1
            and (p == "/inventory/stock" or p.startswith("/inventory/stock/"))
            and (levels.get("sales", 0) >= 1 or levels.get("purchase", 0) >= 1)):
        return await call_next(request)
    return JSONResponse(
        status_code=403,
        content=envelope(proses=0, message=(
            f"Anda tidak punya akses modul '{module}' "
            f"(butuh level '{RANK_LABEL[need]}', hubungi admin)"
        )),
    )


app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(setup.router, prefix="/api", tags=["setup"])
app.include_router(masters.router, prefix="/api", tags=["masters"])
app.include_router(sales.router, prefix="/api", tags=["sales"])
app.include_router(purchase.router, prefix="/api", tags=["purchase"])
app.include_router(inventory.router, prefix="/api", tags=["inventory"])
app.include_router(reports.router, prefix="/api", tags=["reports"])
app.include_router(journal.router, prefix="/api", tags=["journal"])
app.include_router(io.router, prefix="/api", tags=["import-export"])
app.include_router(payments.router, prefix="/api", tags=["payments"])
app.include_router(recon.router, prefix="/api", tags=["recon"])
app.include_router(assets.router, prefix="/api", tags=["assets"])
app.include_router(trial_balance.router, prefix="/api", tags=["trial-balance"])
app.include_router(cashbook.router, prefix="/api", tags=["cashbook"])
# --- parity batch 2026-11-13 (PROGRESS "Sisa kerja" #5 + GlobalParam) ---
app.include_router(budget.router, prefix="/api", tags=["budget"])
app.include_router(item_grouping.router, prefix="/api", tags=["item-grouping"])
app.include_router(dayoff.router, prefix="/api", tags=["day-off"])
app.include_router(trx_type.router, prefix="/api", tags=["transaction-types"])
app.include_router(sysconfig.router, prefix="/api", tags=["system-config"])


@app.get("/api/health")
async def health():
    factory = await get_session_factory()
    async with factory() as session:
        row = (await session.execute(text("SELECT 1 AS ok"))).first()
    return {"api": "ok", "db": "ok" if row and row.ok == 1 else "fail"}
