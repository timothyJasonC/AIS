"""File renderers for the accounting reports built by routers/reports.py.

Both renderers read the already-built report dict (no DB access) so the JSON
endpoints and the /export endpoints always show identical numbers:
- XLSX (openpyxl): one sheet per report ("Neraca" / "Laba Rugi") — header
  block, per-section labelled tables, indent by COA level, money cells numeric
  with '#,##0.00', section totals with a thin top border.
- PDF (reportlab platypus, A4 portrait): same content laid out as the web
  sheet — company header, section tables (Perkiraan | Debit | Kredit | Saldo)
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

# Company name is NOT hardcoded: every build_* in routers/reports.py puts
# meta.company_name (setup_kantor.nama_kantor of the ACTIVE company) into the
# data dict, so renamed companies and multi-company exports always print the
# right name. The fallback only covers hand-built dicts without meta.
_DEFAULT_COMPANY = "Perusahaan"


def _company(data: dict) -> str:
    return str((data.get("meta") or {}).get("company_name") or _DEFAULT_COMPANY)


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
    """(report title, subtitle w/ period note) straight from meta. Since the
    2026-11-21 adjustment both financial reports are ONE-date inquiries: data
    1 Jan s.d. tanggal — spelled out in the subtitle."""
    m = data["meta"]
    window = f"  ·  Akumulasi {m.get('window_from', m.get('from'))} s.d. {m.get('as_of', m.get('to'))}"
    if report == "balance_sheet":
        title = "NERACA"
        sub = f"Per {m['as_of']}"
    elif report == "analytic":
        title = "LAPORAN ANALITIK PEMBELIAN"
        sub = f"{m['from']} s.d. {m['to']}  ·  Commitment dari Purchase Order, Aktual dari Purchase Invoice (terotorisasi)"
    else:
        title = "LAPORAN LABA RUGI"
        sub = f"{m['from']} s.d. {m['to']}"
        window = ""
    scope = (f"Company {m.get('company_name') or m['id_kantor']}"
             f" · Dicetak {dt.date.today().isoformat()}")
    # filter jurnal (addition 2026-12-02) — ikut tercetak di subtitle file
    jf = f"  ·  Jurnal {m['journal']}" if m.get("journal") else ""
    return title, f"{sub}{window}{jf}\n{scope}"


# =============================================================================
# XLSX (openpyxl)
# =============================================================================

def _x_header(ws, company: str, title: str, sub: str) -> None:
    ws["A1"] = company
    ws["A1"].font = _X_TITLE
    ws["A2"] = title
    ws["A2"].font = _X_SUB
    ws["A3"] = sub
    ws["A3"].font = _X_NOTE


# GL-style layout (adjustment 2026-11-21): Perkiraan | Debit | Kredit | Saldo
# — Debit/Kredit = mutasi window inquiry, Saldo = saldo kumulatif s/d tanggal
# (mirrors the web table; the journal-line drill-down stays a web feature).
_X_COLS = ("Perkiraan", "Debit", "Kredit", "Saldo")


def _money_opt(v):
    """Plug rows (Laba Tahun Berjalan) carry no own postings -> blank cells."""
    return "" if v is None else _money_num(v)


def _x_table_header(ws, row: int) -> int:
    for i, h in enumerate(_X_COLS, start=1):
        c = ws.cell(row=row, column=i, value=h)
        c.font = _X_HEAD
        if i > 1:
            c.alignment = Alignment(horizontal="right")
    return row + 1


def _x_row(ws, row: int, r: dict) -> int:
    c = ws.cell(row=row, column=1, value=f"{_acct_name(r)} ({r['account_no']})")
    c.alignment = Alignment(indent=1 + int(r["level"]))  # group/leaf indent by COA level
    if r["is_group"]:
        c.font = _X_GROUP
    for col, key in ((2, "debit"), (3, "credit"), (4, "balance")):
        b = ws.cell(row=row, column=col, value=_money_opt(r.get(key)))
        if b.value != "":
            b.number_format = MONEY_FMT
        if r["is_group"]:
            b.font = _X_GROUP
    return row + 1


def _x_total_row(ws, row: int, label: str, debit, credit, saldo) -> int:
    c = ws.cell(row=row, column=1, value=label)
    c.font = _X_TOTAL
    c.border = _X_THIN_TOP
    for col, v in ((2, debit), (3, credit), (4, saldo)):
        b = ws.cell(row=row, column=col, value=_money_opt(v))
        if b.value != "":
            b.number_format = MONEY_FMT
        b.font = _X_TOTAL
        b.border = _X_THIN_TOP
    return row + 1


def _x_tail(ws, row: int, blank: bool) -> int:
    return row + (2 if blank else 1)


def _x_finish(ws) -> None:
    ws.column_dimensions["A"].width = 54
    for col in ("B", "C", "D"):
        ws.column_dimensions[col].width = 18
    ws.sheet_view.showGridLines = False


def balance_sheet_xlsx(data: dict) -> bytes:
    title, sub = _meta(data, "balance_sheet")
    wb = Workbook()
    ws = wb.active
    ws.title = "Neraca"
    _x_header(ws, _company(data), title, sub)
    row = 5
    for sec in data["sections"]:
        ws.cell(row=row, column=1, value=sec["label"]).font = _X_LABEL
        row += 1
        row = _x_table_header(ws, row)
        for r in sec["rows"]:
            row = _x_row(ws, row, r)
        row = _x_total_row(ws, row, f"Total {sec['label'].title()}",
                           sec.get("total_debit"), sec.get("total_credit"), sec["total"])
        row = _x_tail(ws, row, blank=True)
    t = data["totals"]
    kl_dr = round(sum(s.get("total_debit") or 0.0 for s in data["sections"] if s["label"] != "ASET"), 2)
    kl_cr = round(sum(s.get("total_credit") or 0.0 for s in data["sections"] if s["label"] != "ASET"), 2)
    row = _x_total_row(ws, row, "Total Aset",
                       next(s.get("total_debit") for s in data["sections"] if s["label"] == "ASET"),
                       next(s.get("total_credit") for s in data["sections"] if s["label"] == "ASET"),
                       t["total_aset"])
    _x_total_row(ws, row, "Total Kewajiban dan Modal", kl_dr, kl_cr, t["total_kewajiban_modal"])
    _x_finish(ws)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def profit_loss_xlsx(data: dict) -> bytes:
    title, sub = _meta(data, "profit_loss")
    wb = Workbook()
    ws = wb.active
    ws.title = "Laba Rugi"
    _x_header(ws, _company(data), title, sub)
    row = 5
    for sec in data["sections"]:
        label = "HARGA POKOK PENJUALAN" if sec["label"].startswith("HARGA") else sec["label"]
        ws.cell(row=row, column=1, value=label).font = _X_LABEL
        row += 1
        row = _x_table_header(ws, row)
        for r in sec["rows"]:
            row = _x_row(ws, row, r)
        row = _x_total_row(ws, row, f"Total {sec['label'].title()}",
                           sec.get("total_debit"), sec.get("total_credit"), sec["total"])
        row = _x_tail(ws, row, blank=True)
    s = data["summary"]
    row = _x_total_row(ws, row, "Laba Kotor", None, None, s["gross_profit"])
    _x_total_row(ws, row, "Laba Bersih", None, None, s["net_profit"])
    _x_finish(ws)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _analytic_xlsx(data: dict) -> bytes:
    """Laporan Analitic Pembelian: Analitik | Commitment | Aktual | Selisih."""
    title, sub = _meta(data, "analytic")
    wb = Workbook()
    ws = wb.active
    ws.title = "Analitik"
    _x_header(ws, _company(data), title, sub)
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


def _pdf_col_widths(name_w: float) -> list[float]:
    return [name_w, 28 * mm, 28 * mm, 28 * mm]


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


def _pdf_section(rows: list[dict], total_label: str, debit, credit, total,
                 name_w: float) -> Table:
    """One section: Perkiraan|Debit|Kredit|Saldo header, indented account
    rows, bold total line w/ LINEBEFORE."""
    head = [Paragraph("Perkiraan", _P_TH), Paragraph("Debit", _P_TH_R),
            Paragraph("Kredit", _P_TH_R), Paragraph("Saldo", _P_TH_R)]
    data = [head]
    group_rows, total_rows, bold_rows = [], [], []
    for i, r in enumerate(rows, start=1):
        cell = [Paragraph(_acct_label(r), _cell_style(int(r["level"]), bool(r["is_group"]))),
                _fmt_money(r.get("debit")), _fmt_money(r.get("credit")),
                _fmt_money(r["balance"])]
        data.append(cell)
        if r["is_group"]:
            group_rows.append(i)
    total_rows.append(len(rows) + 1)
    bold_rows.append(len(rows) + 1)
    tcell = [Paragraph(_esc(total_label), _P_CELL_B), _fmt_money(debit),
             _fmt_money(credit), _fmt_money(total)]
    data.append(tcell)
    t = Table(data, colWidths=_pdf_col_widths(name_w), repeatRows=1)
    t.setStyle(_pdf_table_style(len(data), group_rows, total_rows, bold_rows))
    return t


def _pdf_totals_box(lines: list[tuple[str, object]], name_w: float) -> Table:
    """Totals box at the bottom of the report (label + bold money, framed)."""
    data = [[Paragraph(_esc(label), _P_CELL_B), "", "", _fmt_money(v)]
            for label, v in lines]
    t = Table(data, colWidths=_pdf_col_widths(name_w))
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


def _pdf_story(kind: str, data: dict, name_w: float) -> list:
    title, sub = _meta(data, kind)
    period, scope = sub.split("\n", 1)
    story: list = [
        Paragraph("BeMediOn", _P_BRAND),
        Paragraph(_esc(_company(data)), _P_TITLE),
        Spacer(1, 4),
        Paragraph(_esc(title), _P_REPORT),
        Paragraph(_esc(period), _P_SUB),
        Paragraph(_esc(scope), _P_META),
    ]
    rule = Table([[""]], colWidths=[name_w + 84 * mm], rowHeights=[1.2])
    rule.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), _C_RULE)]))
    story += [rule, Spacer(1, 2)]
    if kind == "balance_sheet":
        for sec in data["sections"]:
            story.append(Paragraph(sec["label"].title(), _P_SECTION))
            story.append(_pdf_section(sec["rows"], f"Total {sec['label'].title()}",
                                      sec.get("total_debit"), sec.get("total_credit"),
                                      sec["total"], name_w))
            story.append(Spacer(1, 6))
        t = data["totals"]
        story.append(Spacer(1, 8))
        story.append(_pdf_totals_box(
            [("Total Aset", t["total_aset"]),
             ("Total Kewajiban dan Modal", t["total_kewajiban_modal"])], name_w))
    else:
        for sec in data["sections"]:
            story.append(Paragraph(sec["label"].title(), _P_SECTION))
            story.append(_pdf_section(sec["rows"], f"Total {sec['label'].title()}",
                                      sec.get("total_debit"), sec.get("total_credit"),
                                      sec["total"], name_w))
            story.append(Spacer(1, 6))
        s = data["summary"]
        story.append(Spacer(1, 8))
        story.append(_pdf_totals_box(
            [("Laba Kotor", s["gross_profit"]), ("Laba Bersih", s["net_profit"])], name_w))
    return story


def _pdf_bytes(title: str, story: list, company: str) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4, title=title, author=company,
        leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=20 * mm,
    )

    def footer(canvas, _doc):
        canvas.saveState()
        canvas.setStrokeColor(_C_FAINT)
        canvas.setLineWidth(0.5)
        canvas.line(18 * mm, 14 * mm, A4[0] - 18 * mm, 14 * mm)
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(_C_MUTED)
        canvas.drawString(18 * mm, 9.5 * mm, f"{company} — {title}")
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
        Paragraph(_esc(_company(data)), _P_TITLE),
        Spacer(1, 4),
        Paragraph(_esc(title), _P_REPORT),
        Paragraph(_esc(period), _P_SUB),
        Paragraph(_esc(scope), _P_META),
        rule, Spacer(1, 2), tbl,
    ]
    return _pdf_bytes("Laporan Analitik Pembelian", story, _company(data))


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
    title = "Neraca" if report == "balance_sheet" else "Laporan Laba Rugi"
    name_w = A4[0] - 36 * mm - 84 * mm  # 3 money columns of 28 mm
    return _pdf_bytes(title, _pdf_story(report, data, name_w), _company(data))


# ---------- General Ledger per akun (sesi 33, referensi AIS Web 4.1.x) --------
# Kolom transaksi (Tanggal | No | Deskripsi | Debit | Kredit | Saldo Berjalan),
# beda dengan layout Neraca (Perkiraan | Debit | Kredit | Saldo) — jadi writer
# sendiri, tapi style/header/footer dipakai bersama.

_GL_COLS = ("Tanggal", "No. Transaksi", "Deskripsi", "Debit", "Kredit", "Saldo Berjalan")


def _gl_sub(data: dict) -> str:
    m = data["meta"]
    return f"Periode {m['from']} s/d {m['to']} · saldo sisi {'kredit' if m['normal'] == 'C' else 'debit'}"


def general_ledger_xlsx(data: dict) -> bytes:
    m = data["meta"]
    wb = Workbook()
    ws = wb.active
    ws.title = "General Ledger"
    _x_header(ws, _company(data),
              f"General Ledger — {m['account_no']} {m['account_name']}", _gl_sub(data))
    row = 5
    for i, h in enumerate(_GL_COLS, start=1):
        c = ws.cell(row=row, column=i, value=h)
        c.font = _X_HEAD
        if i >= 4:
            c.alignment = Alignment(horizontal="right")
    row += 1

    def put(vals, bold=False):
        nonlocal row
        for i, v in enumerate(vals, start=1):
            c = ws.cell(row=row, column=i, value=v)
            if bold:
                c.font = _X_TOTAL
            if i >= 4 and isinstance(v, (int, float)):
                c.number_format = MONEY_FMT
                c.alignment = Alignment(horizontal="right")
        row += 1

    put((m["from"], "-", "Saldo Awal", 0, 0, _money_num(data["saldo_awal"])), bold=True)
    for r in data["rows"]:
        put((r["tanggal"] or "", r["ref"] or r["paket"], r["keterangan"],
             _money_num(r["debit"]), _money_num(r["kredit"]), _money_num(r["saldo"])))
    t = data["totals"]
    for i, v in enumerate(("Total selama periode", "", "",
                           _money_num(t["debit"]), _money_num(t["kredit"]),
                           _money_num(t["saldo_akhir"])), start=1):
        c = ws.cell(row=row, column=i, value=v)
        c.font = _X_TOTAL
        c.border = _X_THIN_TOP
        if i >= 4:
            c.number_format = MONEY_FMT
            c.alignment = Alignment(horizontal="right")
    ws.column_dimensions["A"].width = 12
    ws.column_dimensions["B"].width = 22
    ws.column_dimensions["C"].width = 54
    for col in ("D", "E", "F"):
        ws.column_dimensions[col].width = 18
    ws.sheet_view.showGridLines = False
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def general_ledger_pdf(data: dict) -> bytes:
    m = data["meta"]
    widths = [22 * mm, 30 * mm, 50 * mm, 24 * mm, 24 * mm, 24 * mm]
    head = [Paragraph(h, _P_TH if i < 3 else _P_TH_R) for i, h in enumerate(_GL_COLS)]
    body = [head]
    opening = [Paragraph(m["from"], _P_CELL_B), Paragraph("-", _P_CELL_B),
               Paragraph("Saldo Awal", _P_CELL_B),
               _fmt_money(0), _fmt_money(0), _fmt_money(data["saldo_awal"])]
    body.append(opening)
    for r in data["rows"]:
        body.append([
            Paragraph(r["tanggal"] or "", _P_CELL),
            Paragraph(_esc(r["ref"] or r["paket"]), _P_CELL),
            Paragraph(_esc(r["keterangan"]), _P_CELL),
            _fmt_money(r["debit"]), _fmt_money(r["kredit"]), _fmt_money(r["saldo"]),
        ])
    t = data["totals"]
    body.append([Paragraph("Total selama periode", _P_CELL_B), "", "",
                 _fmt_money(t["debit"]), _fmt_money(t["kredit"]), _fmt_money(t["saldo_akhir"])])
    n = len(body)
    table = Table(body, colWidths=widths, repeatRows=1)
    table.setStyle(_pdf_table_style(n, group_rows=[1], total_rows=[n - 1],
                                    bold_money_rows=[1, n - 1]))
    story = [
        Paragraph(f"{m['account_no']} — {_esc(m['account_name'])}", _P_REPORT),
        Paragraph(_esc(_gl_sub(data)), _P_SUB),
    ]
    if m.get("deskripsi"):
        story.append(Paragraph(_esc(m["deskripsi"]), _P_SUB))
    story += [Spacer(1, 6 * mm), table]
    return _pdf_bytes("General Ledger", story, _company(data))
