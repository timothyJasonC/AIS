# Frontend page contract

Next.js 15 app router + Tailwind v4, in `remake/fe`. Scaffold EXISTS — do not touch:

    app/layout.tsx, app/globals.css, app/login/page.tsx, app/(app)/layout.tsx,
    app/(app)/page.tsx (dashboard), lib/api.ts, components/ui.tsx,
    components/crud.tsx, components/doc.tsx, components/sidebar.tsx (nav is fixed)

You only add page files under `app/(app)/<area>/page.tsx` (they are client
components that configure the two generic components):

- `EntityCrudPage` (from @/components/crud) — master-data screens (list +
  search + create/edit dialog + authorize/delete).
- `DocPage` (from @/components/doc) — transaction documents (header list +
  create dialog + per-document detail view with add-row line editor).

Every page file is small:

```tsx
"use client";
import { DocPage } from "@/components/doc";
export default function Page() {
  return <DocPage title="..." apiPath="/sales/orders" idParam="IDSalesOrder" ... />;
}
```

## Getting the config right (columns, fields, combos)

- SP parameter names (PascalCase, used in formFields/PUT bodies):
  `remake/docs/sp_signatures.txt` — grep `^sales_order_create  ||`.
- Display SP result columns (snake_case, used in listQuery-independent
  `columns`): run the SP:
  `docker exec median-db mariadb -uroot -pmedian_root median -e "CALL sales_order_display('02040001','000001','IDSalesOrder','AllAktif','','','','')"`
  (or read the SELECT list in the SP body). Use those exact snake_case keys.
- Valid `listQuery` field1/field2 combos: the SP body's `IF FieldName1 = ...`
  whitelist, or the legacy page: grep `vField` in the matching .aspx.cs under
  `/Users/rizky/Documents/median/Frontend/MEDIAN/MEDIAN/Pages/`.
- Field labels: copy Indonesian/English labels from the legacy page's markup.
- Select options: `refCode: "00015"` for ref_umum_detil dropdowns,
  `optionsFrom: {path, value, label}` for entity dropdowns (e.g. items →
  `{path:"/items", value:"id_item", label:"nama_item"}` inside detail forms).
- formFields keys MUST be the SP parameter names exactly (IDCustomer,
  SalesOrderDate, ...). The list rows are snake_case; the components map
  automatically via camel→snake (IDItem → id_item) and also check the raw key.
  Set the ID field `readOnly: true` when editing existing rows (update SPs
  treat it as the identifier).
- Money/date/totals: dates → type "date" (SPs accept YYYY-MM-DD); decimal
  fields → type "number".

## BE endpoints you consume (already defined by backend routers)

GET /api{path}?field1=&field2=&field3=&q1= ; POST/PUT /api{path};
DELETE /api{path}/{id}; POST /api{path}/{id}/authorize {"status":1};
GET/POST/DELETE /api{path}/{id}/details. If unsure what exists, read the
router file in `be/app/routers/` (may still be updated by the backend team —
paths are fixed as in the assignment).

## Rules

- Dev servers already run: FE http://localhost:3000 (hot reload), BE
  http://localhost:8000 (hot reload). Login admin/admin123.
- After adding pages run `npx tsc --noEmit` (must stay clean) and curl the
  page's endpoint via the browser-equivalent curl (see docs/BACKEND_CONTRACT.md
  login snippet) to verify your `listQuery` returns rows and form fields match.
- Do not edit shared components; if something is missing, note it in your
  report instead.
