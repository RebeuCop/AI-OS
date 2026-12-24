# AIOS Gateway — consignes pour les sessions Claude Code (cloud)

Ce dépôt contient uniquement le code du gateway d'AIOS, le système personnel d'Elyès pour sa thèse de sociologie. Il est extrait par `git subtree split` du dépôt complet `Z:\AIOS` (Windows), qui contient aussi le corpus, les données et les index : ils ne sont pas ici et ne doivent jamais y être ajoutés.

Le travail fait ici est relu par Elyès puis rapatrié dans `Z:\AIOS` (`git subtree pull`). Il doit donc rester petit, testé et facile à relire.

## Ce qui ne marche pas hors du poste

- Les chemins par défaut pointent vers `Z:\AIOS\…` (Windows). Les tests ne doivent pas en dépendre : utiliser des répertoires temporaires et les variables d'environnement existantes (`AIOS_LEARNING_ROOT`, `AIOS_LIBRARY_REFERENCE_REGISTRY`, `AIOS_ROOT`, etc.).
- Pas d'Ollama, de GROBID, de Python du poste ni de gateway en marche. `npm run check:podcast` et `tests/document-factory-contract.mjs` échouent pour cette raison : ce n'est pas une régression.

## Validation

État vérifié le 24/12/2026 sur un clone propre de ce dépôt (Linux, Node 22, `npm ci`) :

- passent : `check:reading`, `check:work-mode`, `check:campaign`, `check:scientific-inbox`, `check:models`, `check:decisions`, `check:resources`, `check:doctoral-lab`, `check:doctoral-writing`, `check:integrations`, `check:daily-desk`, `check:validation`, `check:mobile-sync`, `check:coherence`, `check:memory`, `check:claims` ;
- échouent hors du poste (fichiers du dépôt complet, chemins Windows, Python ou GROBID du poste) : `check:podcast`, `check:document-factory` ;
- `check` échoue partout sur un défaut réel, pas de portabilité : `voice-console/maitrise-doctorale.html` ne charge ni `/aios-design-system.css` ni `/aios-shell.js` (`tests/design-system-contract.mjs`). Ne pas affaiblir ce test : la correction est dans la page.

Fichiers du dépôt complet dans un test : les chercher sous `AIOS_ROOT` (par défaut le dossier situé trois niveaux au-dessus du gateway) et sauter avec un message seulement si le dossier racine concerné manque (modèle : `tests/writing-studio-contract.mjs`), pour qu'un fichier manquant sur le poste fasse toujours échouer.

Les routes Tailscale (`tailscale serve --set-path …`) sont dans `scripts/apply-tailscale-routes.ps1`, appelé par `scripts/start-aios.ps1` : un test de route lit le premier et vérifie que le second l'appelle (modèle : `tests/system-control-center-contract.mjs`).

Avant chaque commit, faire passer les groupes de la première liste qui couvrent le code modifié. Ne pas « réparer » un test de la seconde liste en affaiblissant ses assertions : le rendre portable (répertoire temporaire, variable d'environnement, saut explicite quand un fichier du dépôt complet manque). Toute modification de comportement s'accompagne d'un test de contrat appelé par un script `check:*` inclus dans `check:all`.

## Règles

- Ne jamais ajouter de secret, de jeton, de donnée de terrain ou d'information personnelle.
- Ne pas changer de comportement en même temps qu'on reformate : un commit de formatage ne modifie que la mise en forme, et les tests passent avant et après.
- Messages de commit `type(portée): résumé` avec un corps qui explique pourquoi ; une entrée en tête de `CHANGELOG` est ajoutée côté `Z:\AIOS` lors du rapatriement.
- Aucune génération ne doit inventer de source, citation ou donnée : le gateway sert une thèse.

## Tâches prévues

1. Reformater les fichiers minifiés (lignes de plusieurs milliers de caractères, par exemple `src/doctoral-sandbox-agent.mjs`, `src/document-reports.mjs`), un fichier par commit, sans changement de comportement.
2. Rendre portables les groupes de la seconde liste, un par un.
3. Ajouter des tests là où un module n'en a pas.
