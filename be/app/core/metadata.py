"""On-demand Core reflection of the legacy tables the API touches.

The schema itself is owned by the legacy dump; we only ever READ its structure.
Tables are reflected once and cached. If a table does not exist, reflect fails
loudly — that is a schema bug, not a runtime condition to paper over.
"""
from __future__ import annotations

import asyncio

from sqlalchemy import MetaData, Table

from .db import get_session_factory

_metadata = MetaData()
_cache: dict[str, Table] = {}
_lock = asyncio.Lock()


def _reflect_one(sync_conn, name: str) -> Table:
    return Table(name, _metadata, autoload_with=sync_conn)


async def get_table(name: str) -> Table:
    async with _lock:
        if name in _cache:
            return _cache[name]
        factory = await get_session_factory()
        async with factory() as session:
            conn = await session.connection()  # AsyncConnection.run_sync hands the *sync Connection* to the callable (AsyncSession.run_sync would hand it a Session — wrong object for autoload_with)
            table = await conn.run_sync(_reflect_one, name)
        _cache[name] = table
        return table


async def prefetch(names: list[str]) -> None:
    for n in names:
        await get_table(n)
