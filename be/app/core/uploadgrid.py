"""Shared upload reader for the import previews (journal.py + io.py).

Accepts the two formats users actually produce: .xlsx (openpyxl) and .csv.
CSV handling: utf-8 BOM tolerant, delimiter sniffed from the header line
among  ,  ;  <tab>  — Indonesian Excel exports default to ';'. Returns the
grid (header row + data rows) exactly like ws.iter_rows(values_only=True):
CSV cells are strings; the preview's own coercion (_jdate/_coerce/float)
already digests strings, and empty numeric cells surface as row errors.
"""
import csv as _csv
import io as _io


def read_grid(filename: str, content: bytes) -> list[list]:
    name = (filename or "").lower()
    if name.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        header = text.split("\n", 1)[0]
        counts = {d: header.count(d) for d in (",", ";", "\t")}
        delim = max(counts, key=counts.get) if max(counts.values()) > 0 else ","
        return [list(r) for r in _csv.reader(_io.StringIO(text), delimiter=delim)]

    if name.endswith(".xlsm"):
        # macros are legacy-accounting habits; keep the cells, drop the macros
        pass
    from openpyxl import load_workbook

    wb = load_workbook(_io.BytesIO(content), read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    return list(ws.iter_rows(values_only=True))
