#!/usr/bin/env python3
"""
Test de contournement -- sonde statistique de filigrane SynthID (recherche).

Lit un objet JSON sur stdin :
  {"text": "...", "attack": "a_none", "model": "Qwen/Qwen3.5-0.8B"}

Ecrit un objet JSON sur stdout :
  {
    "attack": "...",
    "attacked_text": "...",
    "z_score": float,
    "mean_g": float,
    "tokens_scored": int,
    "detected": bool,
    "threshold": 2.33
  }

IMPORTANT (a lire avant tout usage pedagogique) :
- La cle de filigrane utilisee ici est une cle de DEMONSTRATION propre a ce
  depot de recherche (claude-awm). Elle n'a aucun rapport avec les cles
  reelles utilisees en production par Anthropic, OpenAI ou Google.
- Un texte qui n'a pas ete genere avec CETTE cle de demonstration lira
  TOUJOURS comme "non detecte", quelle que soit son origine reelle. Ce
  n'est pas un defaut de l'outil : c'est la propriete de solidite sur
  laquelle repose tout filigrane statistique (cf. README du depot).
- Ce script ne produit jamais de texte "nettoye" pret a etre soumis. Il ne
  fait que mesurer un score, a des fins d'illustration/statistique pour la
  these (robustesse des detecteurs de texte genere par IA).
"""
import json
import os
import sys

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

ATTACKS_ALLOWED = (
    "a_none", "a_zwsp", "a_zw_word", "a_vs16", "a_vs_supp", "a_homoglyph",
    "a_bidi", "a_md_full", "a_md_partial", "a_ws_add", "a_ws_tabs",
    "a_mix", "a_mix_heavy",
)


def fail(message):
    print(json.dumps({"error": message}, ensure_ascii=False))
    sys.exit(1)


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
            f"{exc}. Lancez d'abord le script d'installation du bac a sable claude-awm."
        )
        return

    attack_fn = getattr(sr, attack_name)
    attacked_text = attack_fn(text)

    device = "cuda" if torch.cuda.is_available() else "cpu"

    # Meme graine / meme construction de cles que connector/server.py, pour
    # rester fidele a la mesure du depot plutot que de reimplementer a part.
    rng = random.Random(0)
    true_keys = [rng.randrange(1, 2 ** 16) for _ in range(DEPTH)]
    null_keys = [[rng.randrange(1, 2 ** 16) for _ in range(DEPTH)] for _ in range(N_NULL)]

    canon_gen = torch.Generator(device="cpu").manual_seed(0)
    canon_table = torch.randint(0, 2, (2 ** 16,), generator=canon_gen).to(device)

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
    ids = tok(attacked_text, add_special_tokens=False)["input_ids"]

    true_proc = make_proc(true_keys)
    null_procs = [make_proc(k) for k in null_keys]

    raw_score, n_scored = mean_g(true_proc, ids, eos_id)
    nulls = [mean_g(p, ids, eos_id)[0] for p in null_procs]
    mu = sum(nulls) / len(nulls)
    sd = (sum((x - mu) ** 2 for x in nulls) / max(len(nulls) - 1, 1)) ** 0.5
    z = (raw_score - mu) / max(sd, 1e-12) if n_scored else float("nan")

    result = {
        "attack": attack_name,
        "attacked_text": attacked_text,
        "mean_g": None if raw_score != raw_score else raw_score,
        "z_score": None if z != z else z,
        "tokens_scored": n_scored,
        "threshold": THRESHOLD,
        "detected": bool(n_scored and z == z and z >= THRESHOLD),
        "note": (
            "Cle de demonstration claude-awm uniquement. Un texte non genere "
            "avec cette cle lira toujours comme non detecte : ce n'est pas "
            "une preuve d'origine humaine."
        ),
    }
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
