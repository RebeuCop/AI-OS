import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

# --- 1. Nouvelle fonction de detection, inseree juste avant def passages(...) ---
ANCHOR_1 = "def passages(candidates, pages, minimum_count=0, concepts=None):\n"
if content.count(ANCHOR_1) != 1:
    print('ANCHOR_1_COUNT_WRONG', content.count(ANCHOR_1)); sys.exit(1)

DETECTION_FUNCTION = '''ROMAN_NUMERAL_RE = re.compile(r"^[ivxlcdm]{1,8}$", re.I)
ROMAN_VALUES = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}


def roman_to_int(token):
    token = token.lower()
    total, previous = 0, 0
    for char in reversed(token):
        value = ROMAN_VALUES.get(char, 0)
        if value < previous:
            total -= value
        else:
            total += value
            previous = value
    return total


def page_number_candidates(text):
    """Cherche un numero de page imprime (arabe) dans les ~80 premiers et
    ~80 derniers caracteres du texte extrait (zone habituelle d'un en-tete
    ou pied de page). Renvoie une liste de (type, valeur)."""
    zones = (text[:80], text[-80:]) if text else ()
    found = []
    for zone in zones:
        for token in zone.split():
            cleaned = token.strip(".,-–—[]()«»")
            if cleaned.isdigit() and 1 <= len(cleaned) <= 4:
                found.append(("arabic", int(cleaned)))
            elif ROMAN_NUMERAL_RE.match(cleaned) and 1 <= len(cleaned) <= 8:
                value = roman_to_int(cleaned)
                if 1 <= value <= 200:
                    found.append(("roman", value))
    return found


def detect_printed_page_numbers(pages):
    """Tente de faire correspondre l'index de page du fichier PDF (1 = premiere
    page du fichier, tel qu'extrait par pypdf/docling) au numero de page
    REELLEMENT IMPRIME sur la page (celui qu'on cite en APA, ex. "p. 42").
    Les deux peuvent diverger des qu'un document a une page de garde, un
    resume ou une table des matieres non numerotee avant le debut du corps
    du texte.

    Methode : modele a decalage constant. On cherche un entier k tel que, pour
    un maximum de pages, un numero arabe egal a (index_fichier + k) soit
    effectivement detecte en en-tete/pied de page. Volontairement conservateur :
    si aucun decalage ne couvre une part suffisante des pages avec un numero
    detecte, on renvoie un mapping vide plutot que de risquer une fausse
    correspondance - mieux vaut un numero de page absent qu'un numero errone
    dans une these.
    """
    ordered = sorted((p for p in pages if p.get("page") is not None), key=lambda p: p["page"])
    if len(ordered) < 3:
        return {}, {"method": "none", "confidence": "none", "reason": "moins de 3 pages indexees"}

    per_page = {p["page"]: page_number_candidates(p["text"]) for p in ordered}
    pages_with_candidates = sum(1 for candidates in per_page.values() if candidates)
    if pages_with_candidates == 0:
        return {}, {"method": "none", "confidence": "none", "reason": "aucun numero imprime detecte"}

    best_offset, best_support = None, 0
    for offset in range(-5, 21):
        support = 0
        for file_index, candidates in per_page.items():
            target = file_index + offset
            if target >= 1 and any(kind == "arabic" and value == target for kind, value in candidates):
                support += 1
        if support > best_support:
            best_support, best_offset = support, offset

    threshold = max(3, int(pages_with_candidates * 0.5))
    if best_offset is None or best_support < threshold:
        return {}, {
            "method": "none", "confidence": "none",
            "reason": "aucun decalage constant suffisamment corrobore",
            "pages_with_candidates": pages_with_candidates, "best_support": best_support,
        }

    mapping = {file_index: file_index + best_offset for file_index in per_page}
    confidence = "high" if best_support >= pages_with_candidates * 0.8 else "medium"
    return mapping, {
        "method": "constant_offset", "offset": best_offset, "confidence": confidence,
        "support_pages": best_support, "pages_with_candidates": pages_with_candidates,
        "total_pages": len(ordered),
    }


def passages(candidates, pages, minimum_count=0, concepts=None, printed_page_map=None):
'''

content = content.replace(ANCHOR_1, DETECTION_FUNCTION, 1)

# --- 2. by_page toujours la meme ligne, mais on ajoute la lecture de printed_page_map juste apres ---
ANCHOR_2 = '    by_page = {p["page"]: p["text"] for p in pages}\n'
if content.count(ANCHOR_2) != 1:
    print('ANCHOR_2_COUNT_WRONG', content.count(ANCHOR_2)); sys.exit(1)
content = content.replace(
    ANCHOR_2,
    ANCHOR_2 + "    printed_page_map = printed_page_map or {}\n",
    1,
)

# --- 3. Attacher printed_page sur les deux blocs qui construisent un passage ---
ANCHOR_3A = '''            output.append({
                "id": "passage-" + str(len(output) + 1), "page": page,
                "quote": quote[:1100], "category": candidate.get("category") or "context",'''
REPLACEMENT_3A = '''            output.append({
                "id": "passage-" + str(len(output) + 1), "page": page,
                "printed_page": printed_page_map.get(page) if page is not None else None,
                "quote": quote[:1100], "category": candidate.get("category") or "context",'''
if content.count(ANCHOR_3A) != 1:
    print('ANCHOR_3A_COUNT_WRONG', content.count(ANCHOR_3A)); sys.exit(1)
content = content.replace(ANCHOR_3A, REPLACEMENT_3A, 1)

ANCHOR_3B = '''        output.append({
            "id": "passage-" + str(len(output) + 1), "page": page,
            "quote": sentence, "category": "context_exact_supplement",'''
REPLACEMENT_3B = '''        output.append({
            "id": "passage-" + str(len(output) + 1), "page": page,
            "printed_page": printed_page_map.get(page) if page is not None else None,
            "quote": sentence, "category": "context_exact_supplement",'''
if content.count(ANCHOR_3B) != 1:
    print('ANCHOR_3B_COUNT_WRONG', content.count(ANCHOR_3B)); sys.exit(1)
content = content.replace(ANCHOR_3B, REPLACEMENT_3B, 1)

# --- 4. Appel de detection au bon endroit, avant exact = passages(...) ---
ANCHOR_4 = '''        exact = passages(
            analysis.get("passages"), page_data, minimum_passage_count(page_data),
            analysis.get("concepts", []),
        )'''
REPLACEMENT_4 = '''        printed_page_map, pagination_detection = detect_printed_page_numbers(page_data)
        exact = passages(
            analysis.get("passages"), page_data, minimum_passage_count(page_data),
            analysis.get("concepts", []), printed_page_map=printed_page_map,
        )'''
if content.count(ANCHOR_4) != 1:
    print('ANCHOR_4_COUNT_WRONG', content.count(ANCHOR_4)); sys.exit(1)
content = content.replace(ANCHOR_4, REPLACEMENT_4, 1)

# --- 5. Stocker le diagnostic dans le rapport (transparence) ---
ANCHOR_5 = '"evidence_passages": exact, "internal_references": internal_references,'
if content.count(ANCHOR_5) != 1:
    print('ANCHOR_5_COUNT_WRONG', content.count(ANCHOR_5)); sys.exit(1)
content = content.replace(
    ANCHOR_5,
    '"evidence_passages": exact, "internal_references": internal_references,\n'
    '            "pagination_detection": pagination_detection,',
    1,
)

# --- 6. Preferer printed_page dans le rendu markdown du locator de citation ---
ANCHOR_6 = '        locator = "page " + str(item["page"]) if item["page"] else "sans pagination"'
REPLACEMENT_6 = '''        if item.get("printed_page"):
            locator = "p. " + str(item["printed_page"])
        elif item.get("page"):
            locator = "page " + str(item["page"]) + " du fichier (numerotation imprimee non detectee, a verifier manuellement)"
        else:
            locator = "sans pagination"'''
if content.count(ANCHOR_6) != 1:
    print('ANCHOR_6_COUNT_WRONG', content.count(ANCHOR_6)); sys.exit(1)
content = content.replace(ANCHOR_6, REPLACEMENT_6, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')
