"""
Synchronise les métadonnées bibliographiques déjà extraites (GROBID + Crossref,
stockées dans les rapports JSON de 03_RAPPORTS_DOCUMENTAIRES) vers le fichier
de métadonnées réellement lu par listLibrary() (src/portal-data.mjs) pour
chaque document : soit le .meta.json adjacent au fichier source, soit (pour
les documents pré-existants sans .meta.json adjacent) le fichier
existing-<sha256[:24]>.meta.json dans 02_FILE_ANALYSE — exactement la même
résolution que readAdjacentMetadata() côté JS.

Comportement : purement additif. Ne touche jamais un champ déjà renseigné.
Préfère les données Crossref (vérifiées par DOI, identity_status=VERIFIED)
aux données GROBID seules (identity_status=PARTIAL) quand les deux existent.
N'écrit jamais le champ 'status' global du document (laissé intact).

Usage :
  python3 sync_bibliographic_identity.py            (dry-run, rapport sans écriture)
  python3 sync_bibliographic_identity.py --apply    (écrit réellement)
"""
import argparse
import datetime as dt
import glob
import hashlib
import json
import os

BASE = os.path.expanduser('~/mnt/z')
REPORTS_ROOT = os.path.join(BASE, 'AIOS', '03_CORPUS', '03_RAPPORTS_DOCUMENTAIRES')
REPORT_QUEUE_ROOT = os.path.join(BASE, 'AIOS', '03_CORPUS', '02_FILE_ANALYSE')


def windows_to_local(win_path):
    if win_path.upper().startswith('Z:\\'):
        rel = win_path[3:].replace('\\', '/')
        return os.path.join(BASE, rel)
    return win_path.replace('\\', '/')


def report_queue_metadata_path(win_source_path):
    # Reproduit exactement reportQueueMetadataPath() de src/portal-data.mjs :
    # sha256(path.resolve(fullPath).toLowerCase()).hex[:24]
    key = hashlib.sha256(win_source_path.lower().encode('utf-8')).hexdigest()[:24]
    return os.path.join(REPORT_QUEUE_ROOT, f'existing-{key}.meta.json')


def resolve_metadata_path(win_source_path, local_source_path):
    adjacent = local_source_path + '.meta.json'
    if os.path.isfile(adjacent):
        return adjacent, 'adjacent'
    queued = report_queue_metadata_path(win_source_path)
    if os.path.isfile(queued):
        return queued, 'queue_hash'
    return None, None


def pick_identity(report):
    identity = report.get('source_identity', {}) or {}
    status = identity.get('status', 'UNVERIFIED')
    verified = identity.get('verified_metadata') or {}
    grobid = identity.get('grobid_extracted_metadata') or {}

    best = None
    source_label = None
    if status == 'VERIFIED' and verified.get('title'):
        best = verified
        source_label = 'crossref_verified'
    elif grobid.get('title'):
        best = grobid
        source_label = 'grobid'
    elif verified.get('title'):
        best = verified
        source_label = 'crossref_unverified_match'

    if not best:
        return None

    authors = [a for a in (best.get('authors') or []) if isinstance(a, str) and a.strip()]
    year = best.get('year')
    year = str(year) if year else ''
    doi = identity.get('doi') or (best.get('identifiers') or {}).get('doi') or best.get('doi') or ''
    title = best.get('title') or ''

    return {
        'authors': authors, 'year': year, 'doi': doi, 'title': title,
        'source_label': source_label, 'identity_status': status,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()

    reports = glob.glob(os.path.join(REPORTS_ROOT, '**', '*.json'), recursive=True)
    stats = {
        'reports_total': len(reports), 'reports_with_identity': 0,
        'meta_missing_both_locations': 0, 'meta_updated': 0,
        'meta_unchanged_already_filled': 0, 'errors': 0,
        'resolved_adjacent': 0, 'resolved_queue_hash': 0,
    }
    updates = []

    for report_path in reports:
        try:
            report = json.load(open(report_path, encoding='utf-8'))
        except Exception:
            stats['errors'] += 1
            continue

        identity = pick_identity(report)
        if not identity:
            continue
        stats['reports_with_identity'] += 1

        source = report.get('source', {}) or {}
        win_source_path = source.get('path', '')
        if not win_source_path:
            continue
        local_source_path = windows_to_local(win_source_path)

        meta_path, resolution = resolve_metadata_path(win_source_path, local_source_path)
        if not meta_path:
            stats['meta_missing_both_locations'] += 1
            continue
        stats['resolved_' + resolution] += 1

        try:
            meta = json.load(open(meta_path, encoding='utf-8'))
        except Exception:
            stats['errors'] += 1
            continue

        changed_fields = []
        if not meta.get('authors') and identity['authors']:
            meta['authors'] = identity['authors']
            changed_fields.append('authors')
        if not meta.get('year') and identity['year']:
            meta['year'] = identity['year']
            changed_fields.append('year')
        if not meta.get('doi') and identity['doi']:
            meta['doi'] = identity['doi']
            changed_fields.append('doi')
        if not meta.get('expected_title') and identity['title']:
            meta['expected_title'] = identity['title']
            changed_fields.append('expected_title')

        if not changed_fields:
            stats['meta_unchanged_already_filled'] += 1
            continue

        meta['bibliographic_identity_source'] = identity['source_label']
        meta['bibliographic_identity_status'] = identity['identity_status']
        meta['bibliographic_identity_synced_at'] = dt.datetime.now().astimezone().isoformat(timespec='seconds')

        updates.append({
            'meta_path': meta_path, 'resolution': resolution,
            'changed_fields': changed_fields, 'source_label': identity['source_label'],
            'identity_status': identity['identity_status'],
            'preview': {k: meta.get(k) for k in ('authors', 'year', 'doi', 'expected_title')},
        })

        if args.apply:
            tmp_path = meta_path + '.sync.tmp'
            with open(tmp_path, 'w', encoding='utf-8') as f:
                json.dump(meta, f, ensure_ascii=False, indent=2)
                f.write('\n')
            os.replace(tmp_path, meta_path)
        stats['meta_updated'] += 1

    print(json.dumps({'stats': stats, 'mode': 'APPLY' if args.apply else 'DRY_RUN'}, ensure_ascii=False, indent=2))
    print('\n--- Détail des mises à jour ---')
    for u in updates:
        print(f"[{u['source_label']} / {u['identity_status']} / {u['resolution']}] {u['meta_path']}")
        print(f"   champs ajoutés: {u['changed_fields']}  -> {u['preview']}")


if __name__ == '__main__':
    main()
