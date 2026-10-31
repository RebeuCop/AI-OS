# AIOS Gateway — consignes pour les sessions Claude Code (cloud)

Ce dépôt contient uniquement le code du gateway d'AIOS, le système personnel d'Elyès pour sa thèse de sociologie. Il est extrait par `git subtree split` du dépôt complet `Z:\AIOS` (Windows), qui contient aussi le corpus, les données et les index : ils ne sont pas ici et ne doivent jamais y être ajoutés.

Le travail fait ici est relu par Elyès puis rapatrié dans `Z:\AIOS` (`git subtree pull`). Il doit donc rester petit, testé et facile à relire.

## Ce qui ne marche pas hors du poste

- Les chemins par défaut pointent vers `Z:\AIOS\…` (Windows). Les tests ne doivent pas en dépendre : utiliser des répertoires temporaires et les variables d'environnement existantes (`AIOS_LEARNING_ROOT`, `AIOS_LIBRARY_REFERENCE_REGISTRY`, `AIOS_ROOT`, etc.).
- Pas d'Ollama, de GROBID, de Python du poste ni de gateway en marche. `npm run check:podcast` et `tests/document-factory-contract.mjs` échouent pour cette raison : ce n'est pas une régression.

## Validation

Avant chaque commit, au minimum : `npm run check:doctoral-lab`, `npm run check:doctoral-writing`, `npm run check:integrations`, plus le groupe `check:*` du module modifié. Toute modification de comportement s'accompagne d'un test de contrat appelé par un script `check:*` inclus dans `check:all`.

## Règles

- Ne jamais ajouter de secret, de jeton, de donnée de terrain ou d'information personnelle.
- Ne pas changer de comportement en même temps qu'on reformate : un commit de formatage ne modifie que la mise en forme, et les tests passent avant et après.
- Messages de commit `type(portée): résumé` avec un corps qui explique pourquoi ; une entrée en tête de `CHANGELOG` est ajoutée côté `Z:\AIOS` lors du rapatriement.
- Aucune génération ne doit inventer de source, citation ou donnée : le gateway sert une thèse.

## Tâches prévues

1. Reformater les fichiers minifiés (lignes de plusieurs milliers de caractères, par exemple `src/doctoral-sandbox-agent.mjs`, `src/document-reports.mjs`), un fichier par commit, sans changement de comportement.
2. Rendre portables les tests qui dépendent encore de chemins Windows.
3. Ajouter des tests là où un module n'en a pas.
