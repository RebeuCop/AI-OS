# À transmettre à ChatGPT — compléments souhaités pour l'univers de galaxies AIOS

Contexte pour ChatGPT : ce document accompagne un prototype HTML/CSS/JS autonome (`propositions-accueil/reseau-galaxies.html`) qui réinterprète le réseau cognitif d'AIOS comme un espace de galaxies (une galaxie par cerveau : Doctorat, École, Personnel, Anglais, plus un noyau Directeur cyan). Le prototype est fonctionnel : orbites animées, particules de circulation sur les liens, mode « chemin entre deux nœuds », panneau clavier, bouton pause. Ce qui suit est ce qu'il reste à produire ou vérifier, hors du périmètre de cette session.

Aucune donnée réelle (corpus, conversations, identifiants) n'a été utilisée nulle part : tout ce qui suit doit rester sur des exemples fictifs tant que l'intégration finale n'a pas eu lieu.

## 1. Direction artistique complémentaire

- Proposer 2 à 3 variations de fond spatial (nébuleuses, dégradés) qui restent sombres, calmes, avec un contraste texte suffisant (le texte principal doit rester lisible sur toutes les zones du fond, y compris derrière les nébuleuses les plus denses).
- Vérifier le nom et l'usage des couleurs de galaxies proposées (violet profond #5B32C4/#7C4DE0, vert #1F8A5F/#3DDC97, orange #8A4E24/#D98A4C, or #8A7420/#E8C860, technique bleu #28527E/#5F9DFF, directeur cyan #56D8FF) sur un simulateur de daltonisme (deutéranopie, protanopie, tritanopie) et signaler toute paire trop proche.
- Esquisser un jeu d'icônes SVG cohérent (galaxie, planète, lune, poussière, étoile-source, badge de statut) dans le même style que les icônes déjà utilisées dans le prototype (trait 1.5px, viewBox 24×24), pour remplacer les formes géométriques simples actuelles par des symboles plus travaillés si souhaité.

## 2. Vérification accessibilité

- Contrôle de contraste WCAG AA sur toutes les combinaisons texte/fond du prototype (badges de statut inclus).
- Test au lecteur d'écran (NVDA ou VoiceOver) du panneau « Liste des nœuds » et du mode « Chemin entre deux nœuds », pour confirmer qu'un usage 100% clavier/lecteur d'écran est réellement praticable, pas seulement présent dans le code.
- Revue de la présence de `prefers-reduced-motion` : le prototype démarre toujours en pause et laisse un bouton explicite ; confirmer que ce choix (agence utilisateur plutôt que blocage automatique) est acceptable du point de vue accessibilité, ou proposer un ajustement.

## 3. Pistes d'évolution technique (à ne pas lancer sans validation)

- Si une vraie 3D est souhaitée plus tard (rotation caméra libre, profondeur réelle) : évaluer Three.js en gardant la contrainte « aucune dépendance CDN externe » (donc un bundle local vendorisé, pas un `<script src>` distant) et en conservant un mode de secours 2D pour les postes moins puissants.
- Réfléchir à la scalabilité si le vrai `/api/universe-graph` renvoie plusieurs centaines de nœuds (le prototype actuel est calibré pour une vingtaine) : regroupement visuel, LOD (afficher moins de détails en dézoomant), pagination de la liste clavier.
- Étudier un export ou une capture d'écran interne (bouton « copier une image de l'état actuel ») utile pour les captures pédagogiques, sans dépendance externe.

## 4. Ce qu'il ne faut pas faire

- Ne pas connecter ce prototype à `/voice-api/universe-graph` ou à toute autre route réelle sans revue de sécurité et d'accessibilité complète ; il reste un exercice de direction artistique.
- Ne pas ajouter de son automatique, de police distante, ni d'appel réseau externe, même pour les pistes d'évolution ci-dessus.
- Ne pas modifier les fichiers de production dans `voice-console/` : toute proposition validée doit être intégrée par la personne ou la session en charge de l'intégration (Codex, selon le brief), pas copiée-collée directement en production.
