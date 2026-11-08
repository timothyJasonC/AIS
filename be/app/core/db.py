"""Database access — PostgreSQL 17 via asyncpg.

Single pathway now: the SQLAlchemy async engine/session (`get_session`).
The old aiomysql pool existed only for the legacy stored-procedure caller;
all business logic lives in the Python service layer (`core/service.py`,
`core/doc_crud.py`), so the SP caller and its pool are gone.
"""
from typing import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from .config import settings

_engine = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


def _dsn() -> str:
    return (
        f"postgresql+asyncpg://{settings.db_user}:{settings.db_password}"
        f"@{settings.db_host}:{settings.db_port}/{settings.db_name}"
    )


def _configure_engine():
    global _engine, _session_factory
    _engine = create_async_engine(_dsn(), pool_pre_ping=True)
    _session_factory = async_sessionmaker(_engine, expire_on_commit=False)


async def init_engine() -> None:
    if _session_factory is None:
        _configure_engine()


async def close_engine() -> None:
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None


async def get_session_factory() -> async_sessionmaker[AsyncSession]:
    if _session_factory is None:
        await init_engine()
    return _session_factory


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: yields an ORM session per request."""
    factory = await get_session_factory()
    async with factory() as session:
        yield session
