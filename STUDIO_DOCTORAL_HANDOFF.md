# Studio doctoral — handoff pour activation et harmonisation

Ce document résume ce qui a été construit par Claude dans cette session (branché en direct sur `Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway`, aucune machine réelle démarrée — Claude ne peut ni relancer le process Node, ni confirmer un comportement HTTP en direct). Il sert de check-list à ChatGPT pour : 1) vérifier que tout s'harmonise bien avec le reste du gateway, 2) activer réellement les nouvelles routes (redémarrage + vérification Tailscale), 3) nettoyer les scripts de patch temporaires.

## 1. Ce qui a été ajouté/modifié cette session

### Nouveau module Diaporama
- **`src/diaporama.mjs`** (nouveau) — génère une page HTML interactive ("diaporama progressif" : révélation au clic, grande police façon vidéoprojecteur, onglets de navigation) à partir du même catalogue que Capsules pixel (`buildCourseCatalog`, importé depuis `pixel-capsules.mjs`). Aucune dépendance réseau ni GPU : écrit juste du HTML/CSS/JS statique sur disque dans `Z:\AIOS\07_MEMOIRE\DIAPORAMAS\items\`.
- **`voice-console/diaporama.html` / `.css` / `.js`** (nouveaux) — page autonome (non utilisée par défaut dans le menu, remplacée par Studio doctoral ci-dessous, mais toujours fonctionnelle en accès direct `/diaporama`).

### Studio doctoral (unification)
- **`voice-console/studio.html` / `.css` / `.js`** (nouveaux) — page unique qui combine Capsules pixel ET Diaporama : un sélecteur de cours partagé, deux onglets de format (Vidéo capsule / Diaporama HTML), une bibliothèque unifiée avec badges de type et filtres. Les deux générateurs backend restent séparés (`pixel-capsules.mjs` et `diaporama.mjs`) — seule l'interface est unifiée.
- **`src/voice-console.mjs`** (modifié) :
  - import de `createDiaporamaManager` depuis `./diaporama.mjs`
  - instanciation de `diaporamaManager` juste après `pixelCapsuleManager` (mêmes providers : `getLearningState`, `thesisHypotheses.read`, `listLibrary`)
  - 11 nouvelles routes : `/diaporama(.html|.css|.js)`, `/api/diaporama` (GET liste+catalogue, POST génère, DELETE supprime), `/api/diaporama/status`, `/api/diaporama/file`, plus les mêmes en `/voice-api/...`
  - 3 nouvelles routes pour `/studio(.html|.css|.js)`
  - Sauvegarde avant modif : `src/voice-console.mjs.bak-<timestamp>` et `src/voice-console.mjs.bak-studio-<timestamp>`
- **`voice-console/aios-shell.js`** (modifié) — l'entrée de menu "Capsules pixel" → "Studio doctoral" (href `/capsules-pixel` → `/studio`). Sauvegarde : `aios-shell.js.bak-<timestamp>`.
- **`scripts/apply-tailscale-routes.ps1`** (modifié) — ajout des routes `/diaporama*` et `/studio*` (même mécanisme que les routes Capsules pixel existantes, réutilisé aussi par `watch-aios.ps1` pour la réparation automatique). Sauvegarde : `apply-tailscale-routes.ps1.bak-studio-<timestamp>`.

### Pixel art — direction artistique retouchée
- **`src/pixel-capsules.mjs`** (modifié) — le style `pixel` (`VIDEO_STYLES.pixel`) et la liste `AI_SCENE_THEMES` ont été retouchés pour aller vers une esthétique "sujet unique qui luit sur fond sombre, avec bloom et particules" (inspirée du compte Instagram @bit_wonder) plutôt que "16-bit RPG SNES". Le sujet réel de chaque image (via `visual_metaphor`/`visual_elements`, déjà alimenté par le LLM + sources vérifiées) n'a pas été touché — seule l'ambiance visuelle change. Sauvegarde : `pixel-capsules.mjs.bak-<timestamp>`.

## 2. À activer / vérifier sur la machine réelle

Claude a vérifié la syntaxe JS de chaque fichier modifié (`node --check`, tous OK) et testé la logique de `diaporama.mjs` en isolation (catalogue réel simulé, génération HTML validée visuellement). Mais **rien n'a été testé en conditions réelles** (process Node pas relancé, Tailscale pas rechargé). À faire :

1. **Redémarrer la passerelle AIOS** (`start-aios.ps1` ou le mécanisme habituel) pour charger le `voice-console.mjs` modifié.
2. **Rejouer les routes Tailscale** : `apply-tailscale-routes.ps1` doit être réexécuté (il l'est automatiquement au démarrage et par le watchdog, mais vérifier qu'aucune erreur n'apparaît dans les logs — toutes les commandes `tailscale serve` sont idempotentes).
3. **Tester en local** : ouvrir `http://127.0.0.1:8787/studio` (ou via Tailscale `https://rebeucop-pc.taila12652.ts.net/studio`), vérifier que :
   - le sélecteur de cours se peuple (catalogue réel),
   - un diaporama se génère correctement (onglet "Diaporama HTML" → Générer → doit apparaître dans la bibliothèque avec bouton "Ouvrir"),
   - une capsule vidéo se génère toujours normalement (onglet "Vidéo capsule" — doit fonctionner exactement comme avant, rien n'a changé dans le pipeline de rendu vidéo lui-même, seulement l'esthétique du prompt `pixel`).
4. **Confirmer le service SDXL** (`python/generate_pixel_scene_server.py`, port 5051) est toujours up avec `diffusers==0.30.3` épinglé (voir `CAPSULES_PIXEL_IA_HANDOFF.md` de la session précédente) — le nouveau prompt `pixel` en dépend pour être visible (sinon repli sur le personnage dessiné à la main, qui lui n'a pas changé).
5. **Nettoyer les scripts de patch temporaires**, devenus inutiles une fois les fichiers réellement patchés (Claude n'a pas pu les supprimer : suppression refusée sur le dossier connecté sans autorisation explicite de l'utilisateur) :
   - `scripts/patch-voice-console-diaporama.py`
   - `scripts/patch-tailscale-routes-diaporama.py`
   - `scripts/patch-studio.py`
   - `scripts/patch-shell-nav.py`
   - `scripts/patch-tailscale-studio.py`
   Les fichiers `*.bak-*` (plusieurs dans `src/` et `scripts/`) peuvent être conservés un moment comme filet de sécurité, ou supprimés une fois la bascule confirmée stable.

## 3. Pistes d'amélioration (dépôts / outils à évaluer)

Pas intégrées cette session (recherche seulement) — à évaluer si tu veux pousser plus loin la qualité visuelle :

### Pour les vidéos (mode pixel / IA)
- **[nerijs/pixel-art-xl](https://huggingface.co/nerijs/pixel-art-xl)** — déjà utilisé (LoRA pixel-art pour SDXL). Toujours la référence standard, rien à changer ici.
- **[ntc-ai/SDXL-LoRA-slider.pixel-art](https://huggingface.co/ntc-ai/SDXL-LoRA-slider.pixel-art)** — un LoRA "slider" qui permet de doser en continu l'intensité du style pixel-art (au lieu d'un LoRA binaire on/off). Pourrait remplacer ou compléter `pixel-art-xl` si tu veux un contrôle plus fin de l'intensité rétro par style vidéo.
- **[GitHub — SDXL Pixel Art ComfyUI Workflow](https://gist.github.com/zaro/9243d32d56f81655fdf9e3edd48f4ed1)** — workflow ComfyUI de référence pour du pixel-art SDXL propre (upscale + post-traitement pixelisation), utile si tu veux migrer de l'appel HTTP simple actuel vers un vrai pipeline ComfyUI plus configurable (post-traitement, upscale, contrôle du nombre de couleurs).

### Pour le mode "motion" (diagrammes animés Remotion, déjà en place)
- **[locomotion-pro/locomotion](https://github.com/locomotion-pro/locomotion)** — 62 templates Remotion gratuits (dont de la data-viz et des infographies), code copiable/adaptable. Pourrait enrichir `ScientificExplainer` (le composant Remotion actuel) avec des styles de nœuds/flèches/métriques plus variés que l'actuel.
- **[reactvideoeditor/remotion-templates](https://github.com/reactvideoeditor/remotion-templates)** — autre bibliothèque de templates/effets Remotion gratuits, même usage.

### Pour les diaporamas HTML
- **[hakimel/reveal.js](https://github.com/hakimel/reveal.js/)** — LA référence open-source pour des présentations HTML (fragments de révélation progressive, export PDF, mode présentateur avec notes, thèmes). Le moteur maison construit cette session (`diaporama.mjs`) est volontairement simple et fidèle au style "grande police, une idée par écran" ; migrer vers reveal.js donnerait en plus, gratuitement : export PDF natif, mode présentateur (notes + minuteur sur un second écran), et une bibliothèque de thèmes/transitions. Ce serait un chantier à part (reveal.js a son propre système de build), pas un patch rapide.

## 4. Points de vigilance

- Les modifications de `pixel-capsules.mjs` (prompts) sont uniquement textuelles — zéro risque sur la logique métier (TD riche, sources vérifiées, durée, styles, Remotion). Vérifié par `node --check` et relecture du diff ligne à ligne.
- Le module diaporama est entièrement additif : aucune route existante modifiée, aucun fichier du pipeline vidéo touché à part les deux chaînes de prompt.
- Si quoi que ce soit se comporte mal après redémarrage, les fichiers `.bak-*` permettent un retour arrière immédiat (`cp fichier.bak-XXXX fichier`).
