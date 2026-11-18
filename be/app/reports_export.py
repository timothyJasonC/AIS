"""File renderers for the accounting reports built by routers/reports.py.

Both renderers read the already-built report dict (no DB access) so the JSON
endpoints and the /export endpoints always show identical numbers:
- XLSX (openpyxl): one sheet per report ("Neraca" / "Laba Rugi") — header
  block, per-section labelled tables, indent by COA level, money cells numeric
  with '#,##0.00', section totals with a thin top border.
- PDF (reportlab platypus, A4 portrait): same content laid out as the web
  sheet — company header, section tables (Perkiraan | Saldo [| Saldo Awal])
  with per-level indentation, LINEBEFORE rules on total lines, totals box at
  the bottom of the last page, page number in the footer.
"""
import datetime as dt
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, Side
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_RIGHT
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

COMPANY = "PT Median Sejahtera"
MONEY_FMT = "#,##0.00"

# --- XLSX styles (openpyxl uses hex without '#') ------------------------------
_X_TITLE = Font(bold=True, size=14, color="1E293B")
_X_SUB = Font(bold=True, size=11, color="1E293B")
_X_NOTE = Font(size=9, color="64748B")
_X_LABEL = Font(bold=True, color="334155")
_X_HEAD = Font(bold=True, size=9, color="64748B")
_X_GROUP = Font(bold=True, color="1E293B")
_X_TOTAL = Font(bold=True, color="0F172A")
_X_THIN_TOP = Border(top=Side(style="thin", color="94A3B8"))

# --- PDF palette mirrors the web sheet (slate scale + brand rule) -------------
_C_TEXT = colors.HexColor("#334155")
_C_DARK = colors.HexColor("#0F172A")
_C_MUTED = colors.HexColor("#64748B")
_C_FAINT = colors.HexColor("#94A3B8")
_C_RULE = colors.HexColor("#4F46E5")
_C_HAIRLINE = colors.HexColor("#E2E8F0")
_C_GROUP_BG = colors.HexColor("#F8FAFC")

INDENT_STEP = 10  # pt of left padding per COA level (PDF)


def _fmt_money(v) -> str:
    """id-ID style like the web sheet: 1,234,567.89 (comma thousands)."""
    if v is None:
        return ""
    try:
        return format(float(v), ",.2f")
    except (TypeError, ValueError):
        return ""


def _money_num(v):
    """Value for XLSX money cells: always numeric so cells stay aggregatable."""
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def _acct_name(r: dict) -> str:
    return r["account_name"] or r["account_no"]


def _esc(s: str) -> str:
    """Account names flow into reportlab's mini-HTML markup."""
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _acct_label(r: dict) -> str:
    """Name + small monospace account code, same combo the web table shows."""
    return (
        f"{_esc(_acct_name(r))}  "
        f"<font face='Courier' size=7 color='#94A3B8'>{_esc(r['account_no'])}</font>"
    )


def _meta(data: dict, report: str) -> tuple[str, str]:
    """(report title, subtitle w/ period + compare note) straight from meta."""
    m = data["meta"]
    if report == "balance_sheet":
        title = "NERACA"
        sub = f"Per {m['as_of']}"
        if m.get("opening_as_of"):
            sub += f"  ·  Saldo awal per {m['opening_as_of']}"
    elif report == "analytic":
        title = "LAPORAN ANALITIK PEMBELIAN"
        sub = f"{m['from']} s.d. {m['to']}  ·  Commitment dari Purchase Order, Aktual dari Purchase Invoice (terotorisasi)"
    else:
        title = "LAPORAN LABA RUGI"
        sub = f"{m['from']} s.d. {m['to']}"
        if m.get("prev_from"):
            sub += f"  ·  Pembanding {m['prev_from']} s.d. {m['prev_to']}"
    scope = f"Kantor {m['id_kantor']} · Cabang {m['id_cabang']} · Dicetak {dt.date.today().isoformat()}"
    return title, f"{sub}\n{scope}"


def _row_prev(r: dict):
    v = r.get("prev_balance")
    return v if v is not None else 0.0


def _show_prev(data: dict, report: str) -> bool:
    if data["meta"]["compare"] == "none":
        return False
    if report == "balance_sheet":
        return True
    # P&L only ever carries per-row compare data when prev_summary came back
    return data.get("prev_summary") is not None


# =============================================================================
# XLSX (openpyxl)
# =============================================================================

def _x_header(ws, title: str, sub: str) -> None:
    ws["A1"] = COMPANY
    ws["A1"].font = _X_TITLE
    ws["A2"] = title
    ws["A2"].font = _X_SUB
    ws["A3"] = sub
    ws["A3"].font = _X_NOTE


def _x_table_header(ws, row: int, show_prev: bool) -> int:
    ws.cell(row=row, column=1, value="Perkiraan").font = _X_HEAD
    ws.cell(row=row, column=2, value="Saldo").font = _X_HEAD
    ws.cell(row=row, column=2).alignment = Alignment(horizontal="right")
    if show_prev:
        c = ws.cell(row=row, column=3, value="Saldo Awal")
        c.font = _X_HEAD
        c.alignment = Alignment(horizontal="right")
    return row + 1


def _x_row(ws, row: int, r: dict, show_prev: bool) -> int:
    c = ws.cell(row=row, column=1, value=f"{_acct_name(r)} ({r['account_no']})")
    c.alignment = Alignment(indent=1 + int(r["level"]))  # group/leaf indent by COA level
    if r["is_group"]:
        c.font = _X_GROUP
    b = ws.cell(row=row, column=2, value=_money_num(r["balance"]))
    b.number_format = MONEY_FMT
    if r["is_group"]:
        b.font = _X_GROUP
    if show_prev:
        d = ws.cell(row=row, column=3, value=_money_num(_row_prev(r)))
        d.number_format = MONEY_FMT
        d.font = _X_NOTE
    return row + 1


def _x_total_row(ws, row: int, label: str, value, prev, show_prev: bool) -> int:
    c = ws.cell(row=row, column=1, value=label)
    c.font = _X_TOTAL
    c.border = _X_THIN_TOP
    b = ws.cell(row=row, column=2, value=_money_num(value))
    b.number_format = MONEY_FMT
    b.font = _X_TOTAL
    b.border = _X_THIN_TOP
    if show_prev:
        d = ws.cell(row=row, column=3, value=_money_num(prev))
        d.number_format = MONEY_FMT
        d.font = _X_TOTAL
        d.border = _X_THIN_TOP
    return row + 1


def _x_tail(ws, row: int, blank: bool) -> int:
    return row + (2 if blank else 1)


def _x_finish(ws, show_prev: bool) -> None:
    ws.column_dimensions["A"].width = 54
    ws.column_dimensions["B"].width = 18
    if show_prev:
        ws.column_dimensions["C"].width = 18
    ws.sheet_view.showGridLines = False


def balance_sheet_xlsx(data: dict) -> bytes:
    title, sub = _meta(data, "balance_sheet")
    show_prev = _show_prev(data, "balance_sheet")
    wb = Workbook()
    ws = wb.active
    ws.title = "Neraca"
    _x_header(ws, title, sub)
    row = 5
    for sec in data["sections"]:
        ws.cell(row=row, column=1, value=sec["label"]).font = _X_LABEL
        row += 1
        row = _x_table_header(ws, row, show_prev)
        for r in sec["rows"]:
            row = _x_row(ws, row, r, show_prev)
        row = _x_total_row(ws, row, f"Total {sec['label'].title()}", sec["total"],
                           sec.get("total_prev"), show_prev)
        row = _x_tail(ws, row, blank=True)
    t = data["totals"]
    kl_prev = None
    if show_prev:
        kl_prev = round(sum((sec.get("total_prev") or 0.0)
                            for sec in data["sections"] if sec["label"] != "ASET"), 2)
    row = _x_total_row(ws, row, "Total Aset", t["total_aset"], t.get("total_aset_prev"), show_prev)
    _x_total_row(ws, row, "Total Kewajiban dan Modal", t["total_kewajiban_modal"], kl_prev, show_prev)
    _x_finish(ws, show_prev)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def profit_loss_xlsx(data: dict) -> bytes:
    title, sub = _meta(data, "profit_loss")
    show_prev = _show_prev(data, "profit_loss")
    p = data.get("prev_summary") or {}
    wb = Workbook()
    ws = wb.active
    ws.title = "Laba Rugi"
    _x_header(ws, title, sub)
    row = 5
    for sec in data["sections"]:
        label = "HARGA POKOK PENJUALAN" if sec["label"].startswith("HARGA") else sec["label"]
        ws.cell(row=row, column=1, value=label).font = _X_LABEL
        row += 1
        row = _x_table_header(ws, row, show_prev)
        for r in sec["rows"]:
            row = _x_row(ws, row, r, show_prev)
        prev_total = p.get({"PENDAPATAN": "revenue", "HARGA POKOK PENJUALAN": "hpp"}.get(
            sec["label"], "opex"))
        row = _x_total_row(ws, row, f"Total {sec['label'].title()}", sec["total"], prev_total, show_prev)
        row = _x_tail(ws, row, blank=True)
    s = data["summary"]
    row = _x_total_row(ws, row, "Laba Kotor", s["gross_profit"], p.get("gross"), show_prev)
    row = _x_total_row(ws, row, "Laba Bersih", s["net_profit"], p.get("net"), show_prev)
    _x_finish(ws, show_prev)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _analytic_xlsx(data: dict) -> bytes:
    """Laporan Analitic Pembelian: Analitik | Commitment | Aktual | Selisih."""
    title, sub = _meta(data, "analytic")
    wb = Workbook()
    ws = wb.active
    ws.title = "Analitik"
    _x_header(ws, title, sub)
    row = 5
    for col, h in enumerate(("Analitik", "Commitment", "Aktual", "Selisih"), start=1):
        c = ws.cell(row=row, column=col, value=h)
        c.font = _X_HEAD
        if col > 1:
            c.alignment = Alignment(horizontal="right")
    row += 1
    for r in data["rows"]:
        code = r["id_analytic_account"]
        ws.cell(row=row, column=1,
                value=f"{r['nama_analytic_account']} ({code})" if code
                else r["nama_analytic_account"])
        for key, col in (("commitment", 2), ("actual", 3), ("variance", 4)):
            b = ws.cell(row=row, column=col, value=_money_num(r[key]))
            b.number_format = MONEY_FMT
        row += 1
    t = data["totals"]
    c = ws.cell(row=row, column=1, value="TOTAL")
    c.font = _X_TOTAL
    c.border = _X_THIN_TOP
    for key, col in (("commitment", 2), ("actual", 3), ("variance", 4)):
        b = ws.cell(row=row, column=col, value=_money_num(t[key]))
        b.number_format = MONEY_FMT
        b.font = _X_TOTAL
        b.border = _X_THIN_TOP
    ws.column_dimensions["A"].width = 46
    for col in "BCD":
        ws.column_dimensions[col].width = 18
    ws.sheet_view.showGridLines = False
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


# =============================================================================
# PDF (reportlab platypus, A4 portrait)
# =============================================================================

_P_BRAND = ParagraphStyle("brand", fontName="Helvetica", fontSize=8,
                          textColor=_C_MUTED, spaceAfter=1)
_P_TITLE = ParagraphStyle("rtitle", fontName="Helvetica-Bold", fontSize=16,
                          textColor=_C_DARK, spaceAfter=2)
_P_META = ParagraphStyle("rmeta", fontName="Helvetica", fontSize=9,
                         textColor=_C_MUTED, leading=13, alignment=TA_CENTER)
_P_REPORT = ParagraphStyle("rreport", fontName="Helvetica-Bold", fontSize=13,
                           textColor=_C_DARK, alignment=TA_CENTER, spaceBefore=12)
_P_SUB = ParagraphStyle("rsub", fontName="Helvetica", fontSize=9.5,
                        textColor=_C_MUTED, alignment=TA_CENTER, spaceAfter=6, leading=13)
_P_SECTION = ParagraphStyle("rsec", fontName="Helvetica-Bold", fontSize=10.5,
                            textColor=_C_DARK, spaceBefore=14, spaceAfter=4)
_P_TH = ParagraphStyle("th", fontName="Helvetica-Bold", fontSize=8,
                       textColor=_C_FAINT, alignment=TA_CENTER)
_P_TH_R = ParagraphStyle("thr", parent=_P_TH, alignment=TA_RIGHT)
_P_CELL = ParagraphStyle("cell", fontName="Helvetica", fontSize=9,
                         textColor=_C_TEXT, leading=12)
_P_CELL_B = ParagraphStyle("cellb", parent=_P_CELL, fontName="Helvetica-Bold",
                           textColor=_C_DARK)

# cell styles per (COA level, bold): leftPadding = level * INDENT_STEP
_CELL_STYLES: dict[tuple[int, bool], ParagraphStyle] = {}


def _cell_style(level: int, bold: bool) -> ParagraphStyle:
    key = (level, bold)
    if key not in _CELL_STYLES:
        base = _P_CELL_B if bold else _P_CELL
        _CELL_STYLES[key] = ParagraphStyle(
            f"cell{level}{'b' if bold else ''}", parent=base, leftPadding=level * INDENT_STEP
        )
    return _CELL_STYLES[key]


def _pdf_col_widths(name_w: float, show_prev: bool) -> list[float]:
    return [name_w, 33 * mm] + ([31 * mm] if show_prev else [])


def _pdf_table_style(n_rows: int, group_rows: list[int], total_rows: list[int],
                     bold_money_rows: list[int]) -> TableStyle:
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LINEBELOW", (0, 0), (-1, 0), 0.5, _C_FAINT),
        ("LINEBELOW", (0, n_rows - 1), (-1, n_rows - 1), 0.5, _C_HAIRLINE),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
        ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
    ]
    for i in group_rows:
        cmds.append(("BACKGROUND", (0, i), (-1, i), _C_GROUP_BG))
    for i in total_rows:
        cmds.append(("LINEBEFORE", (0, i), (-1, i), 0.7, _C_MUTED))
    for i in bold_money_rows:
        cmds.append(("FONTNAME", (1, i), (-1, i), "Helvetica-Bold"))
        cmds.append(("TEXTCOLOR", (1, i), (-1, i), _C_DARK))
    return TableStyle(cmds)


def _pdf_section(rows: list[dict], total_label: str, total, total_prev,
                 show_prev: bool, name_w: float) -> Table:
    """One section: Perkiraan|Saldo[|Saldo Awal] header, indented account rows,
    bold total line w/ LINEBEFORE."""
    head = [Paragraph("Perkiraan", _P_TH), Paragraph("Saldo", _P_TH_R)]
    if show_prev:
        head.append(Paragraph("Saldo Awal", _P_TH_R))
    data = [head]
    group_rows, total_rows, bold_rows = [], [], []
    for i, r in enumerate(rows, start=1):
        cell = [Paragraph(_acct_label(r), _cell_style(int(r["level"]), bool(r["is_group"]))),
                _fmt_money(r["balance"])]
        if show_prev:
            cell.append(_fmt_money(_row_prev(r)))
        data.append(cell)
        if r["is_group"]:
            group_rows.append(i)
    total_rows.append(len(rows) + 1)
    bold_rows.append(len(rows) + 1)
    tcell = [Paragraph(_esc(total_label), _P_CELL_B), _fmt_money(total)]
    if show_prev:
        tcell.append(_fmt_money(total_prev))
    data.append(tcell)
    t = Table(data, colWidths=_pdf_col_widths(name_w, show_prev), repeatRows=1)
    t.setStyle(_pdf_table_style(len(data), group_rows, total_rows, bold_rows))
    return t


def _pdf_totals_box(lines: list[tuple[str, object, object]], show_prev: bool,
                    name_w: float) -> Table:
    """Totals box at the bottom of the report (label + bold money, framed)."""
    data = []
    for label, v, prev in lines:
        cell = [Paragraph(_esc(label), _P_CELL_B), _fmt_money(v)]
        if show_prev:
            cell.append(_fmt_money(prev))
        data.append(cell)
    t = Table(data, colWidths=_pdf_col_widths(name_w, show_prev))
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 3.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
        ("BOX", (0, 0), (-1, -1), 0.8, _C_MUTED),
    ]
    for i in range(len(data)):
        cmds.append(("FONTNAME", (1, i), (-1, i), "Helvetica-Bold"))
        cmds.append(("TEXTCOLOR", (1, i), (-1, i), _C_DARK))
    for i in range(1, len(data)):
        cmds.append(("LINEBEFORE", (0, i), (-1, i), 0.5, _C_FAINT))
    t.setStyle(TableStyle(cmds))
    return t


def _pdf_story(kind: str, data: dict, name_w: float, show_prev: bool) -> list:
    title, sub = _meta(data, kind)
    period, scope = sub.split("\n", 1)
    story: list = [
        Paragraph("BeMediOn", _P_BRAND),
        Paragraph(COMPANY, _P_TITLE),
        Spacer(1, 4),
        Paragraph(_esc(title), _P_REPORT),
        Paragraph(_esc(period), _P_SUB),
        Paragraph(_esc(scope), _P_META),
    ]
    rule = Table([[""]], colWidths=[name_w + 33 * mm + (31 * mm if show_prev else 0)],
                 rowHeights=[1.2])
    rule.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), _C_RULE)]))
    story += [rule, Spacer(1, 2)]
    if kind == "balance_sheet":
        for sec in data["sections"]:
            story.append(Paragraph(sec["label"].title(), _P_SECTION))
            story.append(_pdf_section(sec["rows"],
                                      f"Total {sec['label'].title()}", sec["total"],
                                      sec.get("total_prev"), show_prev, name_w))
            story.append(Spacer(1, 6))
        t = data["totals"]
        kl_prev = None
        if show_prev:
            kl_prev = round(sum((sec.get("total_prev") or 0.0)
                                for sec in data["sections"] if sec["label"] != "ASET"), 2)
        story.append(Spacer(1, 8))
        story.append(_pdf_totals_box(
            [("Total Aset", t["total_aset"], t.get("total_aset_prev")),
             ("Total Kewajiban dan Modal", t["total_kewajiban_modal"], kl_prev)],
            show_prev, name_w))
    else:
        p = data.get("prev_summary") or {}
        keys = {"PENDAPATAN": "revenue", "HARGA POKOK PENJUALAN": "hpp"}
        for sec in data["sections"]:
            story.append(Paragraph(sec["label"].title(), _P_SECTION))
            story.append(_pdf_section(sec["rows"],
                                      f"Total {sec['label'].title()}", sec["total"],
                                      p.get(keys.get(sec["label"], "opex")), show_prev, name_w))
            story.append(Spacer(1, 6))
        s = data["summary"]
        story.append(Spacer(1, 8))
        story.append(_pdf_totals_box(
            [("Laba Kotor", s["gross_profit"], p.get("gross")),
             ("Laba Bersih", s["net_profit"], p.get("net"))],
            show_prev, name_w))
    return story


def _pdf_bytes(title: str, story: list) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, title=title, author=COMPANY,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=20 * mm,
    )

    def footer(canvas, _doc):
        canvas.saveState()
        canvas.setStrokeColor(_C_FAINT)
        canvas.setLineWidth(0.5)
        canvas.line(18 * mm, 14 * mm, A4[0] - 18 * mm, 14 * mm)
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(_C_MUTED)
        canvas.drawString(18 * mm, 9.5 * mm, f"{COMPANY} — {title}")
        canvas.drawRightString(A4[0] - 18 * mm, 9.5 * mm, f"Halaman {canvas.getPageNumber()}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()


# ---------- PDF: Laporan Analitic Pembelian (sesi 2026-11-18) ---------------

def _analytic_label(r: dict) -> str:
    code = r["id_analytic_account"]
    if not code:
        return _esc(r["nama_analytic_account"])
    return (f"{_esc(r['nama_analytic_account'])}  "
            f"<font face='Courier' size=7 color='#94A3B8'>{_esc(code)}</font>")


def _analytic_pdf(data: dict) -> bytes:
    """One 4-column table (Analitik | Commitment | Aktual | Selisih) + bold
    TOTAL row — simpler than the COA sheets: flat rows, no hierarchy."""
    title, sub = _meta(data, "analytic")
    period, scope = sub.split("\n", 1)
    col_w = [A4[0] - 36 * mm - 96 * mm, 32 * mm, 32 * mm, 32 * mm]
    body = [[Paragraph("Analitik", _P_TH), Paragraph("Commitment", _P_TH_R),
             Paragraph("Aktual", _P_TH_R), Paragraph("Selisih", _P_TH_R)]]
    for r in data["rows"]:
        body.append([Paragraph(_analytic_label(r), _P_CELL),
                     _fmt_money(r["commitment"]), _fmt_money(r["actual"]),
                     _fmt_money(r["variance"])])
    t = data["totals"]
    body.append([Paragraph("TOTAL", _P_CELL_B), _fmt_money(t["commitment"]),
                 _fmt_money(t["actual"]), _fmt_money(t["variance"])])
    last = len(body) - 1
    tbl = Table(body, colWidths=col_w, repeatRows=1)
    tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LINEBELOW", (0, 0), (-1, 0), 0.5, _C_FAINT),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
        ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
        ("LINEBEFORE", (0, last), (-1, last), 0.7, _C_MUTED),
        ("FONTNAME", (1, last), (-1, last), "Helvetica-Bold"),
        ("TEXTCOLOR", (0, last), (-1, last), _C_DARK),
    ]))
    rule = Table([[""]], colWidths=[A4[0] - 36 * mm], rowHeights=[1.2])
    rule.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), _C_RULE)]))
    story = [
        Paragraph("BeMediOn", _P_BRAND),
        Paragraph(COMPANY, _P_TITLE),
        Spacer(1, 4),
        Paragraph(_esc(title), _P_REPORT),
        Paragraph(_esc(period), _P_SUB),
        Paragraph(_esc(scope), _P_META),
        rule, Spacer(1, 2), tbl,
    ]
    return _pdf_bytes("Laporan Analitik Pembelian", story)


def render_report(report: str, data: dict, kind: str) -> bytes:
    """(report, kind) -> file bytes; kind is 'pdf' or 'xlsx', report is
    'balance_sheet', 'profit_loss' or 'analytic'. Reads the dict from build_* only."""
    if kind not in ("pdf", "xlsx"):
        raise ValueError(f"unknown export format: {kind!r}")
    if report not in ("balance_sheet", "profit_loss", "analytic"):
        raise ValueError(f"unknown report: {report!r}")
    if kind == "xlsx":
        if report == "analytic":
            return _analytic_xlsx(data)
        return balance_sheet_xlsx(data) if report == "balance_sheet" else profit_loss_xlsx(data)
    if report == "analytic":
        return _analytic_pdf(data)
    show_prev = _show_prev(data, report)
    title = "Neraca" if report == "balance_sheet" else "Laporan Laba Rugi"
    name_w = A4[0] - 36 * mm - 33 * mm - (31 * mm if show_prev else 0)
    return _pdf_bytes(title, _pdf_story(report, data, name_w, show_prev))
