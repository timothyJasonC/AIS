from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from fastapi.responses import JSONResponse

from sqlalchemy import text

from .core.db import close_engine, get_session_factory, init_engine
from .core.seed import seed
from .core.service import ApiLogicError, envelope
from .routers import auth, inventory, masters, purchase, reports, sales, setup


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_engine()
    await seed()
    yield
    await close_engine()


app = FastAPI(title="MEDIAN Remake API", version="0.1.0", lifespan=lifespan)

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


app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(setup.router, prefix="/api", tags=["setup"])
app.include_router(masters.router, prefix="/api", tags=["masters"])
app.include_router(sales.router, prefix="/api", tags=["sales"])
app.include_router(purchase.router, prefix="/api", tags=["purchase"])
app.include_router(inventory.router, prefix="/api", tags=["inventory"])
app.include_router(reports.router, prefix="/api", tags=["reports"])


@app.get("/api/health")
async def health():
    factory = await get_session_factory()
    async with factory() as session:
        row = (await session.execute(text("SELECT 1 AS ok"))).first()
    return {"api": "ok", "db": "ok" if row and row.ok == 1 else "fail"}
