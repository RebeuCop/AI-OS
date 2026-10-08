# Validation de l'instrument — couche épistémique d'AIOS

## Ce que fait cette suite, et ce qu'elle ne fait pas

Elle vérifie que les modules de la couche de preuve d'AIOS **refusent effectivement ce qu'ils déclarent refuser**. Le registre d'affirmations annonce par exemple, dans sa propre réponse (`list().policy`), cinq garanties : confirmation humaine obligatoire, pas de validation automatique, le consensus de modèles ne vaut pas preuve, provenance exigée pour tout statut VERIFIED, données brutes de participants interdites. La suite éprouve chacune de ces cinq garanties contre le code réel.

Elle ne dit rien de la justesse des jugements que tu portes dans le registre. Elle atteste du comportement de l'outil, pas de la qualité de l'analyse.

## Pourquoi c'est utile pour la thèse

Le chapitre de méthodologie affirmera des propriétés de l'instrument. Un rapporteur peut demander sur quoi ces affirmations reposent. La sortie de cette suite est une attestation datée et rattachée à un commit : « au 8 octobre 2026, sur le commit `86b6c7a`, les N propriétés suivantes sont vérifiées, par la méthode suivante, avec les limites suivantes ». C'est reproductible : n'importe qui disposant du dépôt relance la commande et obtient le même tableau.

C'est aussi ce qui distingue « j'ai utilisé des outils d'IA » de « j'ai construit et validé un instrument », qui est une contribution bien plus défendable.

## Lancer la suite

```
cd Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway
node evals/run-evals.mjs
```

L'attestation est écrite dans `04_ANALYSES/VALIDATION_INSTRUMENT/` (horodatée, plus une copie `derniere-validation.json`), au format JSON et Markdown. `--no-write` affiche sans écrire. Le code de sortie est 1 en cas d'échec, ce qui permet de brancher la suite sur un contrôle automatique plus tard.

Le chemin de sortie par défaut est un chemin Windows, correct sur la machine qui fait tourner AIOS. Lancée depuis un environnement non-Windows, la suite refuse d'écrire et le signale, plutôt que de créer un répertoire au nom littéral `Z:\AIOS\...` — c'est ce qui s'est produit lors de la première exécution de vérification. Dans ce cas, préciser la destination :

```
AIOS_EVAL_REPORT_DIR=/chemin/valide node evals/run-evals.mjs
```

## Vérifier que la suite a des dents

Une suite qui passe tout du premier coup peut ne rien tester. Avant de se fier à une attestation, il faut avoir vérifié au moins une fois que la suite détecte une régression réelle. Procédure, sur une **copie** du code (jamais sur `src/` en place) :

```
cp -r src evals /tmp/mutation-test/ && cd /tmp/mutation-test
# retirer l'exigence de confirmation humaine à la création
sed -i "s/function create(input={}){if(input.human_confirmation!==true)throw new Error('confirmation humaine explicite obligatoire');/function create(input={}){/" src/claim-registry.mjs
node evals/run-evals.mjs --no-write
```

Résultat attendu : `CR-01` passe en `ÉCHEC` avec le motif « aucun refus : l'opération a été acceptée alors qu'elle devait être refusée ». Fait le 8 octobre 2026 sur deux mutations (confirmation humaine, et provenance exigée pour VERIFIED) : les deux ont été détectées, sur les cas attendus.

Observation utile de cet essai : `CR-13`, qui vérifie que la politique est *déclarée*, continuait de passer pendant que son application était supprimée du code. C'est précisément l'écart entre déclaration et application que cette suite existe pour fermer — et la raison pour laquelle une politique annoncée dans une réponse d'API ne constitue pas une garantie.

La suite est **volontairement indépendante** de `npm run check` : cette chaîne est un script unique de ~90 vérifications déjà identifié comme fragile, et il n'est pas souhaitable d'y ajouter une dépendance avant sa refonte.

## Garanties de confinement

Aucun cas ne lit ni n'écrit de donnée réelle. Les chemins de travail des modules (`AIOS_CLAIM_REGISTRY_FILE`, `AIOS_EVIDENCE_WORKSHOP_FILE`, `AIOS_RAG_INDEXES`) sont redirigés vers un répertoire temporaire **avant** le chargement des modules, et chaque fichier de cas vérifie cette redirection via sa fonction `guard()` : si l'atelier de preuves pointait encore sur `07_MEMOIRE`, tous ses cas sont marqués ignorés plutôt qu'exécutés. Les dépendances externes (chargeur de rapports, résolveur de bibliothèque, fournisseur de preuves) sont injectées sous forme de fixtures.

Un cas qui ne peut pas s'exécuter est compté **ignoré**, jamais vérifié : une attestation affichant 100 % en passant des cas sous silence serait pire qu'inutile.

## Ajouter un cas

Un fichier `cases/<module>.evals.mjs` exporte :

- `module_under_test` — le chemin du module éprouvé ;
- `declared_properties` — les garanties que le module annonce lui-même ;
- `guard(ctx)` *(facultatif)* — vérification de confinement, exécutée avant les cas ; lève une erreur pour les faire tous ignorer ;
- `cases` — un tableau de `{ id, property, statement, run(ctx) }`.

`statement` est l'énoncé en langue naturelle de la propriété vérifiée : c'est lui qui apparaît dans l'attestation, et il doit pouvoir être lu par quelqu'un qui n'ouvrira pas le code. `run` renvoie une chaîne décrivant ce qui a été observé — typiquement le message de refus obtenu —, lève une erreur en cas d'échec, ou appelle `skip(raison)`.

Les aides d'assertion sont dans `lib.mjs`. `expectThrow` échoue si l'opération est acceptée **ou** si elle est refusée pour un autre motif que celui attendu : un refus accidentel ne doit pas pouvoir passer pour une garantie appliquée.
