import json
import sys
import tempfile
from pathlib import Path

import fitz

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from pdf_highlights import create_highlighted_pdf


with tempfile.TemporaryDirectory() as tmp:
    base = Path(tmp)
    source = base / "source.pdf"
    output = base / "annotated.pdf"
    sentence = "La professionnalité enseignante se transforme au contact des instruments numériques."
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 100), sentence)
    doc.save(source)
    doc.close()

    passages = [{"id": "P1", "page": 1, "quote": sentence}]
    result = create_highlighted_pdf(source, passages, output)
    assert result["status"] == "COMPLETE", result
    assert result["highlighted_passage_ids"] == ["P1"], result
    assert output.exists()
    annotated = fitz.open(output)
    assert sum(1 for _ in (annotated[0].annots() or [])) >= 1
    annotated.close()

print(json.dumps({"success": True, "test": "pdf_highlights"}))



