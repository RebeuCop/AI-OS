# AIOS Gateway — démarrage demain

Cette passerelle relie les messageries autorisées au modèle local AIOS (`Ollama`). Elle ne lit aucun fichier, ne modifie aucun projet et ne transmet aucune donnée de recherche hors de l'ordinateur. Les clés ne doivent jamais être copiées dans `Z:\AIOS` : elles restent dans des variables d'environnement de la session ou dans un fichier local hors du projet.

## Choix de déploiement

- **Telegram** est le canal mobile prioritaire : le long polling fonctionne sans ouvrir de port Internet.
- **Discord** est le poste de pilotage, notamment sur Mac : le bot peut être utilisé depuis l'application Discord installée sur macOS, tandis que la passerelle continue de tourner sur ce PC Windows.
- Le PC doit rester allumé pour que les deux bots répondent. L'accès ne s'active que pour les identifiants utilisateur explicitement listés.

## Mise en route

1. Copier `config/aios-gateway.example.json` dans un emplacement local hors de `Z:\AIOS`, par exemple `%LOCALAPPDATA%\AIOS\gateway.json`.
2. Indiquer vos identifiants Telegram et/ou Discord autorisés dans les listes correspondantes. Une liste vide bloque volontairement toute conversation.
3. Définir `TELEGRAM_BOT_TOKEN` et/ou `DISCORD_BOT_TOKEN` dans la session où vous démarrez le service. Créez les bots dans BotFather et le portail développeur Discord ; n'envoyez jamais les tokens dans le chat.
4. Pour Discord, activer l'intent **Message Content** du bot et l'inviter sur votre serveur avec les droits de lecture/envoi de messages.
5. Lancer `scripts/start.ps1`. Vérifier d'abord avec `npm run check`.

Les messages doivent commencer par `!aios` sur Discord. Sur Telegram, les messages autorisés sont pris en charge directement. Les commandes `!aios help` et `!aios status` ne contactent pas le modèle.

## Limites de cette première version

- Elle est conversationnelle : elle ne donne aucun droit d'écriture sur les fichiers, e-mails, calendriers ou données de recherche.
- Les contenus envoyés à la messagerie sont remis au modèle local. Ne pas envoyer de données de participants, consentements ou informations personnelles sensibles.
- La réponse factuelle garde les règles AIOS : provenance, incertitude explicite et absence d'invention. Une recherche web ou documentaire reste à brancher ultérieurement avec son contrôle de preuve.

Appairage Telegram : activez pairing_enabled, definissez AIOS_TELEGRAM_PAIRING_CODE localement, puis envoyez /pair votre-code au bot. L identifiant associe est conserve dans %LOCALAPPDATA%\AIOS\gateway-state.json, hors du projet de recherche.


## Demarrage Telegram simplifie

Lancez scripts\\start-telegram.ps1. Le script prepare la configuration hors de Z:\\AIOS, demande le jeton localement sans le sauvegarder, puis active l appairage du telephone.


## Modes de projet

Sur Telegram, envoyez /projet these, /projet enseignement, /projet personnel ou /projet technique. Le choix est conserve localement pour votre compte Telegram et adapte uniquement les consignes de reponse ; aucun fichier de projet n est lu ni modifie.


## Trois bots, trois contextes

- `central` : IAElyesBot, organisation generale et personnel.
- `these` : bot reserve au travail doctoral et aux exigences de preuve documentaire.
- `enseignement` : bot reserve aux cours, sequences et adaptations pedagogiques.

Creer les deux nouveaux bots dans BotFather, sans accent dans leur identifiant, par exemple `AITheseElyesBot` et `AIEnseignementElyesBot`. Puis ouvrir une fenetre PowerShell par bot et lancer :

```powershell
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-bot.ps1" central
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-bot.ps1" these
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-bot.ps1" enseignement
```

Chaque bot utilise un fichier de configuration et un appairage distincts dans `%LOCALAPPDATA%\AIOS\bots`, hors des donnees de recherche.

## Extraction bibliographique locale avec GROBID

AIOS utilise GROBID `0.9.1-crf` pour extraire localement les métadonnées et les références bibliographiques des PDF. Le service écoute uniquement sur `127.0.0.1:8070`, n'utilise pas le GPU et la consolidation réseau Crossref est désactivée afin de ne pas transmettre le contenu de la bibliothèque.

```powershell
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\start-grobid.ps1"
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\stop-grobid.ps1"
```

Les nouveaux rapports documentaires sollicitent automatiquement GROBID. Les rapports PDF plus anciens sont enrichis progressivement en arrière-plan, un document à la fois, seulement lorsqu'aucun autre travail lourd n'est actif. Un statut `EMPTY` signifie que GROBID n'a trouvé aucune bibliographie structurée ; ce n'est ni une validation scientifique ni une erreur d'AIOS.

## AIOS Live et notes vocales Telegram

AIOS Live est accessible localement sur `http://127.0.0.1:8787/live` et depuis les appareils du tailnet sur `https://rebeucop-pc.taila12652.ts.net/aios-live`.

- La sphère lance une écoute avec détection locale du silence.
- Whisper transcrit sur ce PC, `gemma3:12b-it-q4_K_M` conduit le dialogue français, `mistral-nemo:latest` conduit le dialogue anglais et Remy produit la voix française.
- Les cerveaux Doctorat, École, Personnel et Anglais conservent des historiques séparés.
- Chaque tour AIOS Live est recopié vers le bot Telegram du cerveau sélectionné.
- Sur Telegram, une note vocale reçoit par défaut le texte transcrit, la réponse écrite et une réponse vocale.

Commandes Telegram :

- `/voix auto` : vocal entrant = réponse vocale ; texte entrant = réponse texte.
- `/voix on` ou `/voix off` : force ou désactive la réponse vocale.
- `/mode discussion` : dialogue naturel et contradictoire ; `/mode travail` : orchestration approfondie.
- `/memoire` : affiche l’espace mémoire actif.
- `/nouvelle` : ouvre une nouvelle conversation sans supprimer l’ancienne archive.

Les archives sont cloisonnées sous `Z:\AIOS\07_MEMOIRE\CONVERSATIONS\telegram\<bot>\<cerveau>\<identifiant-haché>\<session>.jsonl`. Le bot et le cerveau font partie du chemin de séparation ; l’identifiant Telegram brut n’est pas utilisé comme nom de dossier.

## Demarrage automatique apres redemarrage

Lancez une seule fois `scripts\install-autostart.ps1` depuis PowerShell. Il demande les trois jetons, les chiffre avec le compte Windows courant dans `%LOCALAPPDATA%\AIOS\bots\telegram-secrets.clixml`, puis cree la tache `AIOS Telegram Gateway` au demarrage de votre session. Ollama est teste et demarre si besoin ; les trois bots sont ensuite lances discretement et leurs journaux restent dans `%LOCALAPPDATA%\AIOS\bots\logs`.

Open WebUI n est pas inclus dans cette automatisation a ce stade : Docker Desktop est actuellement arrete et aucun fichier de demarrage reproductible pour Open WebUI n a ete trouve dans `Z:\AIOS_RUNTIME\open-webui`.

Si le Planificateur de taches est refuse par Windows, nable-autostart.ps1 installe automatiquement un lanceur dans le dossier Demarrage du compte utilisateur. Les jetons ne sont pas redemandes.

