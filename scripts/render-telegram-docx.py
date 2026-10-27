import json
import re
import sys
from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor


NAVY = RGBColor(11, 37, 69)
BLACK = RGBColor(0, 0, 0)
BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
MUTED = RGBColor(92, 104, 116)
LIGHT_BLUE = "E8EEF5"
BODY_FONT = "Calibri"


def set_run_font(run, size=11, color=None, bold=None, italic=None):
    run.font.name = BODY_FONT
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), BODY_FONT)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), BODY_FONT)
    run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = color
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shading = tc_pr.find(qn("w:shd"))
    if shading is None:
        shading = OxmlElement("w:shd")
        tc_pr.append(shading)
    shading.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for edge, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        tag = qn(f"w:{edge}")
        node = tc_mar.find(tag)
        if node is None:
            node = OxmlElement(f"w:{edge}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths_dxa):
    table.autofit = False
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    tbl_pr = table._tbl.tblPr
    tbl_w = tbl_pr.first_child_found_in("w:tblW")
    tbl_w.set(qn("w:w"), str(sum(widths_dxa)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = OxmlElement("w:tblInd")
    tbl_ind.set(qn("w:w"), "120")
    tbl_ind.set(qn("w:type"), "dxa")
    tbl_pr.append(tbl_ind)
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for index, cell in enumerate(row.cells):
            tc_w = cell._tc.get_or_add_tcPr().first_child_found_in("w:tcW")
            tc_w.set(qn("w:w"), str(widths_dxa[index]))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)


def add_inline_runs(paragraph, text, size=11, color=None):
    cursor = 0
    for match in re.finditer(r"(\*\*.+?\*\*|\*.+?\*)", text):
        if match.start() > cursor:
            set_run_font(paragraph.add_run(text[cursor:match.start()]), size=size, color=color)
        token = match.group(0)
        bold = token.startswith("**")
        value = token[2:-2] if bold else token[1:-1]
        set_run_font(paragraph.add_run(value), size=size, color=color, bold=bold, italic=not bold)
        cursor = match.end()
    if cursor < len(text):
        set_run_font(paragraph.add_run(text[cursor:]), size=size, color=color)


def configure_styles(doc):
    normal = doc.styles["Normal"]
    normal.font.name = BODY_FONT
    normal._element.rPr.rFonts.set(qn("w:ascii"), BODY_FONT)
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), BODY_FONT)
    normal.font.size = Pt(11)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    for name, size, color, before, after in (
        ("Heading 1", 16, BLACK, 18, 10),
        ("Heading 2", 13, BLACK, 14, 7),
        ("Heading 3", 12, BLACK, 10, 5),
    ):
        style = doc.styles[name]
        style.font.name = BODY_FONT
        style._element.rPr.rFonts.set(qn("w:ascii"), BODY_FONT)
        style._element.rPr.rFonts.set(qn("w:hAnsi"), BODY_FONT)
        style.font.size = Pt(size)
        style.font.color.rgb = color
        style.font.bold = True
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    title = doc.styles["Title"]
    title.font.name = BODY_FONT
    title._element.rPr.rFonts.set(qn("w:ascii"), BODY_FONT)
    title._element.rPr.rFonts.set(qn("w:hAnsi"), BODY_FONT)
    title.font.size = Pt(24)
    title.font.color.rgb = BLACK
    title.font.bold = True
    title.paragraph_format.space_before = Pt(0)
    title.paragraph_format.space_after = Pt(6)

    for name in ("List Bullet", "List Number"):
        style = doc.styles[name]
        style.font.name = BODY_FONT
        style.font.size = Pt(11)
        style.paragraph_format.left_indent = Inches(0.375)
        style.paragraph_format.first_line_indent = Inches(-0.188)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.line_spacing = 1.25


def add_header_footer(section, project, generated_at):
    header = section.header
    header.is_linked_to_previous = False
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p.paragraph_format.space_after = Pt(0)
    set_run_font(p.add_run(f"AIOS · {project.upper()}"), size=8.5, color=BLACK, bold=True)

    footer = section.footer
    footer.is_linked_to_previous = False
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(0)
    label = f"Généré le {generated_at[:10]} · Statut UNVERIFIED — relecture et validation requises"
    set_run_font(p.add_run(label), size=8, color=MUTED)


def add_title_block(doc, title, project, generated_at):
    kicker = doc.add_paragraph()
    kicker.paragraph_format.space_before = Pt(10)
    kicker.paragraph_format.space_after = Pt(3)
    set_run_font(kicker.add_run(f"AIOS · {project.upper()}"), size=9, color=BLUE, bold=True)

    title_p = doc.add_paragraph(style="Title")
    p_pr = title_p._p.get_or_add_pPr()
    borders = p_pr.find(qn("w:pBdr"))
    if borders is None:
        borders = OxmlElement("w:pBdr")
        p_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "between", "bar"):
        node = borders.find(qn(f"w:{edge}"))
        if node is None:
            node = OxmlElement(f"w:{edge}")
            borders.append(node)
        node.set(qn("w:val"), "nil")
    title_p.paragraph_format.space_before = Pt(0)
    title_p.paragraph_format.space_after = Pt(6)
    set_run_font(title_p.add_run(title), size=24, color=BLACK, bold=True)

    meta = doc.add_paragraph()
    meta.paragraph_format.space_before = Pt(0)
    meta.paragraph_format.space_after = Pt(14)
    set_run_font(meta.add_run(f"Document de travail · {generated_at[:10]} · UNVERIFIED"), size=9.5, color=MUTED)


def parse_table(lines, start):
    if start + 1 >= len(lines) or "|" not in lines[start]:
        return None
    separator = [part.strip() for part in lines[start + 1].strip().strip("|").split("|")]
    if not separator or not all(re.fullmatch(r":?-{3,}:?", part) for part in separator):
        return None
    rows = []
    index = start
    while index < len(lines) and "|" in lines[index] and lines[index].strip():
        if index != start + 1:
            rows.append([part.strip() for part in lines[index].strip().strip("|").split("|")])
        index += 1
    return rows, index


def add_markdown_table(doc, rows):
    if not rows or not rows[0]:
        return
    columns = len(rows[0])
    normalized = [(row + [""] * columns)[:columns] for row in rows]
    table = doc.add_table(rows=len(normalized), cols=columns)
    table.style = "Table Grid"
    widths = [9360 // columns] * columns
    widths[-1] += 9360 - sum(widths)
    set_table_geometry(table, widths)
    for r_idx, row in enumerate(normalized):
        for c_idx, value in enumerate(row):
            cell = table.cell(r_idx, c_idx)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if r_idx == 0:
                set_cell_shading(cell, LIGHT_BLUE)
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            add_inline_runs(p, value, size=9.5)
            for run in p.runs:
                run.bold = r_idx == 0
    after = doc.add_paragraph()
    after.paragraph_format.space_after = Pt(2)


def build_doc(payload):
    output_path = Path(payload["output_path"])
    project = str(payload.get("project") or "general")
    generated_at = str(payload.get("generated_at") or datetime.now().isoformat())
    content = str(payload.get("content") or "").strip()
    if not content:
        raise ValueError("contenu vide")

    lines = content.splitlines()
    title = "Document AIOS"
    for line in lines:
        if line.startswith("# "):
            title = line[2:].strip() or title
            break

    doc = Document()
    section = doc.sections[0]
    # Named override from compact_reference_guide: French A4 page geometry.
    section.page_width = Cm(21)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.0)
    section.right_margin = Cm(2.0)
    section.bottom_margin = Cm(2.0)
    section.left_margin = Cm(2.0)
    section.header_distance = Cm(1.25)
    section.footer_distance = Cm(1.25)
    configure_styles(doc)
    add_header_footer(section, project, generated_at)
    add_title_block(doc, title, project, generated_at)

    index = 0
    paragraph_lines = []

    def flush_paragraph():
        nonlocal paragraph_lines
        text = " ".join(item.strip() for item in paragraph_lines if item.strip()).strip()
        if text:
            p = doc.add_paragraph()
            add_inline_runs(p, text)
        paragraph_lines = []

    title_consumed = False
    while index < len(lines):
        line = lines[index].rstrip()
        if not title_consumed and line.startswith("# "):
            title_consumed = True
            index += 1
            continue
        table_data = parse_table(lines, index)
        if table_data:
            flush_paragraph()
            rows, index = table_data
            add_markdown_table(doc, rows)
            continue
        heading = re.match(r"^(#{2,4})\s+(.+)$", line)
        if heading:
            flush_paragraph()
            level = min(len(heading.group(1)) - 1, 3)
            p = doc.add_paragraph(style=f"Heading {level}")
            add_inline_runs(p, heading.group(2).strip(), size={1: 16, 2: 13, 3: 12}[level], color=BLACK)
        elif re.match(r"^[-*]\s+", line):
            flush_paragraph()
            p = doc.add_paragraph(style="List Bullet")
            add_inline_runs(p, re.sub(r"^[-*]\s+", "", line))
        elif re.match(r"^\d+[.)]\s+", line):
            flush_paragraph()
            p = doc.add_paragraph(style="List Number")
            add_inline_runs(p, re.sub(r"^\d+[.)]\s+", "", line))
        elif not line.strip():
            flush_paragraph()
        else:
            paragraph_lines.append(line)
        index += 1
    flush_paragraph()

    doc.core_properties.title = title
    doc.core_properties.subject = f"Document AIOS — {project}"
    doc.core_properties.author = "AIOS"
    doc.core_properties.comments = "Document généré localement. Statut UNVERIFIED jusqu'à relecture et validation."
    output_path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(output_path)

    check = Document(output_path)
    if not check.paragraphs or not any(p.text.strip() for p in check.paragraphs):
        raise ValueError("vérification structurelle échouée")
    print(json.dumps({"ok": True, "path": str(output_path), "paragraphs": len(check.paragraphs), "tables": len(check.tables)}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        # Node envoie toujours le JSON en UTF-8. Sous Windows, sys.stdin peut
        # sinon utiliser la page de codes système et transformer é en Ã©.
        raw_payload = sys.stdin.buffer.read().decode("utf-8-sig")
        build_doc(json.loads(raw_payload))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
