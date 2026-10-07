"""Ajoute ou actualise un document de bibliothèque dans l'index RAG vivant AIOS."""
from __future__ import annotations

import datetime as dt
import importlib.util
import json
import os
import re
import sys
from pathlib import Path


DEFAULT_INDEX = Path(r"Z:\AIOS\07_MEMOIRE\RAG\live-library-index.jsonl")
INDEXER = Path(r"Z:\AIOS\06_ASSISTANTS\03_SKILLS\provenance_rag\scripts\index_corpus.py")
DEFAULT_SAFE_ROOTS = (
    Path(r"Z:\AIOS\03_CORPUS\00_A_CLASSER"),
    Path(r"Z:\AIOS\03_CORPUS\01_SOURCES_VERIFIEES"),
    Path(r"Z:\AIOS\01_RECHERCHE\THESE\01_CADRE_THEORIQUE"),
    Path(r"Z:\AIOS\01_RECHERCHE\THESE\02_METHODOLOGIE"),
    Path(r"Z:\AIOS\01_RECHERCHE\THESE\04_CORPUS"),
)
SENSITIVE_PARTS = {"donnees_brutes", "donnees_anonymisees", "consentements"}
MAX_CHUNKS = 2400
INDEX_VERSION = 2


def load_indexer():
    spec = importlib.util.spec_from_file_location("aios_provenance_indexer", INDEXER)
    if spec is None or spec.loader is None:
        raise RuntimeError("indexeur de provenance AIOS introuvable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def safe_roots():
    configured = os.getenv("AIOS_RAG_SAFE_ROOTS", "")
    values = [Path(item) for item in configured.split(os.pathsep) if item] if configured else list(DEFAULT_SAFE_ROOTS)
    return tuple(item.resolve() for item in values)


def inside(path: Path, roots) -> bool:
    return any(path == root or root in path.parents for root in roots)


def read_json(path: Path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:
        return fallback


def atomic_json(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + f".{os.getpid()}.tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def update_metadata(meta_path: Path, metadata: dict, values: dict):
    # Le rapport documentaire et l'indexeur RAG peuvent terminer presque en
    # même temps. Toujours repartir de la version la plus récente sur disque
    # et ne fusionner que les champs produits par l'indexeur, afin de ne pas
    # restaurer une ancienne empreinte ou un ancien report_id.
    latest = read_json(meta_path, {})
    if "rag_embedding_warning" in metadata:
        latest["rag_embedding_warning"] = metadata["rag_embedding_warning"]
    latest.update(values)
    atomic_json(meta_path, latest)


def normalized_path(value) -> str:
    return os.path.normcase(str(Path(value).resolve())).replace("\\", "/")


def existing_records(index_path: Path):
    if not index_path.exists():
        return []
    records = []
    for line in index_path.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip():
            continue
        try:
            records.append(json.loads(line))
        except Exception:
            continue
    return records


def report_metadata(metadata):
    report = read_json(Path(metadata.get("report_json", "")), {}) if metadata.get("report_json") else {}
    identity = report.get("source_identity") or {}
    return identity.get("verified_metadata") or {}, identity.get("status") or metadata.get("source_identity_status") or "UNVERIFIED"


def write_index(index_path: Path, records):
    index_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = index_path.with_name(index_path.name + f".{os.getpid()}.tmp")
    with temporary.open("w", encoding="utf-8", newline="\n") as stream:
        for record in records:
            stream.write(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
    temporary.replace(index_path)


def main(raw_meta_path: str) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    meta_path = Path(raw_meta_path).resolve(strict=True)
    metadata = read_json(meta_path, {})
    source = Path(metadata.get("source_path") or str(meta_path)[:-10]).resolve(strict=True)
    roots = safe_roots()
    if not inside(source, roots) or any(part.lower() in SENSITIVE_PARTS for part in source.parts):
        raise ValueError("source hors des corpus documentaires autorisés")
    indexer = load_indexer()
    if source.suffix.lower() not in indexer.SUPPORTED:
        update_metadata(meta_path, metadata, {"rag_index_status":"SKIPPED", "rag_index_error":"format non pris en charge", "rag_indexed_at":dt.datetime.now(dt.timezone.utc).isoformat(), "rag_index_attempts":0, "rag_next_retry_at":None, "rag_index_version":INDEX_VERSION})
        print(json.dumps({"success":True,"status":"SKIPPED","source":str(source)}, ensure_ascii=False))
        return 0

    index_path = Path(os.getenv("AIOS_LIVE_RAG_INDEX", str(DEFAULT_INDEX))).resolve()
    records = existing_records(index_path)
    source_key = normalized_path(source)
    raw = source.read_bytes()
    document_hash = indexer.sha256_bytes(raw)
    unchanged = [record for record in records if normalized_path(record.get("source_path", "")) == source_key and record.get("document_sha256") == document_hash]
    if unchanged and metadata.get("rag_index_version") == INDEX_VERSION:
        update_metadata(meta_path, metadata, {"rag_index_status":"COMPLETE", "rag_index_error":"", "rag_indexed_at":dt.datetime.now(dt.timezone.utc).isoformat(), "rag_document_sha256":document_hash, "rag_chunk_count":len(unchanged), "rag_index_version":INDEX_VERSION, "rag_index_attempts":0, "rag_next_retry_at":None})
        print(json.dumps({"success":True,"status":"UNCHANGED","chunks":len(unchanged),"source":str(source)}, ensure_ascii=False))
        return 0

    bibliographic, identity_status = report_metadata(metadata)
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    document_id = f"doc-{document_hash[:16]}"
    fresh = []
    for original, locator in indexer.segments(source):
        for passage, precise_locator in indexer.split_passage(original, locator):
            passage = re.sub(r"\s+", " ", passage).strip()
            if not passage:
                continue
            passage_hash = indexer.sha256_bytes(passage.encode("utf-8"))
            fresh.append({
                "chunk_id":f"{document_id}-c{len(fresh)+1:05d}", "document_id":document_id,
                "source_path":str(source), "relative_path":source.name, "document_sha256":document_hash,
                "mime_type":"application/octet-stream", "locator":precise_locator, "passage":passage,
                "passage_sha256":passage_hash, "extraction_method":f"aios-live-rag/{source.suffix.lower()[1:]}",
                "document_role":metadata.get("document_role") or "working_document",
                "source_identity_status":identity_status, "bibliographic_metadata":bibliographic,
                "indexed_at":now, "status":"UNVERIFIED", "embedding_model":None, "embedding":None,
            })
            if len(fresh) >= MAX_CHUNKS:
                break
        if len(fresh) >= MAX_CHUNKS:
            break
    if not fresh:
        raise RuntimeError("aucun passage extractible")

    embedding_status = "SKIPPED_TEST" if os.getenv("AIOS_RAG_NO_EMBED") == "1" else "COMPLETE"
    model = os.getenv("AIOS_RAG_EMBED_MODEL", "nomic-embed-text:latest")
    endpoint = os.getenv("AIOS_OLLAMA_BASE", "http://127.0.0.1:11434")
    if os.getenv("AIOS_RAG_NO_EMBED") != "1":
        try:
            for start in range(0, len(fresh), 24):
                batch = fresh[start:start+24]
                vectors = indexer.embed_resilient([item["passage"] for item in batch], endpoint, model)
                for item, vector in zip(batch, vectors):
                    item["embedding_model"] = model
                    item["embedding"] = vector
        except Exception as error:
            embedding_status = "LEXICAL_ONLY"
            for item in fresh:
                item["embedding_model"] = None
                item["embedding"] = None
            metadata["rag_embedding_warning"] = str(error)[:500]

    retained = [record for record in records if normalized_path(record.get("source_path", "")) != source_key]
    combined = retained + fresh
    write_index(index_path, combined)
    unique_documents = {(record.get("document_sha256"), normalized_path(record.get("source_path", ""))) for record in combined}
    manifest = {
        "version":INDEX_VERSION, "updated_at":now, "index_path":str(index_path), "document_count":len(unique_documents),
        "chunk_count":len(combined), "last_document":str(source), "last_document_sha256":document_hash,
        "embedding_model":model if embedding_status == "COMPLETE" else None, "embedding_status":embedding_status,
        "retrieval_is_evidence":False, "default_status":"UNVERIFIED",
        "warnings":["La similarité RAG ne constitue pas une preuve.", "Les données sensibles et consentements sont exclus."],
    }
    atomic_json(index_path.with_suffix(".manifest.json"), manifest)
    update_metadata(meta_path, metadata, {"rag_index_status":"COMPLETE", "rag_index_error":"", "rag_indexed_at":now, "rag_document_sha256":document_hash, "rag_chunk_count":len(fresh), "rag_embedding_status":embedding_status, "rag_index_version":INDEX_VERSION, "rag_index_attempts":0, "rag_next_retry_at":None})
    print(json.dumps({"success":True,"status":"COMPLETE","chunks":len(fresh),"embedding_status":embedding_status,"source":str(source)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: upsert-library-rag.py <metadata.meta.json>")
    try:
        raise SystemExit(main(sys.argv[1]))
    except Exception as error:
        try:
            meta = Path(sys.argv[1]).resolve()
            current = read_json(meta, {})
            attempts = int(current.get("rag_index_attempts") or 0) + 1
            delay_seconds = min(6 * 60 * 60, 60 * (2 ** min(attempts - 1, 8)))
            failure_time = dt.datetime.now(dt.timezone.utc)
            update_metadata(meta, current, {"rag_index_status":"ERROR", "rag_index_error":str(error)[:700], "rag_indexed_at":failure_time.isoformat(), "rag_index_attempts":attempts, "rag_next_retry_at":(failure_time + dt.timedelta(seconds=delay_seconds)).isoformat(), "rag_index_version":INDEX_VERSION})
        except Exception:
            pass
        raise
