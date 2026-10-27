"""Extracteur documentaire structure AIOS.

Le moteur privilegie Docling dans un environnement Python 3.12 isole afin de
conserver l'ordre de lecture, les types de blocs, les pages et les coordonnees.
Si Docling ou ses modeles sont indisponibles, l'extraction historique reste un
repli explicite : aucune traduction ni aucun rapport n'est bloque.

Sortie stdout : JSON UTF-8. Les diagnostics vont uniquement sur stderr.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path


DEFAULT_DOCLING_PYTHON = Path(
    os.getenv("AIOS_DOCLING_PYTHON", r"Z:\AIOS\outils\docling\.venv\Scripts\python.exe")
)
SUPPORTED = {".pdf", ".docx", ".txt", ".md"}


def normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def label_value(item) -> str:
    value = getattr(item, "label", "text")
    value = getattr(value, "value", value)
    return str(value or "text").lower()


def bbox_value(provenance) -> dict | None:
    bbox = getattr(provenance, "bbox", None)
    if bbox is None:
        return None
    output = {}
    for key in ("l", "t", "r", "b"):
        value = getattr(bbox, key, None)
        if value is not None:
            output[key] = round(float(value), 3)
    origin = getattr(getattr(bbox, "coord_origin", None), "value", None)
    if origin:
        output["origin"] = str(origin)
    return output or None


def item_text(item, document) -> str:
    text = normalize(getattr(item, "text", ""))
    if text:
        return text
    if label_value(item) == "table":
        try:
            return normalize(item.export_to_markdown(doc=document))
        except Exception:
            try:
                return normalize(item.export_to_dataframe(doc=document).to_markdown(index=False))
            except Exception:
                return ""
    return ""


def acquire_docling_lock(timeout: int = 120):
    """Verrou inter-processus Windows, libere automatiquement a la mort."""
    import msvcrt

    root = Path(os.getenv("LOCALAPPDATA", str(Path.home()))) / "AIOS" / "locks"
    root.mkdir(parents=True, exist_ok=True)
    stream = (root / "docling.lock").open("a+b")
    stream.seek(0, os.SEEK_END)
    if stream.tell() == 0:
        stream.write(b"0")
        stream.flush()
    deadline = time.monotonic() + max(5, timeout)
    while True:
        try:
            stream.seek(0)
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            return stream
        except OSError:
            if time.monotonic() >= deadline:
                stream.close()
                raise TimeoutError("un autre traitement Docling est deja actif")
            time.sleep(0.5)


def release_docling_lock(stream) -> None:
    import msvcrt

    try:
        stream.seek(0)
        msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
    finally:
        stream.close()


def _extract_docling_unlocked(path: Path) -> dict:
    # Protection thermique : Docling fonctionne ici en CPU et avec peu de fils.
    os.environ.setdefault("CUDA_VISIBLE_DEVICES", "-1")
    os.environ.setdefault("OMP_NUM_THREADS", os.getenv("AIOS_DOCLING_THREADS", "4"))
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

    import docling
    from docling.document_converter import DocumentConverter

    ocr_enabled = os.getenv("AIOS_DOCLING_OCR", "1") == "1"
    ocr_applied = path.suffix.lower() == ".pdf" and ocr_enabled
    if path.suffix.lower() == ".pdf":
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import AcceleratorDevice, AcceleratorOptions, EasyOcrOptions, PdfPipelineOptions
        from docling.document_converter import PdfFormatOption

        options = PdfPipelineOptions()
        options.do_ocr = ocr_enabled
        if ocr_enabled:
            options.ocr_options = EasyOcrOptions(lang=["fr", "en"], use_gpu=False, download_enabled=True, force_full_page_ocr=os.getenv("AIOS_OCR_FORCE_FULL_PAGE", "0") == "1")
        options.do_table_structure = True
        options.accelerator_options = AcceleratorOptions(num_threads=max(1, int(os.getenv("AIOS_DOCLING_THREADS", "4"))), device=AcceleratorDevice.CPU)
        converter = DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)})
    else:
        converter = DocumentConverter()
    result = converter.convert(str(path))
    document = result.document
    blocks = []
    page_parts: dict[int | None, list[str]] = defaultdict(list)
    labels = Counter()
    current_sections: list[str] = []

    for index, pair in enumerate(document.iterate_items()):
        item, level = pair
        text = item_text(item, document)
        if not text:
            continue
        kind = label_value(item)
        labels[kind] += 1
        if kind in {"title", "section_header"}:
            depth = max(1, int(level or 1))
            current_sections = current_sections[: max(0, depth - 1)]
            current_sections.append(text[:500])
        provenance = list(getattr(item, "prov", []) or [])
        first = provenance[0] if provenance else None
        page = getattr(first, "page_no", None) if first else None
        try:
            page = int(page) if page is not None else None
        except (TypeError, ValueError):
            page = None
        block = {
            "id": f"block-{index + 1:06d}",
            "page": page,
            "type": kind,
            "text": text,
            "section_path": list(current_sections),
            "bbox": bbox_value(first) if first else None,
        }
        blocks.append(block)
        page_parts[page].append(text)

    known_pages = []
    for key in getattr(document, "pages", {}) or {}:
        try:
            known_pages.append(int(key))
        except (TypeError, ValueError):
            pass
    numbered = sorted(set(known_pages) | {p for p in page_parts if isinstance(p, int)})
    pages = [{"page": page, "text": "\n\n".join(page_parts.get(page, []))} for page in numbered if page_parts.get(page)]
    if page_parts.get(None):
        pages.append({"page": None, "text": "\n\n".join(page_parts[None])})
    page_count = max(numbered, default=0) or (1 if pages else 0)
    pages_without_text = [page for page in range(1, page_count + 1) if not page_parts.get(page)]
    if not blocks:
        raise RuntimeError("Docling n'a produit aucun bloc textuel")
    return {
        "success": True,
        "source": str(path),
        "engine": "docling",
        "engine_version": getattr(docling, "__version__", "unknown"),
        "pages": pages,
        "blocks": blocks,
        "page_count": page_count,
        "pages_without_text": pages_without_text,
        "structure_stats": {
            "block_count": len(blocks),
            "labels": dict(sorted(labels.items())),
            "pages_with_text": len([p for p in pages if p["text"]]),
            "coverage_percent": round(100 * (page_count - len(pages_without_text)) / page_count, 1) if page_count else 100.0,
            "ocr_enabled": ocr_applied,
            "ocr_policy": "mandatory_gate",
            "ocr_backend": "easyocr" if ocr_applied else "native_structured",
            "native_text_preserved_when_reliable": True,
        },
        "warnings": [],
    }


def extract_docling(path: Path) -> dict:
    lock = acquire_docling_lock(int(os.getenv("AIOS_DOCLING_LOCK_TIMEOUT_SECONDS", "120")))
    try:
        return _extract_docling_unlocked(path)
    finally:
        release_docling_lock(lock)


def extract_pdf_legacy(path: Path) -> list[dict]:
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    pages = []
    for number, page in enumerate(reader.pages, 1):
        try:
            text = page.extract_text() or ""
        except Exception as error:
            text = ""
            sys.stderr.write(f"page {number}: extraction impossible ({error})\n")
        pages.append({"page": number, "text": normalize(text)})
    return pages


def extract_docx_legacy(path: Path) -> list[dict]:
    from docx import Document

    document = Document(str(path))
    text = "\n".join(paragraph.text for paragraph in document.paragraphs if paragraph.text.strip())
    return [{"page": None, "text": normalize(text)}]


def extract_plain(path: Path) -> list[dict]:
    return [{"page": None, "text": normalize(path.read_text(encoding="utf-8", errors="replace"))}]


def extract_legacy(path: Path, warning: str = "") -> dict:
    extractors = {".pdf": extract_pdf_legacy, ".docx": extract_docx_legacy, ".txt": extract_plain, ".md": extract_plain}
    pages_all = extractors[path.suffix.lower()](path)
    pages_without_text = [item["page"] for item in pages_all if not item["text"]]
    pages = [item for item in pages_all if item["text"]]
    blocks = [
        {"id": f"legacy-{index + 1:06d}", "page": item["page"], "type": "text", "text": item["text"], "section_path": [], "bbox": None}
        for index, item in enumerate(pages)
    ]
    return {
        "success": True,
        "source": str(path),
        "engine": "pypdf_fallback" if path.suffix.lower() == ".pdf" else "legacy_fallback",
        "engine_version": "1",
        "pages": pages,
        "blocks": blocks,
        "page_count": len(pages_all),
        "pages_without_text": pages_without_text,
        "structure_stats": {
            "block_count": len(blocks),
            "labels": {"text": len(blocks)},
            "pages_with_text": len(pages),
            "coverage_percent": round(100 * len(pages) / len(pages_all), 1) if pages_all else 100.0,
        },
        "warnings": [warning] if warning else ["Extraction structuree non utilisee."],
    }


def invoke_isolated_docling(path: Path, python: Path, timeout: int) -> dict:
    environment = dict(os.environ)
    environment.update({"CUDA_VISIBLE_DEVICES": "-1", "OMP_NUM_THREADS": os.getenv("AIOS_DOCLING_THREADS", "4"), "TOKENIZERS_PARALLELISM": "false"})
    if path.suffix.lower() == ".pdf":
        preview = extract_pdf_legacy(path)
        usable = sum(1 for item in preview if len(item.get("text", "")) >= 40)
        environment["AIOS_DOCLING_OCR"] = "1"
        environment.setdefault("AIOS_OCR_NATIVE_COVERAGE", str(round(usable / len(preview), 4) if preview else 0.0))
    command = [str(python), str(Path(__file__).resolve()), str(path), "--engine", "docling"]
    completed = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=environment)
    if completed.returncode != 0:
        raise RuntimeError(normalize(completed.stderr)[-1500:] or f"Docling code {completed.returncode}")
    return json.loads(completed.stdout)


def run(path: Path, engine: str, docling_python: Path, timeout: int) -> dict:
    if path.suffix.lower() not in SUPPORTED:
        raise ValueError(f"format non pris en charge : {path.suffix}")
    if engine == "legacy" or path.suffix.lower() in {".txt", ".md"}:
        return extract_legacy(path)
    if engine == "docling":
        return extract_docling(path)
    try:
        if Path(sys.executable).resolve() == docling_python.resolve():
            return extract_docling(path)
        if not docling_python.exists():
            raise FileNotFoundError(f"runtime Docling absent : {docling_python}")
        return invoke_isolated_docling(path, docling_python, timeout)
    except Exception as error:
        warning = f"Docling indisponible, repli utilise : {type(error).__name__}: {error}"
        sys.stderr.write(warning + "\n")
        return extract_legacy(path, warning)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("path")
    parser.add_argument("--engine", choices=("auto", "docling", "legacy"), default=os.getenv("AIOS_DOCUMENT_ENGINE", "auto"))
    parser.add_argument("--docling-python", default=str(DEFAULT_DOCLING_PYTHON))
    parser.add_argument("--timeout", type=int, default=int(os.getenv("AIOS_DOCLING_TIMEOUT_SECONDS", "900")))
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    path = Path(args.path).resolve(strict=True)
    result = run(path, args.engine, Path(args.docling_python), max(60, args.timeout))
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        exit_code = main()
    except Exception as error:
        sys.stderr.write(f"erreur: {type(error).__name__}: {error}\n")
        exit_code = 1
    # Torch/Docling peut conserver un fils non daemon sous Windows après avoir
    # produit le JSON. Cet outil est un processus jetable : vider les flux puis
    # sortir immédiatement évite de bloquer les workers AIOS jusqu'au timeout.
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(exit_code)
