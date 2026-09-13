"""Extrait localement des passages traçables pour Podcast Lab.

Réutilise l'extracteur du rapport documentaire AIOS. Le document reste local et
seul ce JSON est renvoyé au processus Podcast Lab.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path


HERE = Path(__file__).resolve().parent
WORKER = HERE / "document-report-worker.py"
MAX_PASSAGES = 240
MAX_CHARS = 1600
OVERLAP = 160


def load_worker():
    sys.path.insert(0, str(HERE))
    spec = importlib.util.spec_from_file_location("aios_document_report_worker", WORKER)
    if spec is None or spec.loader is None:
        raise RuntimeError("extracteur documentaire AIOS introuvable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "").replace("\x00", " ")).strip()


def fragments(text: str):
    text = clean(text)
    start = 0
    fragment = 1
    while start < len(text):
        end = min(len(text), start + MAX_CHARS)
        if end < len(text):
            boundaries = [text.rfind(mark, start, end) for mark in (". ", "? ", "! ", "; ", " ")]
            boundary = max(boundaries)
            if boundary > start + MAX_CHARS // 2:
                end = boundary + 1
        passage = text[start:end].strip()
        if passage:
            yield fragment, passage
        if end >= len(text):
            break
        start = max(start + 1, end - OVERLAP)
        fragment += 1


def main(raw_path: str) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    source = Path(raw_path).resolve(strict=True)
    if not source.is_file():
        raise ValueError("source documentaire invalide")
    worker = load_worker()
    pages, embedded = worker.extract(source)
    passages = []
    for page in pages:
        for fragment, passage in fragments(page.get("text", "")):
            locator = {"type": "page" if page.get("page") is not None else "fragment"}
            if page.get("page") is not None:
                locator["page"] = page["page"]
            locator["fragment"] = fragment
            passages.append({
                "locator": locator,
                "passage": passage,
                "passage_sha256": hashlib.sha256(passage.encode("utf-8")).hexdigest(),
            })
            if len(passages) >= MAX_PASSAGES:
                break
        if len(passages) >= MAX_PASSAGES:
            break
    result = {
        "document": source.name,
        "document_sha256": worker.file_hash(source),
        "embedded_metadata": embedded,
        "passages": passages,
        "truncated": len(passages) >= MAX_PASSAGES,
    }
    print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: extract-podcast-source.py <document>")
    raise SystemExit(main(sys.argv[1]))
