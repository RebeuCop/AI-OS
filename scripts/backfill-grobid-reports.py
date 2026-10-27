"""Enrichit progressivement les anciens rapports avec GROBID, sans LLM ni OCR."""
from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import os
import sys
import time
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
spec = importlib.util.spec_from_file_location("aios_document_report_worker", SCRIPT_DIR / "document-report-worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

ROOTS = (worker.INTAKE, worker.QUEUE)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def atomic_json(path, value):
    temporary = path.with_name(path.name + "." + str(os.getpid()) + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def candidates():
    output = []
    for root in ROOTS:
        if not root.exists():
            continue
        for meta_path in root.rglob("*.meta.json"):
            try:
                metadata = json.loads(meta_path.read_text(encoding="utf-8"))
                source = Path(metadata.get("source_path") or str(meta_path)[:-10]).resolve()
                report_path = Path(metadata.get("report_json") or "").resolve()
                if source.suffix.lower() != ".pdf" or not source.is_file() or not report_path.is_file():
                    continue
                if not any(source.is_relative_to(root) for root in worker.SOURCE_ROOTS):
                    continue
                if not report_path.is_relative_to(worker.REPORTS.resolve()):
                    continue
                if worker.SENSITIVE_PARTS.intersection(part.lower() for part in source.parts):
                    continue
                if metadata.get("report_processing") != "COMPLETE" or Path(str(meta_path) + ".report.lock").exists():
                    continue
                report = json.loads(report_path.read_text(encoding="utf-8"))
                if (report.get("bibliographic_extraction") or {}).get("status") in {"COMPLETE", "EMPTY", "SKIPPED"}:
                    continue
                output.append((meta_path, metadata, source, report_path, report))
            except Exception:
                continue
    return sorted(output, key=lambda item: item[2].stat().st_mtime, reverse=True)


def enrich(item):
    meta_path, metadata, source, report_path, report = item
    result = worker.grobid_extract(source)
    if not result.get("success") and result.get("status") != "EMPTY":
        return {"source": source.name, "status": result.get("status", "ERROR"), "reason": result.get("reason", "")}
    base = [reference for reference in report.get("internal_references", []) if reference.get("type") != "structured_reference"]
    report["internal_references"] = worker.merge_structured_references(base, result.get("references", []))
    report.setdefault("source_identity", {})["grobid_extracted_metadata"] = result.get("header", {})
    extraction_status = "COMPLETE" if result.get("success") else "EMPTY"
    report["bibliographic_extraction"] = {
        "status": extraction_status, "engine": "grobid", "version": result.get("version", ""),
        "network_consolidation": False, "reference_count": len(result.get("references", [])),
        "processed_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "warning": "Métadonnées et références détectées automatiquement dans le PDF ; validation humaine ou contrôle par DOI requis.",
    }
    atomic_json(report_path, report)
    metadata.update({"grobid_status": extraction_status, "grobid_version": result.get("version", ""), "grobid_reference_count": len(result.get("references", [])), "grobid_processed_at": report["bibliographic_extraction"]["processed_at"]})
    atomic_json(meta_path, metadata)
    return {"source": source.name, "status": extraction_status, "references": len(result.get("references", []))}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=1)
    parser.add_argument("--cooldown", type=float, default=3)
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()
    pending = candidates()
    if args.status:
        print(json.dumps({"success": True, "pending": len(pending)}, ensure_ascii=False))
        return 0
    results = []
    for item in pending[:max(0, args.limit)]:
        results.append(enrich(item))
        if len(results) < min(len(pending), args.limit):
            time.sleep(max(0, args.cooldown))
    print(json.dumps({"success": True, "processed": len(results), "pending_before": len(pending), "results": results}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
