import copy
import os
from bilingual_reports import apply_bilingual_content, markdown_bilingual

os.environ["AIOS_REPORT_TRANSLATION_DRY_RUN"] = "1"
report = {
    "schema_version": "1.0",
    "report_id": "test",
    "status": "PARTIAL",
    "source": {"name": "source.pdf", "sha256": "abc", "document_role": "source"},
    "source_identity": {"status": "VERIFIED", "doi": "10.1/test"},
    "summary": {"status": "INFERENCE", "text": "Résumé source."},
    "thesis_relevance": {"status": "INFERENCE", "usefulness_percent": 42, "reasons": ["Raison"], "methodology": ["Méthode"], "concepts": ["Concept"], "thesis_uses": ["Usage"]},
    "evidence_passages": [{"id": "passage-1", "page": 7, "quote": "Citation exacte qui ne doit jamais être modifiée.", "category": "Contexte", "relevance": "Pertinence", "passage_status": "VERIFIED"}],
    "missing_information": ["Validation humaine requise."],
}
original = copy.deepcopy(report)
result = apply_bilingual_content(report)
assert result["schema_version"] == "2.0"
assert result["languages"] == ["fr", "en"]
assert set(result["bilingual_content"]) == {"fr", "en"}
assert result["evidence_passages"][0]["quote"] == original["evidence_passages"][0]["quote"]
assert result["evidence_passages"][0]["translation_status"] == "COMPLETE"
assert result["evidence_passages"][0]["localized"]["fr"]["quote_translation"] == original["evidence_passages"][0]["quote"]
assert result["passage_translation"]["status"] == "COMPLETE"
assert result["evidence_passages"][0]["translation_citable"] is False
assert "# Version française" in markdown_bilingual(result)
assert "# English version" in markdown_bilingual(result)
print("bilingual-reports-contract: OK")
