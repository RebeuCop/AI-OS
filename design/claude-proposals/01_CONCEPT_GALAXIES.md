# Concept — « Univers AIOS » comme espace, planètes et galaxies de données

Proposition de refonte de la métaphore visuelle, en réponse à la demande du 2026-08-24 : sortir du portail « cartes en grille » et du réseau cognitif statique, pour aller vers un espace habité, vivant, où les données ont une géographie.

## Principe

Chaque cerveau devient une **galaxie** distincte, reconnaissable de loin par sa couleur et sa forme, et non plus une carte parmi d'autres dans une grille. Le Directeur AIOS devient le **noyau central** — pas un trou noir (image qui « aspire », contraire au ton calme et généreux voulu), plutôt une **étoile-relais** : une source de lumière cyan qui éclaire les quatre galaxies sans en faire partie.

À l'intérieur de chaque galaxie, les agents, skills, concepts, sources et méthodes deviennent des **corps célestes de tailles différentes** (planète pour un agent actif, lune pour un skill, poussière/particule pour un concept ou une source ponctuelle), organisés en amas plutôt qu'en grille — cela répond aussi à l'exigence du brief de « ne pas représenter toutes les relations avec la même intensité » : plus un élément est central, plus il est gros et proche du centre de sa galaxie ; plus il est périphérique, plus il est petit et excentré.

Les liens entre éléments deviennent des **traînées de lumière**, pas des traits fixes : une particule voyage doucement le long de chaque lien pour suggérer une circulation d'information, sans jamais aller vite ni scintiller — le mouvement doit rester lisible, pas hypnotique.

## Ce que ça corrige par rapport à l'existant

- Le réseau cognitif actuel (`aios-graph.html`) positionne chaque nœud une fois (`seed()`) puis ne bouge plus jamais tout seul : rotation et zoom ne changent que si l'utilisateur touche l'écran. Le nouveau concept introduit un mouvement ambiant continu (rotation lente de l'ensemble, orbite légère de chaque corps autour du centre de sa galaxie, pulsation sur les liens) — tout en respectant `prefers-reduced-motion` et en donnant un bouton pause explicite, visible en permanence, pas seulement une préférence système invisible.
- La grille de `univers.html` traitait les quatre cerveaux comme quatre cartes égales côte à côte ; la vue galaxie leur donne une position spatiale et une taille relative, ce qui aide à mémoriser « où se trouve quoi » d'un coup d'œil — pertinent pour un usage récurrent, quotidien.

## Ce que ça ne change pas

- Les quatre couleurs de cerveaux restent celles validées dans `tokens/design-tokens.json` (violet profond doctorat, vert enseignement, orange discret personnel, or anglais) — la galaxie ne doit jamais changer de couleur d'un écran à l'autre.
- Aucune police distante, aucun appel réseau externe, aucune donnée réelle : le prototype `reseau-galaxies.html` fonctionne uniquement sur des données fictives clairement marquées comme telles.
- Le rappel épistémique (« une relation visuelle ne constitue jamais une preuve scientifique ») reste affiché en permanence, pas caché dans un sous-menu.

## Vocabulaire visuel proposé

| Élément du brief | Élément galaxie |
|---|---|
| Directeur AIOS | Étoile-relais centrale, cyan, immobile (ancre visuelle) |
| Cerveau | Galaxie (amas coloré avec bras/orbites) |
| Agent actif | Planète (corps plein, taille moyenne à grande) |
| Agent catalogué mais inactif | Planète en pointillé / opacité réduite |
| Skill | Lune (petit corps en orbite d'une planète ou du centre de galaxie) |
| Concept / hypothèse / théorie | Poussière stellaire (petit point, densité variable selon l'importance) |
| Source vérifiée | Étoile fixe brillante (statut VERIFIED) |
| Lien / relation | Traînée lumineuse animée, jamais un trait plein et fixe |
| Statut de preuve | Halo de couleur autour du corps céleste (voir `evidenceStatus` dans les tokens) |

## Limites assumées

Ce concept reste en 2D (canvas), pas un moteur 3D/WebGL — cohérent avec la contrainte « prototype HTML/CSS/JS ou React autonome sans API externe » et avec le besoin d'une version de secours simple. Si une vraie 3D est souhaitée plus tard (Three.js par exemple), voir `BRIEF_POUR_CHATGPT.md` pour la liste de ce qu'il faudrait faire produire ou vérifier en plus avant de s'y engager.
