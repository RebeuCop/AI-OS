import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = '''        metadata.update({"sha256": digest, "document_role": document_role, "document_type": document_kind,'''

if content.count(ANCHOR) != 1:
    print('ANCHOR_COUNT_WRONG', content.count(ANCHOR)); sys.exit(1)

INSERTION = '''        # --- Rattachement bibliographique automatique (authors/year/doi/titre) ---
        # Additif uniquement : ne touche jamais un champ deja renseigne dans metadata.
        # Priorite Crossref verifie > GROBID seul, memes regles que
        # scripts/sync_bibliographic_identity.py (rattrapage ponctuel des rapports existants).
        verified_identity = identity.get("metadata") or {}
        biblio_source, biblio_best = None, None
        if identity_status == "VERIFIED" and verified_identity.get("title"):
            biblio_best, biblio_source = verified_identity, "crossref_verified"
        elif grobid_header.get("title"):
            biblio_best, biblio_source = grobid_header, "grobid"
        elif verified_identity.get("title"):
            biblio_best, biblio_source = verified_identity, "crossref_unverified_match"
        if biblio_best:
            biblio_authors = [a for a in (biblio_best.get("authors") or []) if isinstance(a, str) and a.strip()]
            biblio_year = str(biblio_best.get("year")) if biblio_best.get("year") else ""
            biblio_doi = identity.get("doi") or (biblio_best.get("identifiers") or {}).get("doi") or biblio_best.get("doi") or ""
            biblio_title = biblio_best.get("title") or ""
            if not metadata.get("authors") and biblio_authors:
                metadata["authors"] = biblio_authors
            if not metadata.get("year") and biblio_year:
                metadata["year"] = biblio_year
            if not metadata.get("doi") and biblio_doi:
                metadata["doi"] = biblio_doi
            if not metadata.get("expected_title") and biblio_title:
                metadata["expected_title"] = biblio_title
            metadata["bibliographic_identity_source"] = biblio_source
            metadata["bibliographic_identity_status"] = identity_status
            metadata["bibliographic_identity_synced_at"] = now.isoformat(timespec="seconds")
        metadata.update({"sha256": digest, "document_role": document_role, "document_type": document_kind,'''

content = content.replace(ANCHOR, INSERTION, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')
