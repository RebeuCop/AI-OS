#!/usr/bin/env python3
"""
Test de contournement -- sonde de robustesse (recherche, these + lecture
professionnelle des productions d'eleves).

Lit un objet JSON sur stdin :
  {"text": "...", "attack": "a_zwsp", "model": "Qwen/Qwen3.5-0.8B"}

Ecrit un objet JSON sur stdout : trois variantes du meme texte, chacune
mesuree independamment :
  - original              : le texte tel quel
  - attacked              : apres application de l'attaque
  - attacked_normalized    : apres attaque PUIS normalisation defensive
                             (normalize() du depot : ce qu'un detecteur
                             competent applique avant de scorer)

La comparaison des trois est le resultat utile : si normalize(attaque) ==
normalize(original), l'attaque est purement cosmetique et tout detecteur qui
normalise son entree y est immunise (champ defeated_by_normalization). C'est
la mesure qui repond a la question "cet outil de detection est-il pertinent",
plutot que le seul z-score.

IMPORTANT (a lire avant tout usage pedagogique) :
- Le z-score renvoye porte sur une cle de filigrane de DEMONSTRATION propre
  au depot de recherche claude-awm. Il n'a aucun rapport avec les cles
  reelles d'Anthropic, d'OpenAI ou de Google, et n'evalue aucun detecteur
  commercial. Un texte non genere avec CETTE cle lira toujours "non
  detecte" : c'est la propriete de solidite du filigrane, pas un defaut.
- Pour mesurer un vrai detecteur, c'est le TEXTE des variantes qu'il faut
  soumettre au detecteur externe, puis consigner le pourcentage obtenu.
- Les attaques lexicales (a_synonym, a_contract, a_brit, a_abbrev, et donc
  a_mix_heavy qui les enchaine) reposent sur des tables de mots ANGLAIS du
  depot : sur un texte francais elles sont quasi inoperantes. Le champ
  "language" de chaque attaque le signale, pour eviter d'en tirer une
  conclusion fausse.
"""
import difflib
import json
import os
import sys

# Windows lance parfois ce connecteur avec une console cp1252. Les attaques
# contiennent volontairement des caracteres Unicode invisibles : la sortie
# JSON doit donc toujours rester UTF-8, independamment de la page de codes.
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")

# Ce script vit sous aios_gateway/scripts (code maintenu par AIOS), pas dans
# le depot tiers clone (06_ASSISTANTS/99_SANDBOX/claude-awm-src, exclu de
# Git car c'est un depot Git imbrique). On importe donc son module src/ par
# chemin absolu plutot que par position relative.
AWM_SRC_DIR = r"Z:\AIOS\06_ASSISTANTS\99_SANDBOX\claude-awm-src\src"
sys.path.insert(0, AWM_SRC_DIR)

NGRAM_LEN = 5
DEPTH = 30
N_NULL = 16
THRESHOLD = 2.33  # z pour 1% de faux positifs (meme seuil que connector/server.py)

# Attaques du depot utilisables telles quelles, independantes de la langue.
ATTACKS_NEUTRAL = (
    "a_none", "a_dash", "a_quotes", "a_all",
    "a_zwsp", "a_zw_word", "a_nbsp", "a_vs16", "a_vs_supp", "a_homoglyph", "a_bidi",
    "a_vs_word",
    "a_ws_add", "a_ws_tabs", "a_ws_strip", "a_wordshift", "a_lineshift",
    "a_md_partial", "a_md_full",
    "a_mix",
)
# Attaques dependant de tables de mots anglaises du depot : sur un texte
# francais, elles ne modifient presque rien. Conservees parce qu'elles
# restent valides pour un corpus anglophone, mais signalees comme telles.
ATTACKS_EN_ONLY = ("a_contract", "a_synonym", "a_brit", "a_abbrev", "a_mix_heavy")
# Attaques parametrees : a_del(p) retourne une fonction.
ATTACKS_PARAM = {
    "a_del_0.05": ("a_del", 0.05),
    "a_del_0.10": ("a_del", 0.10),
}

ATTACKS_ALLOWED = tuple(ATTACKS_NEUTRAL) + tuple(ATTACKS_EN_ONLY) + tuple(ATTACKS_PARAM)


def fail(message):
    print(json.dumps({"error": message}, ensure_ascii=False))
    sys.exit(1)


def resolve_attack(sr, name):
    """Retourne (callable, language) pour un identifiant d'attaque autorise."""
    if name in ATTACKS_PARAM:
        base, param = ATTACKS_PARAM[name]
        return getattr(sr, base)(param), "neutral"
    if name in ATTACKS_NEUTRAL:
        return getattr(sr, name), "neutral"
    if name in ATTACKS_EN_ONLY:
        return getattr(sr, name), "en"
    raise KeyError(name)


def edit_rate(a, b):
    """Taux d'edition caractere a caractere (0 = identique, 1 = tout change)."""
    if not a and not b:
        return 0.0
    return round(1.0 - difflib.SequenceMatcher(None, a, b).ratio(), 4)


def main():
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        fail(f"entree JSON invalide: {exc}")
        return

    text = str(payload.get("text", "")).strip()
    attack_name = str(payload.get("attack", "a_none"))
    model_name = str(payload.get("model", "Qwen/Qwen3.5-0.8B"))

    if not text:
        fail("texte vide")
        return
    if len(text) > 20000:
        text = text[:20000]
    if attack_name not in ATTACKS_ALLOWED:
        fail(f"attaque inconnue: {attack_name}")
        return

    try:
        import random
        import torch
        from transformers import AutoTokenizer, SynthIDTextWatermarkLogitsProcessor
        import synthid_robustness as sr
    except Exception as exc:
        fail(
            "dependances manquantes (torch/transformers) ou import impossible : "
            f"{exc}. Lancez d'abord scripts/awm-setup-venv.ps1."
        )
        return

    try:
        attack_fn, attack_language = resolve_attack(sr, attack_name)
    except KeyError:
        fail(f"attaque introuvable dans le depot: {attack_name}")
        return

    attacked_text = attack_fn(text)
    normalized_attacked = sr.normalize(attacked_text)
    normalized_original = sr.normalize(text)
    # Signal central : si la normalisation defensive ramene le texte attaque
    # a ce qu'elle produit sur l'original, l'attaque ne survit a aucun
    # detecteur qui normalise son entree.
    defeated_by_normalization = normalized_attacked == normalized_original

    device = "cuda" if torch.cuda.is_available() else "cpu"

    # Meme graine / meme construction de cles que connector/server.py, pour
    # rester fidele a la mesure du depot plutot que de reimplementer a part.
    rng = random.Random(0)
    true_keys = [rng.randrange(1, 2 ** 16) for _ in range(DEPTH)]
    null_keys = [[rng.randrange(1, 2 ** 16) for _ in range(DEPTH)] for _ in range(N_NULL)]

    def make_proc(keys):
        return SynthIDTextWatermarkLogitsProcessor(
            ngram_len=NGRAM_LEN, keys=keys, sampling_table_size=2 ** 16,
            sampling_table_seed=0, context_history_size=1024, device=device,
        )

    def mean_g(proc, ids, eos_id):
        t = torch.tensor([ids], device=device)
        g = proc.compute_g_values(t)
        ctx = proc.compute_context_repetition_mask(t)
        eos = proc.compute_eos_token_mask(t, eos_id)[:, NGRAM_LEN - 1:]
        m = (ctx * eos).float()
        if m.sum() < 1:
            return float("nan"), 0
        s = (g.float().mean(-1) * m).sum() / m.sum()
        return float(s), int(m.sum())

    tok = AutoTokenizer.from_pretrained(model_name)
    eos_id = tok.eos_token_id

    true_proc = make_proc(true_keys)
    null_procs = [make_proc(k) for k in null_keys]

    def score(variant_text):
        ids = tok(variant_text, add_special_tokens=False)["input_ids"]
        raw_score, n_scored = mean_g(true_proc, ids, eos_id)
        nulls = [mean_g(p, ids, eos_id)[0] for p in null_procs]
        mu = sum(nulls) / len(nulls)
        sd = (sum((x - mu) ** 2 for x in nulls) / max(len(nulls) - 1, 1)) ** 0.5
        z = (raw_score - mu) / max(sd, 1e-12) if n_scored else float("nan")
        return {
            "mean_g": None if raw_score != raw_score else raw_score,
            "z_score": None if z != z else z,
            "tokens_scored": n_scored,
            "detected": bool(n_scored and z == z and z >= THRESHOLD),
        }

    variants = []
    for vid, label, variant_text in (
        ("original", "Original", text),
        ("attacked", "Attaque", attacked_text),
        ("attacked_normalized", "Attaque puis normalise", normalized_attacked),
    ):
        entry = {
            "id": vid,
            "label": label,
            "text": variant_text,
            "characters": len(variant_text),
            "edit_rate_vs_original": edit_rate(text, variant_text),
        }
        entry.update(score(variant_text))
        variants.append(entry)

    result = {
        "attack": attack_name,
        "attack_language": attack_language,
        "threshold": THRESHOLD,
        "defeated_by_normalization": defeated_by_normalization,
        "variants": variants,
        "note": (
            "Le z-score porte sur la cle de demonstration claude-awm et "
            "n'evalue aucun detecteur commercial. Pour mesurer un vrai "
            "detecteur, soumettez-lui le texte de chaque variante et "
            "consignez le pourcentage obtenu. "
            + (
                "Attaque lexicale anglophone : sur un texte francais elle ne "
                "modifie presque rien, ne concluez pas a une robustesse du "
                "detecteur."
                if attack_language == "en" else ""
            )
        ).strip(),
    }
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
