# Backend module contract (read fully before coding)

FastAPI app wraps the ERP's MariaDB stored procedures. Core is DONE and tested —
do NOT touch these files:

    be/app/core/{config,db,sp,crud,security,seed}.py
    be/app/main.py  (already includes every module router)
    be/app/routers/{auth,system}.py

You only write YOUR assigned router file(s) under `be/app/routers/`.
Each file must keep `from fastapi import APIRouter` + `router = APIRouter()`.

## How endpoints are made

Use the factory from `app.core.crud`:

```python
from fastapi import APIRouter
from ..core.crud import register_crud, sp_call
from ..core.security import get_current_user, user_ctx

router = APIRouter()

register_crud(
    router,
    "/items",
    display_sp="item_display",
    id_param="IDItem",
    create_sp="item_create",
    update_sp="item_update",
    delete_sp="item_delete",
    otorisasi_sp="item_otorisasi",
    # for documents with line items add:
    # details_display_sp="sales_order_details_display",
    # details_create_sp="sales_order_details_create",
    # details_delete_all_sp="sales_order_details_delete_all",
)
```

Generated endpoints (all JWT-protected; IDKantor/IDCabang/CreateUser/UpdateUser/
DeleteUser/OtorisasiUser are injected automatically from the token):

- `GET /api{path}?field1=&field2=&field3=&q1=&q2=&q3=` → calls display SP
- `POST /api{path}` body=JSON body → create SP, returns `{ok,proses,message,id_register,rows,...}`
- `PUT /api{path}` body (must include the id param) → update SP
- `DELETE /api{path}/{id}` → delete SP
- `POST /api{path}/{id}/authorize` body `{"status":1}` → otorisasi SP
- `GET|POST|DELETE /api{path}/{id}/details` → detail SPs

For endpoints that don't fit the factory, write a normal route and use
`await sp_call(proc_name, payload)` (payload keys are matched to SP IN-params
CASE-INSENSITIVELY; missing params get safe defaults).

## Conventions found in the legacy app

- Display SPs take (IDKantor, IDCabang, FieldName1..3, SearchData1..3) and only
  work for WHITELISTED FieldName combinations. Typical grid load =
  `field1=<id-ish field name>, field2="AllAktif", field3="", q1=<searchtext>`
  (empty q1 = match-all via LIKE '%%'). Copy the exact combos from the old page:
  grep the page code-behind, e.g.
  `grep -n 'vField[123] =' "/Users/rizky/Documents/median/Frontend/MEDIAN/MEDIAN/Pages/Registration/Items.aspx.cs"`
  or read the SP body's `IF FieldName1 = ... THEN` branches in
  `Database/median-20261102.sql`.
- Documents: create sets status_otorisasi=0; the `*_otorisasi` SP with
  StatusOtorisasi=1 approves/posts. Some SPs also have delete/reverse variants.
- Setup SPs (warehouse, department, taxes...) often take only IDKantor (no
  IDCabang) — call_sp injects both anyway; extra keys are ignored.

## Lookup the SP parameter names/types

- Full text reference (all 566 procs): `remake/docs/sp_signatures.txt`
  (`grep -A30 '^sales_order_create' remake/docs/sp_signatures.txt`)
- Live DB: `docker exec median-db mariadb -uroot -pmedian_root median -e "SHOW CREATE PROCEDURE x"`

## Testing (live server, hot-reloads on save)

```bash
TOKEN=$(curl -s -X POST http://localhost:8000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin123"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -s "http://localhost:8000/api/items?field1=IDItem&field2=AllAktif" -H "Authorization: Bearer $TOKEN"
curl -s -X POST http://localhost:8000/api/items -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"IDItem":"","ItemType":"1","ItemName":"X","StatusAktif":1}'
```

Seeded data: kantor `02040001`, branches `000001`/`000002` (admin token is set to
000001), 1 item (00001 Tempe), 2 vendors, 4 GL accounts, 3 taxes, setup_references
and system_date present. Old .NET source for behavior reference:
`/Users/rizky/Documents/median/Frontend/MEDIAN/MEDIAN/Pages/`.

Rules: never modify the DB schema; smoke-test EVERY endpoint you add; verify
`http://localhost:8000/api/health` returns ok after your changes (uvicorn
--reload restarts on save; if your file breaks imports ALL routes go down —
fix before finishing).
