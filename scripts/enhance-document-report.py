"""Rattrape les traductions de passages et le PDF annoté d'un rapport existant."""
from __future__ import annotations
import json
import sys
from pathlib import Path
from bilingual_reports import apply_bilingual_content, markdown_bilingual
from pdf_highlights import create_highlighted_pdf

report_path = Path(sys.argv[1]).resolve()
report = json.loads(report_path.read_text(encoding="utf-8-sig"))
report = apply_bilingual_content(report)
source = Path((report.get("source") or {}).get("path") or "")
if source.exists() and source.suffix.lower() == ".pdf":
    output = report_path.with_name(report_path.stem + ".passages-surlignes.pdf")
    report["annotated_pdf"] = create_highlighted_pdf(source, report.get("evidence_passages") or [], output, (report.get("source") or {}).get("sha256") or "")
report["enhancement_status"] = "COMPLETE" if (report.get("passage_translation") or {}).get("status") == "COMPLETE" else "PARTIAL"
report["enhanced_at"] = __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds")
temporary = report_path.with_suffix(report_path.suffix + ".tmp")
temporary.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
temporary.replace(report_path)
report_path.with_suffix(".md").write_text(markdown_bilingual(report), encoding="utf-8")
print(json.dumps({"success": True, "report": str(report_path), "translation": report.get("passage_translation"), "annotated_pdf": report.get("annotated_pdf")}, ensure_ascii=False))
