# Brief de direction artistique — Univers AIOS

Destinataire : Claude, rôle limité à la direction artistique et au prototypage visuel.

## Intention

Concevoir une identité visuelle cohérente pour un « univers cognitif » personnel, scientifique et futuriste. L'interface doit évoquer un observatoire vivant de la pensée, pas un tableau de bord d'entreprise ni un jeu vidéo générique.

Quatre espaces doivent rester immédiatement distinguables :

- doctorat : violet profond, exigeant et analytique ;
- professeur des écoles : vert lumineux, clair et accueillant ;
- personnel : orange chaleureux et discret ;
- anglais : or doux, dynamique et conversationnel.

Le cyan reste la couleur du Directeur AIOS qui relie les quatre cerveaux.

## Écrans à travailler

1. Portail « Mon univers AIOS ».
2. Réseau cognitif 3D interactif.
3. Interface conversationnelle et vocale Jarvis/Directeur.
4. English Coach.
5. État des services et accès rapides.

Prévoir chaque écran en ordinateur large et en téléphone vertical.

## Livrables attendus

- planche d'ambiance et principes visuels ;
- palette avec valeurs hexadécimales et usages ;
- échelle typographique ;
- composants : cartes, boutons, champs, navigation, états, alertes et panneaux de détail ;
- trois propositions de page d'accueil, dont une recommandée ;
- prototype HTML/CSS/JS ou React autonome sans API externe ;
- icônes originales en SVG ;
- règles d'animation avec durée et courbe ;
- version statique de secours lorsque la 3D est désactivée ;
- inventaire des fichiers remis.

## Contraintes non négociables

- Ne jamais inclure de corpus, conversation, adresse, jeton, identifiant ou donnée d'élève.
- Travailler uniquement avec des données fictives et les métadonnées fournies dans ce brief.
- Ne pas publier l'Artifact ni générer de lien public.
- Ne faire aucun appel réseau, aucune connexion Google et aucune télémétrie.
- Préserver les quatre cerveaux et leurs frontières visuelles.
- Gros caractères, contraste lisible et cibles tactiles d'au moins 44 px.
- Prévoir `prefers-reduced-motion` et une navigation clavier complète.
- Ne pas utiliser d'effet sonore automatique.
- Ne pas dépendre d'une police distante ; proposer des polices système ou des fichiers locaux libres.
- Aucune modification directe des fichiers de production AIOS.

## Fonctions existantes à ne pas casser

- routes : `/univers`, `/aios-3d`, `/english`, `/jarvis` et `/acces` ;
- endpoint en lecture seule : `/api/universe-graph` ;
- filtres par cerveau, recherche, zoom, rotation et sélection d'un nœud ;
- microphone local Whisper, partage d'écran volontaire et synthèse vocale ;
- fonctionnement ordinateur, macOS et iPhone via Tailscale ;
- absence de caméra et de contrôle du PC.

## Réseau cognitif

Le prototype doit rendre intelligibles plusieurs niveaux : Directeur, cerveaux, agents, skills, sources, concepts, hypothèses, théories, méthodes et services. Ne pas représenter toutes les relations avec la même intensité. Prévoir :

- profondeur ou regroupement visuel ;
- légende compacte ;
- recherche instantanée ;
- mode « chemin entre deux nœuds » ;
- mode « contexte doctoral » ;
- panneau expliquant pourquoi deux éléments sont reliés ;
- affichage clair du statut `VERIFIED`, `PARTIAL`, `INFERENCE`, `UNVERIFIED` ou `CONTRADICTED` lorsqu'il existe.

Une relation visuelle ne constitue jamais une preuve scientifique.

## Ton visuel

Élégant, calme, nocturne, immersif et lisible. Éviter les clichés Iron Man trop chargés, les néons permanents, les particules décoratives excessives et les petits textes. Les animations doivent expliquer une relation ou un changement d'état.

## Format de remise à AIOS

Remettre un dossier autonome comprenant les fichiers source, un export statique, les SVG, les tokens de design en JSON et une note expliquant les décisions. Ne pas écraser les fichiers existants. L'intégration, l'accessibilité, la sécurité et les tests seront réalisés ensuite par Codex.
