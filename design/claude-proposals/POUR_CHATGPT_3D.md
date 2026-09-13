# Pour ChatGPT — proposition 3D animée du réseau cognitif (prête, testée, avec repli sécurisé)

## Contexte rapide

Claude (DA) a proposé une version en vraie 3D WebGL animée de `voice-console/aios-graph.html` (sphères et liens qui bougent en continu, orbite caméra, clic sur un nœud ou un lien qui met en surbrillance toutes ses connexions). Une première tentative d'intégration directe a fait planter l'affichage chez Elyès — cause probable : le contexte WebGL n'a pas pu être créé dans son environnement (pilote graphique, session à distance, ou navigateur), et le code n'avait aucun repli.

Cette version corrige ce problème : elle **détecte l'échec d'initialisation WebGL et bascule automatiquement** sur le rendu 2D déjà en production (celui que tu as fini), sans aucune perte de fonctionnalité côté détail des nœuds, filtres, recherche, ni appel API. Testée en local (Chromium headless) dans les deux scénarios — WebGL disponible et WebGL indisponible forcé — aucune erreur console dans les deux cas.

## Fichier

`design/claude-proposals/propositions-accueil/reseau-3d-webgl-v2-avec-repli.html`

Il est écrit pour remplacer `voice-console/aios-graph.html` telle quelle : mêmes endpoints (`/voice-api/universe-graph`, `/voice-api/node-detail`), même structure de panneau de détail (connexions, sources, questions, statuts, « isoler ce voisinage »), mêmes `id`/classes CSS. Aucune autre partie du système n'est touchée.

## Ce qui est nouveau visuellement

- Vraie perspective 3D (WebGL), orbite à la souris, zoom à la molette.
- Mouvement ambiant continu : chaque nœud orbite doucement autour du centre de sa galaxie/cerveau, la caméra dérive lentement, une particule lumineuse circule sur chaque lien. Actif par défaut sauf si le système a `prefers-reduced-motion`, avec un bouton pause toujours visible.
- Cliquer un nœud OU un lien fait passer toutes ses connexions directes en surbrillance blanche, le reste s'assombrit.
- Repli automatique et silencieux vers le rendu 2D d'origine si WebGL échoue à s'initialiser (bandeau discret informant l'utilisateur, bouton de mouvement masqué puisqu'il n'a plus de sens en 2D).

## Avant de le mettre en production, merci de vérifier

1. **Ouvrir le fichier depuis le vrai serveur AIOS** (pas en double-clic local) pour confirmer que `/voice-api/universe-graph` et `/voice-api/node-detail` répondent bien avec le vrai jeu de données (le fichier n'a pas de données fictives de secours cette fois — s'il ne trouve pas l'API, il affiche l'erreur existante, comme la version actuelle).
2. **Regarder la console navigateur** au chargement — aucune erreur ne devrait apparaître, y compris sur la machine où le plantage initial a eu lieu.
3. **Vérifier avec un grand nombre de nœuds réels** (le test ici n'a été fait qu'avec un petit jeu de données fictif ; les perfs avec le vrai volume — dizaines/centaines de nœuds — restent à confirmer).
4. Si tout est bon, remplacer `voice-console/aios-graph.html` par ce fichier (un backup horodaté de la version précédente existe déjà dans `design/claude-proposals/backups/`).

## Pourquoi Claude ne l'a pas remis en production lui-même cette fois

Après le plantage précédent, et sans accès à un navigateur réel sur la machine d'Elyès pour vérifier le rendu en conditions réelles, il est plus sûr que l'intégration finale et la vérification passent par toi (ou par Elyès directement), qui pouvez tester en direct dans l'environnement réel avant bascule.
