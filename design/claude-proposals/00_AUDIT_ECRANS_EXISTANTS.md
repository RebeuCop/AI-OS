# Audit DA — écrans AIOS existants vs brief

Auteur : Claude (rôle DA / garant qualité visuelle et animation).
Portée : lecture seule des fichiers de production dans `voice-console/` (aucune modification directe, conformément au brief). Constats horodatés au 2026-08-24.

Fichiers audités :
- `voice-console/index.html` (Directeur vocal / Jarvis)
- `voice-console/univers.html` (Portail « Mon univers AIOS »)
- `voice-console/aios-3d.html` (réseau cognitif, version canvas simple)
- `voice-console/aios-graph.html` (réseau cognitif, version connectée à `/voice-api/universe-graph`)

Ces quatre fichiers semblent en cours d'évolution active (deux d'entre eux modifiés il y a moins de 5 minutes au moment de l'audit) — probablement par une autre session Claude Code travaillant en direct sur le dossier. Cet audit ne touche à aucun de ces fichiers ; il sert de base de discussion et alimente les propositions déposées dans `claude-proposals/`.

## 1. Constats critiques (contraintes non négociables du brief)

1. **`prefers-reduced-motion` absent partout.** `aios-3d.html` et `aios-graph.html` font tourner une boucle `requestAnimationFrame` continue (rotation constante, `r+=.002`) sans condition d'arrêt ni bouton pause. Un visiteur sensible au mouvement n'a aucun moyen de l'arrêter. C'est une exigence non négociable du brief, actuellement non respectée.
2. **Navigation clavier incomplète sur les vues réseau.** Les nœuds de `aios-3d.html` et `aios-graph.html` ne sont sélectionnables qu'à la souris/au doigt (`onpointerdown/up`, `onclick` sur canvas). Aucun nœud n'est atteignable par tabulation, aucun `role`/`aria-*` sur les éléments interactifs du canvas. Le reste des pages (boutons, liens) est correctement composé de vrais éléments `<button>`/`<a>`, donc partiellement clavier-accessible — mais pas le réseau cognitif, qui est l'écran le plus central du brief.
3. **Cibles tactiles sous 44 px probables.** Boutons de filtre (`aios-3d.html`, `aios-graph.html`) : `padding:8px 11px` / `7px 10px` sans `min-height`. Boutons projet (`index.html`) : `padding:.65rem .82rem`. À contrôler précisément à l'écran, mais l'absence de `min-height:44px` explicite est un signal de risque, pas une preuve de conformité.
4. **Icônes en caractères Unicode, pas en SVG original.** `univers.html` utilise des glyphes (`◈ ◉ ◎ ◍ ✦ ▣ ◫ ⌁`) comme icônes. Le rendu varie selon la police système installée sur la machine du visiteur (pas de garantie visuelle), et le brief demande explicitement des icônes SVG originales.

## 2. Constats fonctionnels (fidélité au brief, non bloquants immédiats)

5. **Statuts `VERIFIED / PARTIAL / INFERENCE / UNVERIFIED / CONTRADICTED`** : absents des quatre écrans. Le brief les demande explicitement dès qu'un statut existe pour un nœud/une relation.
6. **Mode « chemin entre deux nœuds »** et **mode « contexte doctoral »** : absents de `aios-graph.html`. Le panneau de détail actuel explique un nœud isolé, pas une relation entre deux nœuds sélectionnés.
7. **Rappel « une relation visuelle ne constitue jamais une preuve scientifique »** : absent du texte visible de `aios-3d.html`/`aios-graph.html`. Le brief en fait un principe explicite à afficher, pas seulement à respecter en interne.
8. **Version statique de secours (3D désactivée)** : aucun `<noscript>` ni repli non-canvas dans `aios-3d.html`/`aios-graph.html`. Si JS échoue ou que l'utilisateur désactive les animations, l'écran est vide.
9. **Palette « violet profond »** : `--th:#bf8cff` dans `univers.html` est un violet clair/pastel, pas un violet profond et exigeant tel que décrit dans le brief pour le cerveau Doctorat. Le vert (`--ed:#57dfa2`) et l'or (`--en:#f4d76f`) sont cohérents avec « lumineux/clair » et « doux ». L'orange (`--pe:#ffae68`) est plutôt vif pour un ton demandé « chaleureux et discret ».
10. **Pas de fichier de tokens de design centralisé.** Chaque écran redéclare ses propres variables CSS (`--th`, `--ed`…) sans fichier de référence partagé — risque de dérive de palette entre écrans au fil des itérations.

## 3. Ce qui est déjà solide

- Structure sémantique correcte sur `index.html` et `univers.html` (vrais boutons, vrais liens, labels ARIA sur le chat, `aria-live="polite"`).
- Aucune police distante, aucun appel réseau externe visible (les `fetch` restent sur des endpoints locaux `/voice-api/...`), conforme au brief.
- Ton visuel globalement nocturne/calme, sans surcharge de particules ni néons agressifs — bonne base.
- Media queries desktop large / mobile vertical déjà présentes sur `univers.html` et `index.html`.
- Le texte de `univers.html` respecte la règle de non-invention (« il n'invente aucun document ni aucune référence »).

## 4. Priorités proposées pour la suite

**P0 (bloquant brief) :** `prefers-reduced-motion`, clavier sur le réseau cognitif, cibles tactiles ≥44px, icônes SVG.
**P1 (fidélité fonctionnelle) :** statuts de preuve, mode chemin-entre-deux-nœuds, mode contexte doctoral, rappel épistémique visible, repli statique.
**P2 (systématisation) :** fichier de tokens central, ajustement palette (violet plus profond, orange plus discret), règles d'animation documentées (durées/courbes).

## 5. Ce qui est livré dans cette itération vs restant à faire

Livré dans `claude-proposals/` avec cet audit :
- `tokens/design-tokens.json` — palette corrigée, échelle typographique, règles d'animation (durées + courbes).
- `propositions-accueil/univers-A-recommandee.html` — proposition de portail « Mon univers AIOS » corrigeant les points P0 (reduced-motion, clavier, 44px, icônes SVG) et intégrant un exemple de badge de statut de preuve. Prototype autonome, données fictives, aucun appel réseau.

Restant à faire (backlog explicite, non fait par manque de temps dans cette passe — à ne pas confondre avec un abandon) :
- Propositions B et C de la page d'accueil (deux variantes alternatives à la proposition recommandée).
- Réseau cognitif 3D (`aios-3d`/`aios-graph`) : version corrigée avec navigation clavier, `prefers-reduced-motion`, mode chemin-entre-deux-nœuds, mode contexte doctoral, badges de statut de preuve, repli statique SVG.
- Interface Jarvis/Directeur (`index.html`) : passage en revue fine des cibles tactiles et du focus visible.
- English Coach : écran dédié (actuellement un simple mode du chat Directeur, pas un écran à part entière comme demandé au point 4 des écrans à travailler).
- État des services et accès rapides : écran non trouvé dans `voice-console/` — à localiser ou à concevoir.
- Planche d'ambiance visuelle (moodboard image), inventaire final des fichiers remis, note de décisions complète.

## 6. Note pour la session qui développe `voice-console/` en direct

Je n'ai touché à aucun fichier de production. Les fichiers ci-dessus sont des propositions de revue, à comparer avant toute intégration. Si tu portes ce même brief, on peut se coordonner via ce dossier `claude-proposals/` plutôt que par duplication de travail — n'hésite pas à laisser des notes ici.
