"""Crée une copie PDF annotée sans jamais modifier la source originale."""
from __future__ import annotations
import re
from pathlib import Path

try:
    import fitz
except Exception:
    fitz = None


def _needles(quote):
    clean = re.sub(r"\s+", " ", str(quote or "")).strip()
    if not clean:
        return []
    values = [clean]
    values.extend(part.strip() for part in re.split(r"(?<=[.!?])\s+", clean) if len(part.strip()) >= 45)
    words = clean.split()
    if len(words) > 16:
        values.extend(" ".join(words[index:index + 14]) for index in range(0, len(words), 12) if len(words[index:index + 14]) >= 7)
    return list(dict.fromkeys(values))


def create_highlighted_pdf(source_path, passages, output_path, source_sha256=""):
    source, output = Path(source_path), Path(output_path)
    result = {"status": "UNAVAILABLE", "path": "", "source_sha256": source_sha256, "highlighted_passage_ids": [], "missing_passage_ids": [], "annotation_count": 0, "original_unchanged": True}
    if fitz is None or source.suffix.lower() != ".pdf":
        result["reason"] = "PyMuPDF indisponible ou source non PDF"
        return result
    doc = fitz.open(source)
    try:
        for passage in passages or []:
            pid, page_number = str(passage.get("id") or ""), passage.get("page")
            if not pid or not page_number or not 1 <= int(page_number) <= len(doc):
                result["missing_passage_ids"].append(pid)
                continue
            page = doc[int(page_number) - 1]
            rectangles = []
            for needle in _needles(passage.get("quote")):
                try:
                    rectangles.extend(page.search_for(needle, quads=True))
                except Exception:
                    continue
                if rectangles and needle == _needles(passage.get("quote"))[0]:
                    break
            unique = []
            seen = set()
            for rect in rectangles:
                key = tuple(round(v, 1) for point in rect for v in (point.x, point.y))
                if key not in seen:
                    seen.add(key); unique.append(rect)
            if unique:
                annotation = page.add_highlight_annot(unique)
                annotation.set_info(content="AIOS — " + pid + " — passage vérifié par le robot, à contrôler humainement")
                annotation.update()
                result["highlighted_passage_ids"].append(pid)
                result["annotation_count"] += len(unique)
            else:
                result["missing_passage_ids"].append(pid)
        output.parent.mkdir(parents=True, exist_ok=True)
        temporary = output.with_name(output.stem + ".tmp.pdf")
        doc.save(temporary, garbage=4, deflate=True)
        temporary.replace(output)
        result["path"] = str(output)
        result["status"] = "COMPLETE" if not result["missing_passage_ids"] else "PARTIAL"
        return result
    finally:
        doc.close()
