"""Extraction bibliographique locale via le service GROBID AIOS.

La consolidation est toujours désactivée : aucune métadonnée n'est envoyée à
Crossref par cette intégration. Les résultats sont des détections robot à
contrôler, jamais des références validées.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import time
import re
import sys
import urllib.error
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {"tei": "http://www.tei-c.org/ns/1.0"}

# Windows peut hériter d'une sortie console CP-1252. Les références scientifiques
# contiennent fréquemment des caractères absents de cette page de codes.
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


def text(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""


def first(root, queries):
    for query in queries:
        value = text(root.find(query, NS))
        if value:
            return value
    return ""


def people(root, query):
    output = []
    for author in root.findall(query, NS):
        person = author.find("tei:persName", NS)
        if person is None:
            continue
        given = [text(item) for item in person.findall("tei:forename", NS) if text(item)]
        surname = text(person.find("tei:surname", NS))
        name = " ".join([*given, surname]).strip()
        if name and name not in output:
            output.append(name)
    return output


def parse_header(xml_value):
    if not xml_value or not xml_value.strip():
        return {"title": "", "authors": [], "abstract": "", "keywords": [], "identifiers": {}, "doi": ""}
    root = ET.fromstring(xml_value)
    found_header = root.find(".//tei:teiHeader", NS)
    header = found_header if found_header is not None else root
    identifiers = {}
    for item in header.findall(".//tei:idno", NS):
        kind = str(item.attrib.get("type", "identifier")).lower()
        value = text(item)
        if value:
            identifiers[kind] = value
    return {
        "title": first(header, [".//tei:titleStmt/tei:title", ".//tei:sourceDesc//tei:title"]),
        "authors": people(header, ".//tei:titleStmt/tei:author"),
        "abstract": first(header, [".//tei:profileDesc/tei:abstract"]),
        "keywords": [text(item) for item in header.findall(".//tei:keywords//tei:term", NS) if text(item)],
        "identifiers": identifiers,
        "doi": identifiers.get("doi", ""),
    }


def parse_references(xml_value):
    if not xml_value or not xml_value.strip():
        return []
    root = ET.fromstring(xml_value)
    output = []
    for entry in root.findall(".//tei:listBibl/tei:biblStruct", NS):
        identifiers = {}
        for item in entry.findall(".//tei:idno", NS):
            kind = str(item.attrib.get("type", "identifier")).lower()
            value = text(item)
            if value:
                identifiers[kind] = value
        date = entry.find(".//tei:date", NS)
        year = (date.attrib.get("when", "") if date is not None else "")[:4]
        raw = first(entry, [".//tei:note[@type='raw_reference']"])
        title = first(entry, ["tei:analytic/tei:title", "tei:monogr/tei:title", ".//tei:title"])
        authors = people(entry, "tei:analytic/tei:author") or people(entry, "tei:monogr/tei:author")
        journal = first(entry, ["tei:monogr/tei:title"])
        doi = identifiers.get("doi", "")
        url_node = entry.find(".//tei:ptr[@target]", NS)
        url = url_node.attrib.get("target", "") if url_node is not None else ""
        if doi and not url:
            url = "https://doi.org/" + doi
        if not raw:
            raw = ". ".join(value for value in [", ".join(authors), title, journal, year] if value)
        if not any((title, authors, doi, raw)):
            continue
        output.append({
            "id": "grobid-reference-" + str(len(output) + 1), "type": "structured_reference",
            "value": raw or title, "title": title, "authors": authors, "year": year,
            "container_title": journal, "doi": doi, "url": url,
            "identifiers": identifiers, "raw_citation": raw,
            "status": "DETECTED_ROBOT", "interpretation_status": "UNVERIFIED",
            "extraction_engine": "grobid",
        })
    return output


def multipart(path, fields):
    boundary = "----aios-grobid-" + uuid.uuid4().hex
    chunks = []
    for key, value in fields.items():
        chunks.extend([f"--{boundary}\r\n".encode(), f'Content-Disposition: form-data; name="{key}"\r\n\r\n'.encode(), str(value).encode(), b"\r\n"])
    mime = mimetypes.guess_type(path.name)[0] or "application/pdf"
    chunks.extend([f"--{boundary}\r\n".encode(), f'Content-Disposition: form-data; name="input"; filename="{path.name}"\r\n'.encode(), f"Content-Type: {mime}\r\n\r\n".encode(), path.read_bytes(), b"\r\n", f"--{boundary}--\r\n".encode()])
    return b"".join(chunks), "multipart/form-data; boundary=" + boundary


def call(server, endpoint, path, fields, timeout, attempts=3, backoff_seconds=6):
    body, content_type = multipart(path, fields)
    request = urllib.request.Request(server.rstrip("/") + endpoint, data=body, headers={"Content-Type": content_type, "Accept": "application/xml", "User-Agent": "AIOS-GROBID/1.0"}, method="POST")
    last_error = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as error:
            last_error = error
            if error.code not in (503, 502, 429) or attempt == attempts - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            last_error = error
            if attempt == attempts - 1:
                raise
        time.sleep(backoff_seconds)
    raise last_error


def alive(server, timeout=5, attempts=3, backoff_seconds=4):
    """Plusieurs tentatives avant de conclure a une indisponibilite reelle :
    un GROBID encore en train de charger ses modeles (demarrage a froid) ou
    momentanement sature ne doit jamais etre confondu avec un service absent -
    la difference change le statut final ecrit dans le rapport documentaire."""
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(server.rstrip("/") + "/api/isalive", timeout=timeout) as response:
                if response.read().decode("utf-8", "replace").strip().lower() == "true":
                    return True
        except Exception:
            pass
        if attempt < attempts - 1:
            time.sleep(backoff_seconds)
    return False


def extract(path, server, timeout):
    if path.suffix.lower() != ".pdf":
        return {"success": False, "status": "SKIPPED", "reason": "GROBID traite uniquement les PDF.", "header": {}, "references": []}
    if not alive(server):
        return {"success": False, "status": "UNAVAILABLE", "reason": "Service GROBID local indisponible.", "header": {}, "references": []}
    common = {"consolidateHeader": "0", "consolidateCitations": "0", "includeRawCitations": "1"}
    header_xml = call(server, "/api/processHeaderDocument", path, {"consolidateHeader": "0"}, timeout)
    references_xml = call(server, "/api/processReferences", path, {"consolidateCitations": "0", "includeRawCitations": "1"}, timeout)
    version = ""
    try:
        with urllib.request.urlopen(server.rstrip("/") + "/api/version", timeout=5) as response:
            version_raw = response.read().decode("utf-8", "replace").strip()
            try:
                version = str(json.loads(version_raw).get("version") or version_raw)
            except Exception:
                version = version_raw
    except Exception:
        pass
    header, references = parse_header(header_xml), parse_references(references_xml)
    status = "COMPLETE" if header.get("title") or references else "EMPTY"
    return {"success": status == "COMPLETE", "status": status, "engine": "grobid", "version": version, "network_consolidation": False, "header": header, "references": references, "warning": "Aucune structure bibliographique détectée dans ce PDF." if status == "EMPTY" else ""}


def self_test():
    xml = '''<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>Article test</title><author><persName><forename>Elyes</forename><surname>Test</surname></persName></author></titleStmt><sourceDesc><biblStruct><idno type="DOI">10.1234/test</idno></biblStruct></sourceDesc></fileDesc></teiHeader><text><back><listBibl><biblStruct><analytic><author><persName><forename>A.</forename><surname>Durand</surname></persName></author><title>Référence test</title></analytic><monogr><title>Revue test</title><imprint><date when="2025"/></imprint></monogr><idno type="DOI">10.9999/ref</idno><note type="raw_reference">Durand A. Référence test. 2025.</note></biblStruct></listBibl></back></text></TEI>'''.encode("utf-8")
    header, references = parse_header(xml), parse_references(xml)
    assert header["title"] == "Article test" and header["doi"] == "10.1234/test"
    assert references[0]["doi"] == "10.9999/ref" and references[0]["year"] == "2025"
    return {"success": True, "header": header, "references": references}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("document", nargs="?")
    parser.add_argument("--server", default=os.getenv("AIOS_GROBID_URL", "http://127.0.0.1:8070"))
    parser.add_argument("--timeout", type=int, default=max(30, int(os.getenv("AIOS_GROBID_TIMEOUT_SECONDS", "180"))))
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    try:
        value = self_test() if args.self_test else extract(Path(args.document).resolve(), args.server, args.timeout)
        print(json.dumps(value, ensure_ascii=False))
        return 0
    except Exception as error:
        print(json.dumps({"success": False, "status": "ERROR", "reason": str(error)[:800], "header": {}, "references": []}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
