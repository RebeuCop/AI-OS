# Handoff — installation du service IA « Capsules pixel » (AIOS)

Ce document est à donner tel quel à un autre assistant (ChatGPT, etc.) qui a accès
au terminal de cette machine Windows, pour qu'il termine l'installation à ma place.
Tout le code côté application est déjà écrit et testé — il ne reste qu'une
installation Python classique (environnement virtuel + dépendances) à finaliser.

## Contexte

J'ai un gateway Node.js local (« AIOS ») qui génère des vidéos pixel-art narrées
pour réviser mes concepts de thèse. Une fonctionnalité optionnelle ajoute des
illustrations générées par IA (Stable Diffusion XL + LoRA pixel-art) au lieu d'un
rendu dessiné à la main. Cette IA tourne dans un petit service Python local, séparé
du gateway Node, qui communique avec lui en HTTP sur `127.0.0.1:5051`.

**Tout le code est déjà en place sur le disque** (écrit par Claude, testé en
simulation). Il ne reste que l'installation de l'environnement Python et la
vérification que le service démarre correctement sur le GPU.

## Machine cible

- Windows, GPU **NVIDIA RTX 3090** (24 Go de VRAM) — pilotes NVIDIA déjà installés
  (l'utilisateur utilise déjà CUDA pour d'autres outils comme Ollama/LM Studio)
- Dossier du projet : `Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\`

## Fichiers déjà présents (ne pas réécrire, sauf pour corriger un problème constaté)

```
aios_gateway\
  src\pixel-capsules.mjs              ← logique Node déjà écrite et testée, appelle
                                         le service Python en HTTP ; si le service est
                                         absent/en erreur, bascule automatiquement sur un
                                         rendu de secours sans IA (donc rien ne casse)
  python\
    generate_pixel_scene_server.py    ← le service Python à faire tourner
    requirements-pixel-ai.txt         ← dépendances pip (voir plus bas, déjà corrigé)
    .venv-pixel-ai\                   ← environnement virtuel (peut déjà exister partiellement)
  scripts\
    setup-and-run-pixel-ai.ps1        ← script tout-en-un : crée l'env si besoin, installe,
                                         puis lance le service (idempotent, relançable)
    start-pixel-ai.ps1                ← lance juste le service (suppose l'env déjà installé)
  CAPSULES_PIXEL_IA.md                ← doc d'installation détaillée (complète mais verbeuse)
```

## Ce qu'il reste à faire

1. **Vérifier/installer l'environnement virtuel Python** dans
   `aios_gateway\python\.venv-pixel-ai` :
   ```powershell
   cd Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\python
   python -m venv .venv-pixel-ai
   .venv-pixel-ai\Scripts\activate
   python -m pip install --upgrade pip
   pip install torch --index-url https://download.pytorch.org/whl/cu121
   pip install -r requirements-pixel-ai.txt
   ```

2. **Piège connu déjà corrigé dans `requirements-pixel-ai.txt`** : `diffusers` est
   épinglé à `==0.30.3`. Les versions plus récentes de `diffusers` (>=0.31) appellent
   `torch.accelerator`, une API introduite seulement dans PyTorch 2.6 — avec un torch
   plus ancien (souvent le cas via l'index `cu121`), ça plante au chargement avec :
   `module 'torch' has no attribute 'accelerator'`. Si malgré tout cette erreur
   réapparaît, vérifier que `pip show diffusers` donne bien `0.30.3` dans cet
   environnement virtuel précis (pas un autre Python du système).

3. **Lancer le service et vérifier qu'il se termine bien sur un succès** :
   ```powershell
   python generate_pixel_scene_server.py
   ```
   Doit afficher, après un éventuel téléchargement de modèles (~7 Go la première
   fois, automatique, aucun compte/login requis — modèles ouverts
   `stabilityai/stable-diffusion-xl-base-1.0` + LoRA `nerijs/pixel-art-xl`) :
   ```
   [pixel-ai] GPU détecté : NVIDIA GeForce RTX 3090
   [pixel-ai] modèle prêt sur GPU — le service peut générer des images.
   ```
   Laisser ce terminal ouvert (le service doit tourner en continu).

4. **Vérifier dans un second terminal** que le service répond :
   ```powershell
   curl http://127.0.0.1:5051/health
   ```
   Doit renvoyer `{"ready": true, "loading": false, "error": null}`.

5. Si tout est vert, me confirmer simplement : *« le service tourne, `/health`
   répond ready:true »* — je n'ai besoin de rien d'autre côté installation.
   (L'activation du mode IA dans le gateway Node — variable d'environnement
   `AIOS_PIXEL_AI_MODE=1` — est une étape séparée que je gère moi-même ensuite,
   pas la peine d'y toucher ici.)

## Dépannage

- `python` introuvable → utiliser le Python déjà installé
  (`C:\Users\Elyes\AppData\Local\Programs\Python\Python312\python.exe`) ou
  l'environnement Conda existant sur la machine.
- Le script affiche qu'il tourne mais le terminal a été ouvert dans
  `C:\Windows\system32` par erreur → bien vérifier qu'on est dans
  `Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\python` (ou lancer le chemin complet
  du script) avant d'exécuter `python generate_pixel_scene_server.py`.
- `torch.cuda.is_available()` renvoie `False` ou erreur « aucun GPU CUDA détecté » →
  vérifier que le torch installé correspond bien à une version CUDA (pas la version
  CPU-only qu'on obtient si l'`--index-url` a été oublié à l'installation) ; au besoin
  réinstaller avec `pip uninstall torch` puis la commande `pip install torch
  --index-url ...` ci-dessus.
- Pour repartir de zéro : supprimer le dossier `.venv-pixel-ai` et relancer
  `scripts\setup-and-run-pixel-ai.ps1`, qui recrée tout automatiquement.
