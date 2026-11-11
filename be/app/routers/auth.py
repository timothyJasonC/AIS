from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.access import (MODULE_LABELS, RANK_LABEL, load_levels, set_levels)
from ..core.config import settings
from ..core.db import get_session
from ..core.models import RemakeUsers
from ..core.security import create_token, get_current_user, hash_password, verify_password

router = APIRouter()


@router.post("/login")
async def login(body: dict = Body(...), session: AsyncSession = Depends(get_session)):
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    if not username or not password:
        raise HTTPException(status_code=422, detail="username and password required")

    user = await session.scalar(select(RemakeUsers).where(RemakeUsers.username == username))
    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="invalid username or password")

    token = create_token(
        username=user.username,
        fullname=user.fullname,
        id_kantor=user.id_kantor,
        id_cabang=user.id_cabang,
        role=user.role,
    )
    return {
        "token": token,
        "user": {
            "username": user.username,
            "fullname": user.fullname,
            "role": user.role,
            "id_kantor": user.id_kantor,
            "id_cabang": user.id_cabang,
        },
    }


@router.get("/me")
async def me(user: dict = Depends(get_current_user)):
    return {"username": user["sub"], "fullname": user["name"], "role": user["role"],
            "id_kantor": user["id_kantor"], "id_cabang": user["id_cabang"]}


async def _require_admin(user: dict) -> None:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="admin only")


@router.get("/users")
async def list_users(user: dict = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    await _require_admin(user)
    users = (await session.scalars(select(RemakeUsers).order_by(RemakeUsers.id))).all()
    return {
        "rows": [
            {
                "id": u.id,
                "username": u.username,
                "fullname": u.fullname,
                "role": u.role,
                "id_kantor": u.id_kantor,
                "id_cabang": u.id_cabang,
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in users
        ]
    }


@router.post("/users")
async def create_user(body: dict = Body(...), user: dict = Depends(get_current_user),
                      session: AsyncSession = Depends(get_session)):
    await _require_admin(user)
    username = str(body.get("username", "")).strip()
    password = str(body.get("password", ""))
    if not username or len(password) < 6:
        raise HTTPException(status_code=422, detail="username required, password min 6 chars")
    try:
        session.add(
            RemakeUsers(
                username=username,
                password_hash=hash_password(password),
                fullname=str(body.get("fullname", username)),
                role=str(body.get("role", "user")),
                id_kantor=str(body.get("id_kantor", settings.default_id_kantor)),
                id_cabang=str(body.get("id_cabang", settings.default_id_cabang)),
            )
        )
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=409, detail=f"username '{username}' already exists")
    return {"ok": True, "username": username}


@router.get("/permissions")
async def permissions(user: dict = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    """Effective module access for the CALLER (FE uses it to filter the sidebar
    and hide buttons). Admin gets the full ladder implied by role=admin."""
    role = user.get("role", "user")
    if role == "admin":
        return {"role": role, "access": {m: "authorize" for m in MODULE_LABELS}}
    levels = await load_levels(session, user["sub"])
    return {"role": role,
            "access": {m: RANK_LABEL[lv] for m, lv in levels.items() if lv}}


@router.get("/access")
async def get_access(username: str = Query(..., min_length=1),
                     user: dict = Depends(get_current_user),
                     session: AsyncSession = Depends(get_session)):
    await _require_admin(user)
    levels = await load_levels(session, username)
    return {"username": username,
            "access": {m: RANK_LABEL[lv] for m, lv in levels.items() if lv}}


@router.put("/access")
async def put_access(body: dict = Body(...), user: dict = Depends(get_current_user),
                     session: AsyncSession = Depends(get_session)):
    """Replace one user's module access wholesale. Body:
    {"username": "...", "access": {"sales": "write", "reports": "read", ...}}
    Modules omitted from the map end up with NO access."""
    await _require_admin(user)
    username = str(body.get("username", "")).strip()
    access = body.get("access") or {}
    if not isinstance(access, dict):
        raise HTTPException(status_code=422, detail="access must be an object")
    if await session.scalar(select(func.count()).select_from(RemakeUsers)
                            .where(RemakeUsers.username == username)) == 0:
        raise HTTPException(status_code=404, detail=f"username '{username}' not found")
    bad = [f"{m}:{l}" for m, l in access.items()
           if m not in MODULE_LABELS or l not in ("read", "write", "authorize")]
    if bad:
        raise HTTPException(status_code=422, detail="modul/level tidak valid: " + ", ".join(bad))
    await set_levels(session, username, access)
    await session.commit()
    return {"ok": True, "username": username}


@router.post("/users/{username}/password")
async def reset_password(username: str, body: dict = Body(...), user: dict = Depends(get_current_user),
                         session: AsyncSession = Depends(get_session)):
    await _require_admin(user)
    password = str(body.get("password", ""))
    if len(password) < 6:
        raise HTTPException(status_code=422, detail="password min 6 chars")
    result = await session.execute(
        update(RemakeUsers)
        .where(RemakeUsers.username == username)
        .values(password_hash=hash_password(password))
    )
    await session.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail=f"username '{username}' not found")
    return {"ok": True}
