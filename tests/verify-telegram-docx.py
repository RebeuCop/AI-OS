import sys
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn


target = Path(sys.argv[1])
doc = Document(target)
assert target.stat().st_size > 1000
assert doc.core_properties.author == "AIOS"
assert doc.core_properties.title
assert any(p.text.strip() for p in doc.paragraphs)

section = doc.sections[0]
assert 11850 <= section.page_width.twips <= 11960, "la page doit être au format A4"
assert 1120 <= section.left_margin.twips <= 1150
assert 1120 <= section.right_margin.twips <= 1150
assert "AIOS" in " ".join(p.text for p in section.header.paragraphs)
assert "UNVERIFIED" in " ".join(p.text for p in section.footer.paragraphs)

for table in doc.tables:
    tbl_w = table._tbl.tblPr.first_child_found_in("w:tblW")
    assert tbl_w is not None and tbl_w.get(qn("w:type")) == "dxa"
    grid_widths = [int(node.get(qn("w:w"))) for node in table._tbl.tblGrid]
    assert sum(grid_widths) == int(tbl_w.get(qn("w:w")))
    for row in table.rows:
        cell_widths = [int(cell._tc.get_or_add_tcPr().first_child_found_in("w:tcW").get(qn("w:w"))) for cell in row.cells]
        assert cell_widths == grid_widths

print(f"verify-telegram-docx: OK ({len(doc.paragraphs)} paragraphes, {len(doc.tables)} tableau(x))")
