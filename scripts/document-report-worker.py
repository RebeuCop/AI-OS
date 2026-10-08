"""Analyse traçable des documents téléversés dans la bibliothèque AIOS."""
from __future__ import annotations

import datetime as dt
import hashlib
import html
import json
import os
import re
import sys
import unicodedata
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from pypdf import PdfReader
from docx import Document
from openpyxl import load_workbook

from bilingual_reports import apply_bilingual_content, markdown_bilingual

INTAKE = Path(r"Z:\AIOS\03_CORPUS\00_A_CLASSER").resolve()
QUEUE = Path(r"Z:\AIOS\03_CORPUS\02_FILE_ANALYSE").resolve()
SOURCE_ROOTS = tuple(Path(item).resolve() for item in (
    r"Z:\AIOS\03_CORPUS\00_A_CLASSER",
    r"Z:\AIOS\03_CORPUS\01_SOURCES_VERIFIEES",
    r"Z:\AIOS\01_RECHERCHE\THESE\01_CADRE_THEORIQUE",
    r"Z:\AIOS\01_RECHERCHE\THESE\02_METHODOLOGIE",
    r"Z:\AIOS\01_RECHERCHE\THESE\04_CORPUS",
))
SENSITIVE_PARTS = {"donnees_brutes", "donnees_anonymisees", "consentements"}
REPORTS = Path(r"Z:\AIOS\03_CORPUS\03_RAPPORTS_DOCUMENTAIRES")
MAP = Path(r"Z:\AIOS\01_RECHERCHE\THESE\THESE_KNOWLEDGE_MAP.md")
LOG = Path(r"Z:\AIOS\07_MEMOIRE\LOGS\document-reports.log")
OLLAMA = os.getenv("AIOS_OLLAMA_CHAT", "http://127.0.0.1:11434/api/chat")
# Modele d'analyse documentaire. mistral-small3.2:24b plutot que gemma3:12b :
# 24 milliards de parametres contre 12 pour un travail d'extraction analytique,
# et surtout un contexte natif de 128k qui permet d'ingerer un article entier
# au lieu d'extraits tronques. Sur une RTX 3090 (24 Go), q4_K_M (~14 Go) avec
# num_ctx a 32768 tient ; au-dela il faut quantifier le cache KV.
# La latence importe peu ici : l'analyse est un traitement par lot, pas une
# conversation. Surchargeable par AIOS_REPORT_MODEL.
MODEL = os.getenv("AIOS_REPORT_MODEL", "mistral-small3.2:24b-instruct-2506-q4_K_M")
NUM_CTX = int(os.getenv("AIOS_REPORT_NUM_CTX", "32768"))
NUM_PREDICT = int(os.getenv("AIOS_REPORT_NUM_PREDICT", "8192"))
KEEP_ALIVE = os.getenv("AIOS_REPORT_KEEP_ALIVE", "15m")
# Budget de caracteres pour les extraits, deduit de la fenetre reelle plutot
# que d'un plafond arbitraire. ~3,2 caracteres par token pour un melange
# francais / anglais, moins la carte de these, la consigne et la sortie.
EXCERPT_BUDGET = max(8000, int(NUM_CTX * 3.2) - 12000 - int(NUM_PREDICT * 3.2))
DOI = re.compile(r"\b10\.\d{4,9}/[-._;()/:A-Z0-9]+\b", re.I)
DOI_NUMERIC_SUFFIX = re.compile(r"10\.\d{4,9}/[A-Z][A-Z0-9_-]*(?:\.\d+)+", re.I)
WORK = re.compile(
    r"\b(fiche|appropriation|resume|synthese|concept|protocole|"
    r"guide[\s_-]*d?entretien|questionnaire|projet[\s_-]*de[\s_-]*these|"
    r"note[\s_-]*de[\s_-]*travail|grille[\s_-]*d?observation)\b",
    re.I,
)
TERMS = (
    "intelligence artificielle", "ia générative", "école primaire", "enseignant",
    "parent", "famille", "élève", "enfant", "pratique", "usage", "détournement",
    "refus", "non-usage", "appropriation", "domestication", "script", "affordance",
    "socialisation numérique", "inégalité", "capital culturel", "rapport à l'école",
    "coéducation", "légitimité éducative", "méthodologie", "longitudinal", "entretien",
    "questionnaire", "observation", "épistémologie", "sociologie",
)

HYPOTHESIS_TERMS = {
    "H1": {
        "label": "Écart au script et détournements d'usage",
        "terms": ("script", "affordance", "appropriation", "usage", "detournement", "domestication", "assistant", "substitut", "non-usage", "refus"),
    },
    "H2": {
        "label": "Régulations privées et absence de norme partagée",
        "terms": ("regulation", "regle", "norme", "prescription", "institution", "collectif", "equipe", "conseil d'ecole", "coordination", "genre professionnel"),
    },
    "H3": {
        "label": "Différenciation sociale de l'appropriation",
        "terms": ("inegal", "socioeconom", "famille", "parent", "capital culturel", "rapport a l'ecole", "devoir", "accompagnement scolaire", "mediation parentale", "configuration familiale"),
    },
    "H4": {
        "label": "Frontière école-famille et légitimité éducative",
        "terms": ("ecole-famille", "ecole famille", "coeducation", "legitimite", "frontiere", "role educatif", "division du travail educatif", "attente", "enseignant parent", "responsabilite educative"),
    },
}


def norm_match(value):
    """Normalisation pour le controle de presence d une citation dans la source.

    norm() conserve la ponctuation : une apostrophe courbe, un tiret cadratin ou
    une ligature suffisait a faire echouer le test de presence, et le document
    entier basculait alors sur le repli par mots-cles. Mesure du 8 octobre : 72 %
    des passages du corpus venaient de ce repli. On ne garde donc que les
    caracteres alphanumeriques. La garantie anti-hallucination demeure : les mots
    doivent bien figurer dans la source, dans le meme ordre.
    """
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = value.encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", value)


REF_YEAR = re.compile(r"\((?:19|20)\d{2}[a-z]?\)")


def is_reference_page(text):
    """Page de bibliographie : huit appels annee ou plus.

    Seuil valide le 8 octobre sur un article de 15 pages : les pages 13 a 15
    sont detectees, les 12 pages de corps ne le sont pas.
    """
    return len(REF_YEAR.findall(str(text or ""))) >= 8


def norm(value):
    value = unicodedata.normalize("NFKD", str(value or ""))
    return " ".join(value.encode("ascii", "ignore").decode().lower().split())


def safe_name(value):
    value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9_-]+", "-", value).strip("-").lower()[:80] or "document"


def write_log(message):
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as stream:
        stream.write(dt.datetime.now().astimezone().isoformat(timespec="seconds") + " " + message + "\n")


def file_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1048576), b""):
            digest.update(block)
    return digest.hexdigest()


def extract(path):
    pages, embedded = [], {}
    if path.suffix.lower() == ".pdf":
        reader = PdfReader(str(path))
        embedded = {str(k).lstrip("/"): str(v) for k, v in (reader.metadata or {}).items()}
        for number, page in enumerate(reader.pages, 1):
            try:
                text = page.extract_text() or ""
            except Exception:
                text = ""
            pages.append({"page": number, "text": re.sub(r"\s+", " ", text).strip()})
    elif path.suffix.lower() == ".docx":
        doc = Document(str(path))
        text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        pages = [{"page": None, "text": text}]
        embedded = {"title": doc.core_properties.title or "", "author": doc.core_properties.author or ""}
    elif path.suffix.lower() in {".txt", ".md", ".csv", ".html", ".htm"}:
        text = path.read_text(encoding="utf-8", errors="replace")
        if path.suffix.lower() in {".html", ".htm"}:
            text = re.sub(r"<[^>]+>", " ", html.unescape(text))
        pages = [{"page": None, "text": re.sub(r"\s+", " ", text).strip()}]
    elif path.suffix.lower() == ".epub":
        chunks = []
        with zipfile.ZipFile(path) as book:
            names = sorted(name for name in book.namelist() if name.lower().endswith((".xhtml", ".html", ".htm")))
            for name in names:
                raw = book.read(name).decode("utf-8", errors="replace")
                raw = re.sub(r"<script\b[^>]*>.*?</script>|<style\b[^>]*>.*?</style>", " ", raw, flags=re.I | re.S)
                chunks.append(re.sub(r"<[^>]+>", " ", html.unescape(raw)))
                if sum(len(item) for item in chunks) >= 4_000_000:
                    break
        pages = [{"page": None, "text": re.sub(r"\s+", " ", " ".join(chunks)).strip()}]
        embedded = {"format": "EPUB", "content_files": len(chunks)}
    elif path.suffix.lower() == ".xlsx":
        workbook = load_workbook(path, read_only=True, data_only=True)
        chunks = []
        for sheet in workbook.worksheets:
            chunks.append("Feuille: " + sheet.title)
            for row in sheet.iter_rows(values_only=True):
                values = [str(value) for value in row if value is not None]
                if values:
                    chunks.append(" | ".join(values))
                if len(chunks) >= 50_000:
                    break
        workbook.close()
        pages = [{"page": None, "text": re.sub(r"\s+", " ", "\n".join(chunks)).strip()}]
        embedded = {"format": "XLSX", "worksheets": len(workbook.sheetnames)}
    return pages, embedded


def role(path, metadata, pages):
    explicit = str(metadata.get("document_role") or "").lower()
    path_hint = norm(re.sub(r"[_-]+", " ", str(path)))
    # Les traductions FR d'articles restent des sources secondaires à vérifier,
    # pas des documents de travail. Les anciennes métadonnées les marquaient
    # parfois working_document, ce qui supprimait à tort leur DOI et leur identité.
    if "traductions fr claude a verifier" in path_hint:
        return "source"
    if explicit in {"source", "working_document"}:
        return explicit
    sample = path.stem + " " + (pages[0]["text"][:1500] if pages else "")
    return "working_document" if WORK.search(norm(sample)) else "source"


def precise_document_type(path, pages, identity, document_role):
    if document_role == "working_document":
        return "document_de_travail"
    text = norm(path.stem + " " + " ".join(item.get("text", "")[:1600] for item in pages[:3]))
    if re.search(r"\b(these|memoire de master|dissertation)\b", text):
        return "these_ou_memoire"
    # Un DOI vérifié est un signal bibliographique plus précis que le mot
    # « rapport » rencontré fortuitement dans le corps d'un article.
    if identity.get("doi"):
        return "article_scientifique"
    if re.search(r"\b(rapport|inspection generale|ministere|unesco|ocde)\b", text):
        return "rapport_institutionnel"
    if path.suffix.lower() == ".epub" or len(pages) >= 150:
        return "ouvrage"
    if re.search(r"\b(article|revue|journal|volume|numero)\b", text):
        return "article_scientifique"
    return "document_academique"


def crossref(pages, source_path=None):
    found = ""
    for page in pages[:8]:
        sample = page["text"][:20000]
        match = DOI_NUMERIC_SUFFIX.search(sample) or DOI.search(sample)
        if match:
            found = match.group(0).rstrip(".,;)")
            break
    if not found:
        return {"check": "not_available", "doi": "", "url": "", "metadata": {}}
    endpoint = "https://api.crossref.org/works/" + urllib.parse.quote(found, safe="")
    request = urllib.request.Request(
        endpoint,
        headers={"User-Agent": "AIOS/1.0 (mailto:Benkhalifa.elyes.doctorat@gmail.com)"},
    )
    try:
        with urllib.request.urlopen(request, timeout=18) as response:
            message = json.loads(response.read().decode("utf-8"))["message"]
        returned_doi = str(message.get("DOI") or "").lower()
        if returned_doi != found.lower():
            raise ValueError("Crossref a renvoyé un DOI différent")
        authors = []
        for author in message.get("author", []):
            name = " ".join(filter(None, [author.get("given"), author.get("family")]))
            if name:
                authors.append(name)
        dates = (message.get("published") or message.get("issued") or {}).get("date-parts", [[]])
        verified = {
            "title": (message.get("title") or [""])[0],
            "authors": authors,
            "year": dates[0][0] if dates and dates[0] else None,
            "container_title": (message.get("container-title") or [""])[0],
            "publisher": message.get("publisher") or "",
        }
        if source_path and verified["title"]:
            source_tokens = {item for item in norm(re.sub(r"[_-]+", " ", source_path.stem)).split() if len(item) > 2}
            title_tokens = {item for item in norm(verified["title"]).split() if len(item) > 2}
            overlap = len(source_tokens.intersection(title_tokens)) / max(1, len(title_tokens))
            if len(title_tokens) >= 3 and overlap < 0.35:
                return {
                    "check": "not_verified", "doi": found.lower(),
                    "url": message.get("URL") or "https://doi.org/" + found,
                    "metadata": verified,
                    "error": "Le titre Crossref ne correspond pas suffisamment au nom du document.",
                }
        return {
            "check": "verified", "doi": found.lower(),
            "url": message.get("URL") or "https://doi.org/" + found,
            "metadata": verified,
        }
    except Exception as error:
        return {
            "check": "not_verified", "doi": found,
            "url": "https://doi.org/" + found, "metadata": {},
            "error": str(error)[:200],
        }


URL = re.compile(r"https?://[^\s<>\"']+", re.I)
PAREN_AUTHOR_YEAR = re.compile(r"\(([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+(?:\s+(?:et|&|and)\s+[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.-]+)?(?:\s+et\s+al\.)?)\s*,\s*((?:19|20)\d{2}[a-z]?)\)")
NARRATIVE_AUTHOR_YEAR = re.compile(r"\b([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’.-]{2,}(?:\s+et\s+al\.)?)\s*\(((?:19|20)\d{2}[a-z]?)\)")


def linked_references(pages):
    items, seen = [], set()
    for page in pages:
        text = page.get("text", "")
        matches = []
        for match in DOI.finditer(text):
            doi = match.group(0).rstrip(".,;:)]}")
            matches.append((match.start(), match.end(), "doi", doi, "https://doi.org/" + doi))
        for match in URL.finditer(text):
            url = match.group(0).rstrip(".,;:)]}")
            matches.append((match.start(), match.end(), "url", url, url))
        for pattern in (PAREN_AUTHOR_YEAR, NARRATIVE_AUTHOR_YEAR):
            for match in pattern.finditer(text):
                label = (match.group(1) + ", " + match.group(2)).strip()
                matches.append((match.start(), match.end(), "author_year", label, ""))
        for start, end, kind, value, target in matches:
            key = (kind, norm(value))
            if key in seen:
                continue
            seen.add(key)
            left, right = max(0, start - 170), min(len(text), end + 230)
            passage = re.sub(r"\s+", " ", text[left:right]).strip()
            items.append({"id":"reference-" + str(len(items)+1), "type":kind, "value":value, "url":target, "page":page.get("page"), "passage":passage, "status":"DETECTED_EXACT", "interpretation_status":"UNVERIFIED"})
            if len(items) >= 80:
                return items
    return items


def page_selection(pages):
    # Les pages de references ne portent aucun argument : les ecarter evite que
    # le modele y preleve des citations, ce qui arrivait.
    pages = [p for p in pages if not is_reference_page(p.get("text"))] or pages
    if len(pages) <= 40:
        return pages
    ranked = []
    for page in pages[3:]:
        text = norm(page["text"])
        ranked.append((sum(text.count(norm(term)) for term in TERMS), page))
    chosen = pages[:3] + [item[1] for item in sorted(ranked, key=lambda item: item[0], reverse=True)[:37]]
    return sorted({p["page"]: p for p in chosen}.values(), key=lambda p: p["page"] or 0)


def minimum_passage_count(pages):
    useful_characters = sum(
        len(page.get("text", ""))
        for page in pages
        if not is_reference_page(page.get("text", ""))
    )
    return min(12, max(3, useful_characters // 2500))


def analyze(path, pages, identity):
    if os.getenv("AIOS_REPORT_DRY_RUN") == "1":
        return {}
    try:
        thesis = MAP.read_text(encoding="utf-8", errors="replace")[:9000]
    except OSError:
        thesis = ""
    # On remplit le budget reel du contexte, page entiere par page entiere,
    # au lieu de tronquer chaque page a une longueur fixe.
    chunks, used = [], 0
    for page in page_selection(pages):
        body = page["text"]
        if used + len(body) > EXCERPT_BUDGET:
            body = body[: max(0, EXCERPT_BUDGET - used)]
        if not body:
            break
        chunks.append("[PAGE " + str(page["page"] or "sans pagination") + "]\n" + body)
        used += len(body)
    excerpts = "\n\n".join(chunks)
    minimum_passages = minimum_passage_count(pages)
    prompt = (
        "Analyse ce document pour la V4 active d'une thèse en sociologie sur l'école "
        "primaire à l'épreuve de l'IA générative. Le projet étudie distinctement les "
        "usages, détournements et refus des enseignants, des parents et des élèves. "
        "Ne réduis jamais sa portée aux seuls professeurs des écoles. Le pourcentage "
        "est une INFERENCE de "
        "pertinence, jamais une preuve. N'invente ni source, ni page, ni citation. "
        "Les citations doivent être copiées mot pour mot. Retourne uniquement du JSON "
        "avec summary, usefulness_percent, utility_reasons, methodology, concepts, "
        "thesis_uses, passages (page, quote, category, relevance), limitations. "
        "methodology décrit uniquement la méthode réellement employée dans le document; "
        "renvoie [] si aucune méthode n'est explicitement identifiable. "
        "Limites strictes : résumé 120 mots, 5 éléments maximum par liste. "
        "Pour les passages : relève TOUS les extraits qui portent un argument, "
        "une donnée ou une définition utile. Vise au moins " + str(minimum_passages) +
        " passages distincts lorsque le document en contient réellement autant, "
        "sans répétition ni remplissage, jusqu'à 20, de 180 à 700 caractères "
        "chacun, en phrases complètes. N'extrais jamais de la bibliographie, "
        "d'un en-tête ou d'une liste de références.\n\n"
        "CARTE DE THESE:\n" + thesis + "\n\nIDENTITE:\n"
        + json.dumps(identity, ensure_ascii=False) + "\n\nDOCUMENT: " + path.name
        + "\n\nEXTRAITS:\n" + excerpts
    )
    payload = json.dumps({
        "model": MODEL, "stream": False, "format": "json",
        "think": False,
        "keep_alive": KEEP_ALIVE,
        # num_ctx : le prompt (carte de these + extraits) atteignait ~20 000
        # tokens pour une fenetre de 8 192. Ollama tronquait, le modele ne
        # voyait qu'une fraction du document, son analyse echouait et le repli
        # par mots-cles prenait la main -- 72 % des passages du corpus.
        # num_predict : 20 passages de 700 caracteres font un JSON de ~4 000
        # tokens ; a 2 600 la sortie etait coupee, donc illisible.
        # keep_alive : a 0 le modele etait decharge apres chaque document, soit
        # un rechargement complet par fichier sur un lot de 137.
        "options": {"temperature": 0.1, "seed": 42, "num_predict": NUM_PREDICT, "num_ctx": NUM_CTX},
        "messages": [
            {"role": "system", "content": "Analyse documentaire rigoureuse. Le consensus de modèles n'est jamais une preuve."},
            {"role": "user", "content": prompt},
        ],
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        OLLAMA, data=payload, method="POST", headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(request, timeout=210) as response:
            content = json.loads(response.read().decode("utf-8"))["message"]["content"]
        value = json.loads(content)
        if not isinstance(value, dict):
            return {}
        expected = {
            "summary", "usefulness_percent", "utility_reasons", "methodology",
            "concepts", "thesis_uses", "passages", "limitations",
        }
        # Some local models wrap the requested object in a single key such as
        # "analysis" or "document_analysis", even with JSON mode enabled.
        if not expected.intersection(value):
            candidates, queue = [], [value]
            while queue:
                item = queue.pop(0)
                if isinstance(item, dict):
                    candidates.append(item)
                    queue.extend(item.values())
                elif isinstance(item, list):
                    queue.extend(item)
                elif isinstance(item, str):
                    candidate = item.strip()
                    if candidate.startswith("```"):
                        candidate = re.sub(r"^```(?:json)?\\s*|\\s*```$", "", candidate, flags=re.I)
                    if candidate.startswith("{"):
                        try:
                            queue.append(json.loads(candidate))
                        except Exception:
                            pass
            ranked = sorted(candidates, key=lambda item: len(expected.intersection(item)), reverse=True)
            if ranked and expected.intersection(ranked[0]):
                value = ranked[0]
        write_log("MODEL_FIELDS " + path.name + ": " + ",".join(sorted(value.keys())))
        return value
    except Exception as error:
        write_log("MODEL_FALLBACK " + path.name + ": " + str(error))
        return {}


def passages(candidates, pages, minimum_count=0, concepts=None):
    by_page = {p["page"]: p["text"] for p in pages}
    concept_terms = [norm(item) for item in (concepts or []) if len(norm(item)) >= 4]
    output, seen = [], set()
    for candidate in candidates or []:
        if not isinstance(candidate, dict):
            continue
        try:
            page = int(candidate.get("page")) if candidate.get("page") is not None else None
        except Exception:
            page = None
        quote = re.sub(r"\s+", " ", str(candidate.get("quote") or "")).strip()
        source = by_page.get(page, "") if page is not None else " ".join(by_page.values())
        key = (page, norm(quote))
        # Seuil d'acceptation volontairement plus bas que la consigne donnee au
        # modele (180-700). Mesure du 8 octobre : 68 % des citations produites
        # par le modele faisaient moins de 180 caracteres, parce que le prompt
        # exigeait « 300 caracteres maximum ». C'est la consigne qui pilote la
        # longueur ; ce garde-fou ne doit bloquer que les bribes, sans rejeter
        # une citation courte mais substantielle.
        if len(quote) >= 120 and norm_match(quote) in norm_match(source) and key not in seen:
            seen.add(key)
            output.append({
                "id": "passage-" + str(len(output) + 1), "page": page,
                "quote": quote[:1100], "category": candidate.get("category") or "context",
                "relevance": str(candidate.get("relevance") or "Pertinence à examiner.")[:700],
                "passage_status": "VERIFIED", "verification_level": "VERIFIED_ROBOT",
                "paragraph": max(1, norm(source).find(norm(quote)) // 900 + 1) if quote and source else None,
                "paragraph_locator_type": "automatic_text_block", "relevance_status": "INFERENCE",
                "selection_method": "model_exact",
            })
    ranked = []
    for page in pages:
        if is_reference_page(page["text"]):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", page["text"]):
            if 120 <= len(sentence) <= 1100 and re.match(r'^[\u00abA-ZÀ-Ü0-9"]', sentence.strip()):
                normalized_sentence = norm(sentence)
                thesis_score = sum(norm(term) in normalized_sentence for term in TERMS)
                concept_score = sum(term in normalized_sentence for term in concept_terms)
                score = thesis_score + 3 * concept_score
                if score:
                    ranked.append((score, page["page"], sentence))
    target = max(1, int(minimum_count or 0))
    for _, page, sentence in sorted(ranked, reverse=True):
        if len(output) >= max(target, 1):
            break
        sentence_key = norm_match(sentence)
        if not sentence_key or any(
            sentence_key in norm_match(item.get("quote", ""))
            or norm_match(item.get("quote", "")) in sentence_key
            for item in output
        ):
            continue
        output.append({
            "id": "passage-" + str(len(output) + 1), "page": page,
            "quote": sentence, "category": "context_exact_supplement",
            "relevance": "Passage exact complémentaire repéré par critères documentaires; intérêt doctoral à valider.",
            "passage_status": "VERIFIED", "verification_level": "VERIFIED_ROBOT",
            "paragraph": None, "paragraph_locator_type": "automatic_sentence",
            "relevance_status": "INFERENCE", "selection_method": "deterministic_supplement",
        })
    return output[:30]


def fallback_summary(pages):
    text = " ".join(page["text"] for page in pages[:3])
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 45]
    return " ".join(sentences[:5])[:1800] or "Résumé automatique indisponible."


def clean_excerpt(text):
    text = re.sub(r"(?<=[a-zà-öø-ÿ])(?=[A-ZÀ-ÖØ-Þ])", " ", text)
    text = re.sub(r"(?<=[.,;:!?])(?=\S)", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def sanitize_analysis_lists(analysis):
    """Nettoie les listes du modèle et écarte les bribes de sortie tronquées."""
    rules = {
        "utility_reasons": (18, 3),
        "methodology": (18, 3),
        "concepts": (3, 1),
        "thesis_uses": (18, 3),
        "limitations": (12, 2),
    }
    for field, (minimum_chars, minimum_words) in rules.items():
        raw = analysis.get(field, [])
        if isinstance(raw, str):
            raw = [raw]
        if not isinstance(raw, list):
            raw = []
        cleaned = []
        for item in raw:
            if not isinstance(item, (str, int, float)):
                continue
            value = clean_excerpt(str(item)).strip().lstrip("-*").strip()
            if len(value) < minimum_chars or len(value.split()) < minimum_words:
                continue
            if value not in cleaned:
                cleaned.append(value)
        analysis[field] = cleaned
    return analysis


def deterministic_analysis(pages):
    raw = "\n".join(page["text"] for page in pages)
    normalized = norm(raw)
    abstract = ""
    match = re.search(r"Cet article\s+(.+?)(?=This paper|Mots[- ]clés|Texte intégral)", raw, flags=re.I | re.S)
    if match:
        abstract = "Cet article " + match.group(1)
    if abstract:
        cleaned = clean_excerpt(abstract)
        sentences = [item.strip() for item in re.split(r"(?<=[.!?])\s+", cleaned) if item.strip()]
        summary = " ".join(sentences[:3])[:1400]
    else:
        summary = fallback_summary(pages)
    methodology, concepts, uses, reasons = [], [], [], []
    if all(term in normalized for term in ("observation", "entretien", "questionnaire")):
        methodology.append("Articulation de l’observation directe, des entretiens et des questionnaires dans un dispositif d’enquête mixte.")
        uses.append("Éclairer la triangulation des observations, entretiens et questionnaires dans l’enquête sur les usages enseignants de l’IA.")
    if "thematis" in normalized or "categoris" in normalized:
        methodology.append("Transcription, thématisation et catégorisation des entretiens, puis confrontation aux données quantitatives.")
    if "correlation" in normalized or "statistique" in normalized:
        methodology.append("Rapprochement des matériaux qualitatifs avec les mesures et corrélations statistiques.")
    if "construction de l objet" in normalized or "construire l objet" in normalized:
        concepts.append("Construction de l’objet")
        uses.append("Appuyer une réflexion méthodologique sur la construction de l’objet plutôt que traiter les outils comme de simples techniques.")
    if "ideal typ" in normalized:
        concepts.append("Idéal-type")
        uses.append("Inspirer une typologie empirique des formes d’appropriation, d’hésitation ou de résistance des enseignants face à l’IA.")
    if "raisonnement sociologique" in normalized:
        concepts.append("Raisonnement sociologique")
    if "systeme probatoire" in normalized or "empiriquement fonde" in normalized:
        concepts.append("Système probatoire et interprétation empiriquement fondée")
        uses.append("Renforcer la distinction entre données, interprétations sociologiques et affirmations non étayées dans la thèse.")
    direct = ("intelligence artificielle" in normalized or " ia generative" in normalized) and "enseign" in normalized
    if direct:
        reasons.append("Le document traite directement de l’IA et du travail enseignant.")
    else:
        reasons.append("Pertinence indirecte : le document ne porte pas directement sur l’IA générative à l’école, mais apporte un cadre méthodologique et épistémologique transférable.")
    if methodology:
        reasons.append("Les méthodes d’enquête décrites sont mobilisables pour le protocole doctoral.")
    if concepts:
        reasons.append("Plusieurs notions peuvent soutenir la justification de l’analyse sociologique et de la construction des catégories.")
    score = min(85, 35 + (20 if methodology else 0) + (10 if concepts else 0) + (20 if direct else 0))
    return {
        "summary": summary,
        "usefulness_percent": score,
        "utility_reasons": reasons,
        "methodology": methodology,
        "concepts": concepts,
        "thesis_uses": uses,
        "limitations": ["Pertinence et usages proposés automatiquement : validation du chercheur requise."],
    }


def infer_thesis_links(analysis, pages):
    """Propose des liens auditables vers la problématique et H1-H4, sans les transformer en preuves."""
    page_text = "\n".join(page.get("text", "") for page in pages)
    analytical_text = json.dumps({
        "summary": analysis.get("summary", ""),
        "concepts": analysis.get("concepts", []),
        "methodology": analysis.get("methodology", []),
        "thesis_uses": analysis.get("thesis_uses", []),
    }, ensure_ascii=False)
    searchable = norm(page_text[:180000] + "\n" + analytical_text)
    ranked = []
    for hypothesis, definition in HYPOTHESIS_TERMS.items():
        matches = [term for term in definition["terms"] if norm(term) in searchable]
        if matches:
            ranked.append({
                "hypothesis": hypothesis,
                "label": definition["label"],
                "status": "INFERENCE",
                "score": len(matches),
                "reason": "Indices textuels repérés : " + ", ".join(matches[:6]) + ".",
            })
    ranked.sort(key=lambda item: (-item["score"], item["hypothesis"]))
    links = ranked[:4]
    if links:
        labels = ", ".join(item["hypothesis"] for item in links)
        problematic = {
            "status": "INFERENCE",
            "text": "Ce document peut éclairer l'étude de l'école primaire comme espace social traversé par les usages, détournements et refus de l'IA générative chez les enseignants, les parents et les élèves, notamment via " + labels + ".",
        }
    else:
        problematic = {
            "status": "UNVERIFIED",
            "text": "Aucun lien suffisamment explicite avec la problématique n’a été repéré automatiquement.",
        }
    return links, problematic


def markdown(report):
    source, identity, relevance = report["source"], report["source_identity"], report["thesis_relevance"]
    lines = [
        "# Rapport documentaire — " + source["name"], "",
        "- **Statut du rapport :** " + report["status"],
        "- **Rôle :** " + ("Document de travail" if source["document_role"] == "working_document" else "Source à analyser"),
        "- **SHA-256 :** " + source["sha256"],
        "- **DOI :** " + (identity["doi"] or "non disponible"),
        "- **Identité de source :** " + identity["status"],
        "- **Pertinence pour la thèse :** " + str(relevance["usefulness_percent"]) + " % — INFERENCE",
        "", "## Résumé", "", report["summary"]["text"],
    ]
    for title, key in (
        ("Utilité pour la thèse", "reasons"), ("Méthodologie", "methodology"),
        ("Concepts", "concepts"), ("Éléments mobilisables", "thesis_uses"),
    ):
        lines += ["", "## " + title, ""]
        lines += ["- " + str(item) for item in relevance[key]] or ["- Aucun élément suffisamment établi."]
    lines += ["", "## Passages contrôlés", ""]
    for item in report["evidence_passages"]:
        locator = "page " + str(item["page"]) if item["page"] else "sans pagination"
        lines += ["### " + item["id"] + " — " + locator, "", "> " + item["quote"], "",
                  "Pertinence proposée (INFERENCE) : " + item["relevance"], ""]
    lines += ["## Limites", ""] + ["- " + item for item in report["missing_information"]]
    lines += ["", "L'identité bibliographique vérifiée ne valide pas automatiquement toutes les affirmations. "
              "Les interprétations et l'utilité doctorale restent des inférences à valider.", ""]
    return "\n".join(lines)


def main(meta_argument):
    meta_path = Path(meta_argument).resolve()
    if not any(meta_path.is_relative_to(root) for root in (INTAKE, QUEUE)):
        raise RuntimeError("métadonnées hors dépôt autorisé")
    if not meta_path.name.endswith(".meta.json"):
        raise RuntimeError("métadonnées attendues")
    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    source = Path(metadata.get("source_path") or str(meta_path)[:-10]).resolve()
    if not any(source.is_relative_to(root) for root in SOURCE_ROOTS):
        raise RuntimeError("source hors bibliothèque autorisée")
    if SENSITIVE_PARTS.intersection(part.lower() for part in source.parts):
        raise RuntimeError("source sensible exclue")
    if not source.is_file():
        raise RuntimeError("source absente")
    lock = Path(str(meta_path) + ".report.lock")
    # Récupération limitée au verrou orphelin de ce document après 20 minutes.
    if lock.exists():
        try:
            age_seconds = dt.datetime.now().timestamp() - lock.stat().st_mtime
            if age_seconds > 20 * 60:
                lock.unlink()
                write_log("STALE_LOCK_RECOVERED " + source.name)
        except OSError:
            pass
    try:
        descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.close(descriptor)
    except FileExistsError:
        return 0
    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    metadata.update({"report_processing": "RUNNING", "processing_started_at": dt.datetime.now().astimezone().isoformat(timespec="seconds")})
    meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        page_data, embedded = extract(source)
        # Recalculer systématiquement l'empreinte du fichier courant. Une valeur
        # conservée dans la métadonnée décrit une version antérieure et ne doit
        # jamais devenir la preuve de la version effectivement analysée.
        digest = file_hash(source)
        document_role = role(source, metadata, page_data)
        identity = crossref(page_data, source)
        if document_role == "working_document":
            identity = {
                "check": "not_applicable",
                "doi": "",
                "url": "",
                "metadata": {},
                "referenced_doi": identity.get("doi", ""),
                "referenced_metadata": identity.get("metadata", {}),
            }
        document_kind = precise_document_type(source, page_data, identity, document_role)
        analysis = sanitize_analysis_lists(analyze(source, page_data, identity))
        deterministic = deterministic_analysis(page_data)
        for field in ("summary", "usefulness_percent", "utility_reasons", "methodology", "concepts", "thesis_uses", "limitations"):
            if not analysis.get(field):
                analysis[field] = deterministic[field]
        exact = passages(
            analysis.get("passages"), page_data, minimum_passage_count(page_data),
            analysis.get("concepts", []),
        )
        internal_references = linked_references(page_data)
        hypothesis_links, problematic_link = infer_thesis_links(analysis, page_data)
        try:
            score = max(0, min(100, int(round(float(analysis.get("usefulness_percent", 0))))))
        except Exception:
            score = 0
        if not analysis and page_data:
            joined = norm(" ".join(item["text"] for item in page_data))
            score = min(85, 15 + 5 * sum(norm(term) in joined for term in TERMS))
        extracted = any(item["text"] for item in page_data)
        report_status = "PARTIAL" if extracted else "UNVERIFIED"
        identity_status = "UNVERIFIED" if document_role == "working_document" else ("VERIFIED" if identity["check"] == "verified" else ("PARTIAL" if identity["doi"] or embedded else "UNVERIFIED"))
        now = dt.datetime.now().astimezone()
        report_id = safe_name(source.stem) + "-" + digest[:12]
        folder = REPORTS / metadata.get("project", "personnel") / str(now.year)
        folder.mkdir(parents=True, exist_ok=True)
        json_path, md_path = folder / (report_id + ".json"), folder / (report_id + ".md")
        preserved_human = None
        if json_path.exists():
            try:
                previous = json.loads(json_path.read_text(encoding="utf-8"))
                previous_human = previous.get("human_verification") or {}
                if (previous.get("source") or {}).get("sha256") == digest and previous_human.get("status") == "VERIFIED_HUMAN":
                    old_passages = {item.get("id"): item for item in previous.get("evidence_passages") or []}
                    approved = [old_passages[item] for item in previous_human.get("confirmed_passage_ids") or [] if item in old_passages]
                    confirmed = [item.get("id") for item in exact if any(old.get("page") == item.get("page") and norm(old.get("quote")) == norm(item.get("quote")) for old in approved)]
                    if confirmed:
                        preserved_human = {**previous_human, "confirmed_passage_ids": confirmed, "preserved_during_reanalysis": True}
            except Exception as error:
                write_log("HUMAN_VERIFICATION_PRESERVE_SKIPPED " + source.name + ": " + str(error))
        missing = [str(item) for item in analysis.get("limitations", [])]
        if identity["check"] != "verified":
            missing.append("Identité bibliographique ou DOI non vérifié automatiquement.")
        if not exact:
            missing.append("Aucun passage exact pertinent sélectionné.")
        missing.append("Validation humaine requise avant réutilisation dans le manuscrit.")
        report = {
            "schema_version": "4.0", "report_id": report_id,
            "generated_at": now.isoformat(timespec="seconds"), "status": report_status,
            "status_explanation": "PARTIAL : source et passages contrôlés, mais interprétations et mobilisation doctorale à valider." if report_status == "PARTIAL" else "UNVERIFIED : extraction insuffisante.",
            "source": {"name": source.name, "path": str(source), "sha256": digest,
                       "source_type": metadata.get("source_type", "user_upload"),
                       "document_role": document_role, "document_type": document_kind,
                       "pages": len(page_data) if source.suffix.lower() == ".pdf" else None,
                       "embedded_metadata": embedded},
            "source_identity": {"status": identity_status, "doi": identity["doi"],
                                "url": identity["url"], "verified_metadata": identity["metadata"],
                                "checks": {"file_hash": "verified",
                                           "text_extraction": "verified" if extracted else "not_verified",
                                           "doi": identity["check"], "bibliographic_metadata": identity["check"],
                                           "claim_support": "not_assessed_globally"}},
            "summary": {"status": "INFERENCE", "text": str(analysis.get("summary") or fallback_summary(page_data))},
            "thesis_relevance": {"status": "INFERENCE", "usefulness_percent": score,
                                 "reasons": [str(x) for x in analysis.get("utility_reasons", [])][:6],
                                 "methodology": [str(x) for x in analysis.get("methodology", [])][:10],
                                 "concepts": [str(x) for x in analysis.get("concepts", [])][:10],
                                 "thesis_uses": [str(x) for x in analysis.get("thesis_uses", [])][:10],
                                 "hypothesis_links": hypothesis_links,
                                 "problematic_link": problematic_link},
            "evidence_passages": exact, "internal_references": internal_references, "model_consensus_used_as_evidence": False,
            "verification_level": "VERIFIED_HUMAN" if preserved_human else ("VERIFIED_ROBOT" if extracted and exact else "UNVERIFIED"),
            "robot_verification": {"status": "VERIFIED_ROBOT" if extracted and exact else "UNVERIFIED", "verified_at": now.isoformat(timespec="seconds"), "scope": "empreinte du fichier, extraction textuelle et correspondance exacte des passages uniquement", "checks": {"sha256": True, "text_extracted": extracted, "exact_passages": len(exact), "pages_available": len(page_data)}},
            "human_verification": preserved_human or {"status": "AWAITING_HUMAN", "confirmed_passage_ids": []},
            "human_validation_required": True,
            "missing_information": list(dict.fromkeys(missing)),
        }
        report = apply_bilingual_content(report, logger=write_log)
        # Restaurer les champs de preuve non linguistiques après traduction.
        report["verification_level"] = "VERIFIED_HUMAN" if preserved_human else ("VERIFIED_ROBOT" if extracted and exact else "UNVERIFIED")
        report["robot_verification"] = {"status": report["verification_level"], "verified_at": now.isoformat(timespec="seconds"), "scope": "empreinte du fichier, extraction textuelle et correspondance exacte des passages uniquement", "checks": {"sha256": True, "text_extracted": extracted, "exact_passages": len(exact), "pages_available": len(page_data)}}
        report.setdefault("human_verification", {"status": "AWAITING_HUMAN", "confirmed_passage_ids": []})
        json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        md_path.write_text(markdown_bilingual(report), encoding="utf-8")
        metadata.update({"sha256": digest, "document_role": document_role, "document_type": document_kind,
                         "status": "UNVERIFIED" if document_role == "working_document" else report_status,
                         "source_identity_status": identity_status, "report_status": report_status,
                         "report_processing": "COMPLETE", "report_id": report_id,
                         "report_schema_version": "4.0",
                         "verification_level": report["verification_level"],
                         "report_json": str(json_path), "report_markdown": str(md_path),
                         "usefulness_percent": score, "processed_at": now.isoformat(timespec="seconds")})
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        write_log("COMPLETE " + source.name + " " + report_id)
        print(json.dumps({"report": str(json_path), "status": report_status,
                          "role": document_role, "usefulness_percent": score}, ensure_ascii=False))
        return 0
    except Exception as error:
        metadata = json.loads(meta_path.read_text(encoding="utf-8"))
        metadata.update({"report_processing": "ERROR", "report_status": "UNVERIFIED",
                         "report_next_retry_at": (dt.datetime.now().astimezone() + dt.timedelta(hours=24)).isoformat(timespec="seconds"),
                         "report_error": str(error)[:700],
                         "processed_at": dt.datetime.now().astimezone().isoformat(timespec="seconds")})
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
        write_log("ERROR " + source.name + ": " + str(error))
        raise
    finally:
        lock.unlink(missing_ok=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: document-report-worker.py <metadata>")
    raise SystemExit(main(sys.argv[1]))

