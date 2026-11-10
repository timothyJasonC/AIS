// Odoo-style record slugs: "00001-beras-pandan-wangi-5kg". The record id is
// always the part before the first dash, so parsing never needs the name.

export function slugify(value: string | null | undefined): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function recordHref(base: string, id: string | number, name?: string | null): string {
  const slug = slugify(name);
  return `${base}/${encodeURIComponent(String(id))}${slug ? `-${slug}` : ""}`;
}

export function idFromSlug(slug: string | string[] | undefined): string {
  const s = Array.isArray(slug) ? slug.join("/") : String(slug ?? "");
  return decodeURIComponent(s.split("-")[0] ?? "");
}
