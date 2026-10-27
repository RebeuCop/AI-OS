"""Bilinguisation fidèle des rapports AIOS sans altérer les preuves documentaires."""
from __future__ import annotations

import json
import os
import re
import urllib.request
from pathlib import Path

DEFAULT_MODEL = os.getenv("AIOS_REPORT_TRANSLATION_MODEL", os.getenv("AIOS_REPORT_MODEL", "gemma3:12b-it-q8_0"))
DEFAULT_OLLAMA = os.getenv("AIOS_OLLAMA_CHAT", "http://127.0.0.1:11434/api/chat")
DEFAULT_NUM_GPU = int(os.getenv("AIOS_REPORT_NUM_GPU", "-1"))


def _items(value, limit=10):
    if value is None:
        return []
    if isinstance(value, str):
        value = [value]
    if not isinstance(value, list):
        return []
    cleaned = [str(item).strip() for item in value if str(item).strip()]
    if len(cleaned) > 3 and all(len(item) <= 2 for item in cleaned):
        cleaned = ["".join(cleaned)]
    return cleaned[:limit]


def _source_content(report):
    relevance = report.get("thesis_relevance") or {}
    return {
        "summary": str((report.get("summary") or {}).get("text") or ""),
        "reasons": _items(relevance.get("reasons"), 6),
        "methodology": _items(relevance.get("methodology"), 10),
        "concepts": _items(relevance.get("concepts"), 10),
        "thesis_uses": _items(relevance.get("thesis_uses"), 10),
        "limitations": _items(report.get("missing_information"), 12),
        "passages": [
            {
                "id": item.get("id"),
                "quote": item.get("quote"),
                "category": item.get("category"),
                "relevance": item.get("relevance"),
            }
            for item in report.get("evidence_passages") or []
        ],
    }


def _call_model(content, model=DEFAULT_MODEL, ollama=DEFAULT_OLLAMA):
    prompt = (
        "Create two faithful versions of this documentary report content: French (fr) and English (en). "
        "Do not add, infer, omit or correct any substantive claim, source, page, method or concept. "
        "Keep all list structures and passage IDs. For every passage translate category and relevance. "
        "Translate quote into quote_translation as a reading aid; it is not a verified quotation. "
        "Return JSON only, exactly as "
        "{fr:{summary,reasons,methodology,concepts,thesis_uses,limitations,passages},"
        "en:{summary,reasons,methodology,concepts,thesis_uses,limitations,passages}}. "
        "Each passage contains id, category, relevance, quote_translation.\n\nCONTENT:\n"
        + json.dumps(content, ensure_ascii=False)
    )
    payload = json.dumps({
        "model": model,
        "stream": False,
        "format": "json",
        "think": False,
        "keep_alive": 0,
        "options": {"temperature": 0.0, "num_predict": 3000, "num_ctx": 8192, "num_gpu": DEFAULT_NUM_GPU},
        "messages": [
            {"role": "system", "content": "Faithful French-English scientific translation. Never invent information."},
            {"role": "user", "content": prompt},
        ],
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(ollama, data=payload, method="POST", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        raw = json.loads(response.read().decode("utf-8"))["message"]["content"].strip()
    raw = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw, flags=re.I)
    value = json.loads(raw)
    if isinstance(value.get("translations"), dict):
        value = value["translations"]
    if not all(isinstance(value.get(language), dict) for language in ("fr", "en")):
        raise ValueError("réponse bilingue incomplète")
    return value



def _looks_french(text):
    value = " " + re.sub(r"[^a-zà-ÿ']+", " ", str(text or "").lower()) + " "
    fr = sum(value.count(" " + word + " ") for word in ("le", "la", "les", "des", "une", "dans", "pour", "avec", "qui", "que", "est", "sont", "par", "sur", "leur", "entre", "ne", "doit", "jamais", "être", "aux", "du"))
    en = sum(value.count(" " + word + " ") for word in ("the", "of", "and", "to", "in", "that", "is", "are", "for", "with", "this", "by", "from", "their"))
    accented = bool(re.search(r"[àâçéèêëîïôùûüÿœ]", value))
    return (fr >= 3 and fr > en * 1.35) or (accented and fr >= 2 and fr > en)


def _language_payload_text(item):
    values = [str(item.get("summary") or "")]
    for key in ("reasons", "methodology", "concepts", "thesis_uses", "limitations"):
        values.extend(str(value) for value in item.get(key) or [])
    return " ".join(values)


def _looks_english(text):
    value = " " + re.sub(r"[^a-z']+", " ", str(text or "").lower()) + " "
    en = sum(value.count(" " + word + " ") for word in ("the", "of", "and", "to", "in", "that", "is", "are", "for", "with", "this", "by", "from", "their", "teachers", "research"))
    fr = sum(value.count(" " + word + " ") for word in ("le", "la", "les", "des", "une", "dans", "pour", "avec", "qui", "que", "est", "sont", "par", "sur", "leur"))
    return en >= 3 and en > fr * 1.35


def _empty_language():
    return _normalize_language({})


def _call_single_language(content, language, model=DEFAULT_MODEL, ollama=DEFAULT_OLLAMA):
    target = "French" if language == "fr" else "English"
    prompt = (
        f"Translate every field of this documentary report faithfully into {target}. "
        "Never summarize, infer, add, omit or correct a substantive claim. Preserve list structure and passage IDs. "
        "For passages return id, translated category, translated relevance and quote_translation. "
        "Return JSON only with summary, reasons, methodology, concepts, thesis_uses, limitations and passages.\n\nCONTENT:\n"
        + json.dumps(content, ensure_ascii=False)
    )
    payload = json.dumps({
        "model": model, "stream": False, "format": "json", "think": False, "keep_alive": 0,
        "options": {"temperature": 0.0, "num_predict": 3500, "num_ctx": 8192, "num_gpu": DEFAULT_NUM_GPU},
        "messages": [
            {"role": "system", "content": f"Faithful scientific translation into {target}. Output exclusively in {target}. Never invent information."},
            {"role": "user", "content": prompt},
        ],
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(ollama, data=payload, method="POST", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        raw = json.loads(response.read().decode("utf-8"))["message"]["content"].strip()
    raw = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw, flags=re.I)
    value = json.loads(raw)
    if isinstance(value.get(language), dict):
        value = value[language]
    normalized = _normalize_language(value)
    sample = _language_payload_text(normalized)
    if not normalized["summary"]:
        raise ValueError(f"version {language} vide")
    if language == "fr" and not _looks_french(sample):
        raise ValueError("la version française n'est pas en français")
    if language == "en" and not _looks_english(sample):
        raise ValueError("la version anglaise n'est pas en anglais")
    return normalized

def _call_french_passage_batch(passages, model=DEFAULT_MODEL, ollama=DEFAULT_OLLAMA):
    prompt = (
        "Traduis intégralement en français chaque passage scientifique. "
        "N'omets aucune phrase, ne résume pas, n'explique pas, n'ajoute rien. "
        "Conserve nombres, noms propres, sigles, DOI et marqueurs. "
        "Retourne uniquement ce JSON : "
        '{"passages":[{"id":"...","traduction":"..."}]}.\n\nPASSAGES:\n'
        + json.dumps(passages, ensure_ascii=False)
    )
    chars = sum(len(str(item.get("quote") or "")) for item in passages)
    payload = json.dumps({
        "model": model, "stream": False, "format": "json", "think": False, "keep_alive": 0,
        "options": {"temperature": 0.0, "num_predict": min(6000, max(1200, int(chars / 2) + 600)), "num_ctx": 8192, "num_gpu": DEFAULT_NUM_GPU},
        "messages": [
            {"role": "system", "content": "Traduction scientifique fidèle vers le français. Aucune omission ni ajout."},
            {"role": "user", "content": prompt},
        ],
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(ollama, data=payload, method="POST", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=300) as response:
        raw = json.loads(response.read().decode("utf-8"))["message"]["content"].strip()
    raw = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw, flags=re.I)
    value = json.loads(raw)
    rows = value.get("passages") if isinstance(value, dict) else None
    if not isinstance(rows, list):
        raise ValueError("lot de traductions incomplet")
    return {
        str(row.get("id")): str(row.get("traduction") or row.get("translation") or "").strip()
        for row in rows if isinstance(row, dict) and row.get("id") and str(row.get("traduction") or row.get("translation") or "").strip()
    }


def _complete_french_passages(content, localized, model=DEFAULT_MODEL, ollama=DEFAULT_OLLAMA, logger=None):
    source = [item for item in content.get("passages") or [] if isinstance(item, dict) and item.get("id")]
    french = localized["fr"]["passages"]
    missing = []
    for passage in source:
        pid, quote = str(passage["id"]), str(passage.get("quote") or "").strip()
        row = french.setdefault(pid, {"category": "", "relevance": "", "quote_translation": ""})
        current = str(row.get("quote_translation") or "").strip()
        if _looks_french(quote):
            row["quote_translation"] = quote
        elif not current or current.casefold() == quote.casefold():
            missing.append({"id": pid, "quote": quote})
    failed = []
    for start in range(0, len(missing), 3):
        batch = missing[start:start + 3]
        try:
            translated = _call_french_passage_batch(batch, model=model, ollama=ollama)
        except Exception as batch_error:
            translated = {}
            if logger:
                logger("PASSAGE_TRANSLATION_BATCH_RETRY: " + str(batch_error))
            for item in batch:
                try:
                    translated.update(_call_french_passage_batch([item], model=model, ollama=ollama))
                except Exception as item_error:
                    failed.append(item["id"])
                    if logger:
                        logger("PASSAGE_TRANSLATION_UNAVAILABLE " + item["id"] + ": " + str(item_error))
        for item in batch:
            value = str(translated.get(item["id"]) or "").strip()
            if value and value.casefold() != item["quote"].casefold():
                french[item["id"]]["quote_translation"] = value
            elif item["id"] not in failed:
                failed.append(item["id"])
    complete = sum(bool(str(french.get(str(item["id"]), {}).get("quote_translation") or "").strip()) for item in source)
    return {"status": "COMPLETE" if complete == len(source) else "PARTIAL", "translated_or_french": complete, "total": len(source), "missing_ids": sorted(set(failed + [str(item["id"]) for item in source if not str(french.get(str(item["id"]), {}).get("quote_translation") or "").strip()]))}

def _normalize_language(item):
    passages = {}
    for passage in item.get("passages") or []:
        if isinstance(passage, dict) and passage.get("id"):
            passages[str(passage["id"])] = {
                "category": str(passage.get("category") or "").strip(),
                "relevance": str(passage.get("relevance") or "").strip(),
                "quote_translation": str(passage.get("quote_translation") or "").strip(),
            }
    return {
        "summary": str(item.get("summary") or "").strip(),
        "reasons": _items(item.get("reasons"), 6),
        "methodology": _items(item.get("methodology"), 10),
        "concepts": _items(item.get("concepts"), 10),
        "thesis_uses": _items(item.get("thesis_uses"), 10),
        "limitations": _items(item.get("limitations"), 12),
        "passages": passages,
    }


def apply_bilingual_content(report, model=DEFAULT_MODEL, ollama=DEFAULT_OLLAMA, logger=None):
    content = _source_content(report)
    try:
        if os.getenv("AIOS_REPORT_TRANSLATION_DRY_RUN") == "1":
            raise RuntimeError("mode de test sans traduction")
        value = _call_model(content, model=model, ollama=ollama)
        localized = {language: _normalize_language(value[language]) for language in ("fr", "en")}
        french_text = _language_payload_text(localized["fr"])
        english_text = _language_payload_text(localized["en"])
        if not localized["fr"]["summary"] or not localized["en"]["summary"]:
            raise ValueError("résumé bilingue incomplet")
        if not _looks_french(french_text):
            raise ValueError("version française invalide")
        if not _looks_english(english_text) or english_text.casefold() == french_text.casefold():
            raise ValueError("version anglaise invalide ou dupliquée")
        translation_status = "COMPLETE"
    except Exception as error:
        if logger:
            logger("BILINGUAL_REPAIR " + str(report.get("report_id") or "rapport") + ": " + str(error))
        fallback = _normalize_language(content)
        localized = {"fr": _empty_language(), "en": _empty_language()}
        try:
            localized["fr"] = _call_single_language(content, "fr", model=model, ollama=ollama)
        except Exception as french_error:
            if _looks_french(_language_payload_text(fallback)):
                localized["fr"] = fallback
            if logger:
                logger("FRENCH_VERSION_UNAVAILABLE: " + str(french_error))
        try:
            localized["en"] = _call_single_language(content, "en", model=model, ollama=ollama)
        except Exception as english_error:
            if logger:
                logger("ENGLISH_VERSION_UNAVAILABLE: " + str(english_error))
        translation_status = "COMPLETE" if localized["fr"]["summary"] and localized["en"]["summary"] else "PARTIAL"

    passage_coverage = _complete_french_passages(content, localized, model=model, ollama=ollama, logger=logger)

    report["schema_version"] = "2.0"
    report["languages"] = ["fr", "en"]
    report["translation_status"] = translation_status
    report["bilingual_content"] = localized
    report["passage_translation"] = passage_coverage
    report.setdefault("summary", {})["text"] = localized["fr"]["summary"]
    report.setdefault("thesis_relevance", {})["reasons"] = localized["fr"]["reasons"]
    report["thesis_relevance"]["methodology"] = localized["fr"]["methodology"]
    report["thesis_relevance"]["concepts"] = localized["fr"]["concepts"]
    report["thesis_relevance"]["thesis_uses"] = localized["fr"]["thesis_uses"]
    report["missing_information"] = localized["fr"]["limitations"]

    for passage in report.get("evidence_passages") or []:
        passage_id = str(passage.get("id") or "")
        passage["localized"] = {
            language: localized[language]["passages"].get(passage_id, {})
            for language in ("fr", "en")
        }
        french_translation = str(passage["localized"].get("fr", {}).get("quote_translation") or "").strip()
        passage["translation_status"] = "COMPLETE" if french_translation else "UNAVAILABLE"
        passage["translation_citable"] = False
    return report


def markdown_bilingual(report):
    source = report["source"]
    identity = report["source_identity"]
    relevance = report["thesis_relevance"]
    role = "Document de travail" if source.get("document_role") == "working_document" else "Source à analyser"
    lines = [
        "# Rapport documentaire bilingue — " + source["name"], "",
        "- **Statut du rapport :** " + str(report["status"]),
        "- **Statut des traductions :** " + str(report.get("translation_status", "UNVERIFIED")),
        "- **Rôle :** " + role,
        "- **SHA-256 :** " + str(source["sha256"]),
        "- **DOI :** " + str(identity.get("doi") or "non disponible"),
        "- **Identité de source :** " + str(identity["status"]),
        "- **Pertinence pour la thèse :** " + str(relevance.get("usefulness_percent", 0)) + " % — INFERENCE",
        "",
        "Les passages cités restent dans la langue du document source. Leurs traductions sont des aides de lecture (INFERENCE).",
    ]
    labels = {
        "fr": ("Version française", "Résumé", "Utilité pour la thèse", "Méthodologie", "Concepts", "Éléments mobilisables", "Limites"),
        "en": ("English version", "Summary", "Usefulness for the thesis", "Methodology", "Concepts", "Potential thesis uses", "Limitations"),
    }
    localized = report.get("bilingual_content") or {}
    for language in ("fr", "en"):
        if language not in localized:
            continue
        item = localized[language]
        title, summary_title, reasons_title, method_title, concepts_title, uses_title, limits_title = labels[language]
        lines += ["", "# " + title, "", "## " + summary_title, "", item.get("summary", "")]
        for section_title, key in (
            (reasons_title, "reasons"),
            (method_title, "methodology"),
            (concepts_title, "concepts"),
            (uses_title, "thesis_uses"),
        ):
            lines += ["", "## " + section_title, ""]
            lines += ["- " + str(value) for value in item.get(key, [])] or ["- —"]
        lines += ["", "## " + limits_title, ""]
        lines += ["- " + str(value) for value in item.get("limitations", [])] or ["- —"]

    lines += ["", "# Passages contrôlés / Verified source passages", ""]
    for passage in report.get("evidence_passages") or []:
        locator = "page " + str(passage["page"]) if passage.get("page") else "sans pagination"
        lines += ["### " + str(passage.get("id")) + " — " + locator, "", "> " + str(passage.get("quote") or ""), ""]
        for language, prefix in (("fr", "FR"), ("en", "EN")):
            item = (passage.get("localized") or {}).get(language) or {}
            translation = item.get("quote_translation")
            if translation and translation != passage.get("quote"):
                lines += [prefix + " — traduction de lecture (INFERENCE) : " + translation]
            if item.get("relevance"):
                lines += [prefix + " — pertinence/relevance (INFERENCE) : " + item["relevance"]]
        lines += [""]
    links = relevance.get("hypothesis_links") or []
    lines += ["", "## Liens avec la problématique et les hypothèses — INFERENCE", ""]
    problematic = relevance.get("problematic_link") or {}
    if problematic.get("text"):
        lines += [str(problematic.get("text")), ""]
    if links:
        for link in links:
            lines += ["- **" + str(link.get("hypothesis") or "") + " — " + str(link.get("label") or "") + "** : " + str(link.get("reason") or "Lien proposé automatiquement.")]
    else:
        lines += ["- Aucun lien automatique suffisamment explicite."]
    lines += [
        "## Règle de preuve / Evidence rule", "",
        "L’identité bibliographique vérifiée ne valide pas automatiquement toutes les affirmations. "
        "Les interprétations, traductions et usages doctoraux restent des inférences à valider.",
        "",
    ]
    return "\n".join(lines)


