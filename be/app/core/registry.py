"""Registry of entities that the generic Import/Export endpoints (/api/io/*)
can operate on. register_setup / register_master / register_doc push an entry
here at route-registration time, so io.py never duplicates table config.

kind: "setup" | "master" | "doc"
  - setup/master: export + import (dry-run preview -> commit)
  - doc (header+detail documents): EXPORT ONLY for now — a flat sheet can't
    safely express multi-line documents with posting side effects.
Journal (master_transaksi) is intentionally NOT here: it has bespoke import
guards in routers/journal.py (anti double-posting per no_package / identical
active leg — accounting safety), see PROGRESS sesi 8/9.
"""

IO_REGISTRY: dict[str, dict] = {}


def register_io(
    path: str, *, kind: str, table: str, id_col: str,
    name_col: str | None = None,
    list_cols: tuple[str, ...] = (),
    required: tuple[str, ...] = (),
    cabang_scoped: bool = True,
    allow_import: bool = True,
    spec=None,  # DocSpec, for doc export decoration
) -> None:
    IO_REGISTRY[path] = {
        "path": path, "kind": kind, "table": table, "id_col": id_col,
        "name_col": name_col, "list_cols": tuple(list_cols),
        "required": tuple(required), "cabang_scoped": cabang_scoped,
        "allow_import": allow_import, "spec": spec,
    }
