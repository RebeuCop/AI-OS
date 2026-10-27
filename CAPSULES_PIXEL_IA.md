# Capsules pixel — mode IA (SDXL + LoRA pixel-art-xl, RTX 3090)

Ce mode remplace le personnage dessiné à la main (rectangles `drawbox`) par une
illustration pixel-art générée par une IA locale, pour chaque étape de la capsule,
avec un léger effet panoramique/zoom (« Ken Burns ») — plus proche du rendu de
chaînes comme *Tiles of Time* / `@bitwonder`. Tout tourne en local sur ta RTX 3090,
aucune donnée ne sort du PC, aucun compte en ligne n'est nécessaire.

**Le mode IA est entièrement optionnel et sans risque** : si le service décrit
ci-dessous n'est pas lancé, est encore en train de charger, ou échoue sur une étape,
le gateway revient automatiquement et silencieusement à l'ancien rendu dessiné à la
main pour cette étape — aucune capsule n'échoue à cause de ça. Tu peux donc activer
le mode IA sans crainte de casser ce qui fonctionne déjà.

## 1. Modèle utilisé

- **Base** : `stabilityai/stable-diffusion-xl-base-1.0` (licence OpenRAIL++, ouverte)
- **Style pixel-art** : LoRA `nerijs/pixel-art-xl` (licence CreativeML OpenRAIL-M)

Les deux sont **publics et non protégés par une validation de licence** sur Hugging
Face : ils se téléchargent tout seuls, sans compte ni jeton, au premier lancement du
service (étape 3 ci-dessous). Avec 24 Go de VRAM, la RTX 3090 a largement la marge
nécessaire (SDXL tourne confortablement avec 8-10 Go).

## 2. Installer l'environnement Python dédié

Dans un terminal PowerShell, sur ta machine (pas besoin d'admin) :

```powershell
cd Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\python
python -m venv .venv-pixel-ai
.venv-pixel-ai\Scripts\activate

pip install --upgrade pip
pip install torch --index-url https://download.pytorch.org/whl/cu121
pip install -r requirements-pixel-ai.txt
```

(Si `python` n'est pas reconnu, utilise le Python de ton installation Conda existante
— tu en as déjà une sur cette machine — ou `py -3.10`.)

## 3. Premier lancement (télécharge le modèle, ~7 Go)

Toujours dans le même terminal (environnement activé) :

```powershell
python generate_pixel_scene_server.py
```

La première fois, ça télécharge automatiquement les poids (quelques minutes selon ta
connexion) puis affiche :

```
[pixel-ai] modèle prêt sur GPU — le service peut générer des images.
```

Laisse ce terminal ouvert — c'est ton service d'images, il doit tourner en continu
pendant que tu génères des capsules. Les lancements suivants sont rapides (modèle en
cache).

Pour vérifier que ça répond, dans un autre terminal :

```powershell
curl http://127.0.0.1:5051/health
```

Tu dois voir `{"ready": true, ...}`.

## 4. Activer le mode IA côté gateway

Le gateway lit la variable d'environnement `AIOS_PIXEL_AI_MODE`. Ajoute-la à l'endroit
où tu définis déjà les autres variables AIOS (fichier `.env`, script de lancement, ou
variables système), puis **redémarre le gateway** (`voice-console.mjs` ne recharge pas
le code à chaud) :

```
AIOS_PIXEL_AI_MODE=1
```

C'est tout — rien d'autre à changer dans l'UI. Les prochaines capsules générées
utiliseront l'image IA par étape ; si le service d'images n'est pas démarré à ce
moment-là, elles repasseront automatiquement sur l'ancien rendu (tu verras
`ai_used_steps: 0` et le détail dans `ai_errors` sur la fiche de la capsule).

## 5. Utilisation au quotidien

1. Lance le service d'images (une fois par session de travail) :
   `scripts\start-pixel-ai.ps1` — ou directement `python generate_pixel_scene_server.py`
   dans l'environnement virtuel.
2. Attends le message « modèle prêt sur GPU ».
3. Génère une capsule comme d'habitude depuis `/capsules-pixel` — chaque étape
   déclenche une génération d'image (quelques secondes chacune sur une 3090), suivie
   du même montage FFmpeg (voix + bande de texte) qu'avant.
4. Tu peux fermer le terminal du service quand tu as fini ; le mode IA repassera
   simplement sur le rendu dessiné à la main tant qu'il n'est pas relancé.

## 6. Pour aller plus loin (optionnel, pas fait pour l'instant)

- Ajuster le style des scènes : les thèmes visuels par étape sont dans
  `AI_SCENE_THEMES` au début de `src/pixel-capsules.mjs` (dix variantes — livre qui
  brille, tour avec télescope, bibliothèque, etc.) — modifiables librement, en
  anglais (meilleure compréhension par le modèle).
- Qualité/vitesse : `steps` (28 par défaut) et `guidance` (7.0) sont réglables dans
  `generateAiScenePng` (`src/pixel-capsules.mjs`) — plus de pas = plus net mais plus
  lent.
- Reproductibilité : chaque étape a une seed déterministe (dérivée du titre de
  l'étape), donc regénérer la même capsule donne les mêmes images.
