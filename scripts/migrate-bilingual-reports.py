"""Migration réversible des rapports AIOS 1.0 vers le format bilingue 2.0."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
from pathlib import Path

from bilingual_reports import apply_bilingual_content, markdown_bilingual

ROOT = Path(r"Z:\AIOS\03_CORPUS\03_RAPPORTS_DOCUMENTAIRES")
STATUS = Path(r"Z:\AIOS\07_MEMOIRE\LOGS\bilingual-report-migration.json")
LOG = Path(r"Z:\AIOS\07_MEMOIRE\LOGS\document-reports.log")


def log(message):
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as stream:
        stream.write(dt.datetime.now().astimezone().isoformat(timespec="seconds") + " " + message + "\n")


def atomic_text(path, value):
    temporary = path.with_suffix(path.suffix + ".bilingual.tmp")
    temporary.write_text(value, encoding="utf-8")
    os.replace(temporary, path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    files = sorted(ROOT.rglob("*.json"))
    selected = []
    for path in files:
        report = json.loads(path.read_text(encoding="utf-8"))
        if args.force or report.get("schema_version") != "2.0" or report.get("translation_status") != "COMPLETE":
            selected.append(path)
    if args.limit:
        selected = selected[:args.limit]
    state = {"total_reports": len(files), "selected": len(selected), "completed": 0, "failed": 0, "current": "", "started_at": dt.datetime.now().astimezone().isoformat(timespec="seconds")}
    atomic_text(STATUS, json.dumps(state, ensure_ascii=False, indent=2))
    for path in selected:
        state["current"] = str(path)
        atomic_text(STATUS, json.dumps(state, ensure_ascii=False, indent=2))
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
            report = apply_bilingual_content(report, logger=log)
            if report.get("translation_status") != "COMPLETE":
                raise RuntimeError("traduction locale incomplète")
            atomic_text(path, json.dumps(report, ensure_ascii=False, indent=2))
            atomic_text(path.with_suffix(".md"), markdown_bilingual(report))
            state["completed"] += 1
            log("BILINGUAL_COMPLETE " + path.name)
        except Exception as error:
            state["failed"] += 1
            log("BILINGUAL_ERROR " + path.name + ": " + str(error))
        atomic_text(STATUS, json.dumps(state, ensure_ascii=False, indent=2))
    state["current"] = ""
    state["finished_at"] = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    atomic_text(STATUS, json.dumps(state, ensure_ascii=False, indent=2))
    print(json.dumps(state, ensure_ascii=False))


if __name__ == "__main__":
    main()
