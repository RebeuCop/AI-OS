# Thesis Podcast / Podcast Lab — intégration AIOS

## Audit synthétique

AIOS utilise Node.js natif côté serveur et des pages HTML/CSS/JavaScript sans framework côté client. La bibliothèque, le lecteur documentaire, le RAG avec provenance, Ollama, le TTS local et la navigation commune existaient déjà : Podcast Lab les réutilise au lieu de créer une application séparée.

Les données sont conservées sous `Z:\AIOS\07_MEMOIRE\PODCASTS\episodes`. Les racines de données brutes, anonymisées et de consentements ne sont pas parcourues par le module.

## Workflow

Consigne et documents → passages RAG → plan → chapitres → transcript → contrôle des statuts → synthèse vocale par segments → assemblage MP3 → bibliothèque de podcasts.

Chaque épisode conserve `metadata.json`, `outline.json`, `sources.json`, `chapters.json`, `transcript.md`, les segments audio et `podcast.mp3`. Les chapitres et segments existants forment le cache de reprise.

## Accès

- Local : `http://127.0.0.1:8787/podcasts`
- Tailscale privé : `/podcasts` sur le domaine AIOS habituel.
- API locale : `/api/podcasts`
- API exposée par Tailscale Serve : `/voice-api/podcasts`

Les routes documentaires Podcast Lab acceptent le PC local ou une identité transmise par Tailscale Serve. Les mutations exigent aussi une origine cohérente. Le serveur AIOS reste lié à `127.0.0.1`.

## Fournisseurs vocaux

La passerelle AIOS Edge TTS est active par défaut et ne requiert aucune clé payante. Elle est appelée sur `127.0.0.1`, mais la synthèse Edge peut transmettre le segment vocal à Microsoft. ElevenLabs et OpenAI sont des options : ils ne remplacent pas le secours gratuit. Les secrets ne sont jamais retournés au navigateur.

### Activer ElevenLabs

Lancer une seule fois :

```powershell
& "Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway\scripts\configure-elevenlabs.ps1"
```

L’assistant valide la clé directement auprès d’ElevenLabs avec l’API actuelle `/v2/voices`, affiche les voix disponibles, permet d’en choisir jusqu’à quatre et propose trois modèles. La clé est enregistrée sous forme chiffrée par Windows dans `%LOCALAPPDATA%\AIOS\podcast-tts\secrets.clixml`. Seuls les identifiants de voix, le modèle choisi et la date de configuration figurent dans le fichier non secret voisin `config.json`.

Le script redémarre uniquement le portail AIOS identifié sur le port 8787, puis vérifie que l’option ElevenLabs est réellement disponible. Au prochain redémarrage du PC, `start-voice-console.ps1` recharge automatiquement le coffre pour le même compte Windows.

Variables optionnelles internes : `AIOS_ELEVENLABS_MODEL`, `OPENAI_API_KEY`, `AIOS_OPENAI_TTS_MODEL`, `AIOS_ALLOWED_TAILSCALE_USER`. La clé ElevenLabs ne doit pas être ajoutée manuellement au dépôt.

Un fournisseur externe reçoit uniquement le texte du segment vocal, jamais les documents sources ni l’index RAG.

## Limites connues

FFmpeg assemble les segments MP3 par concaténation de flux homogènes et FFprobe mesure la durée réelle. AIOS signale une durée inférieure à 70 % de la cible au lieu de remplir artificiellement. Si le binaire devient momentanément indisponible ou refuse un segment, AIOS conserve un repli binaire local pour ne pas perdre la production. Zotero et BibTeX ne sont pas actifs actuellement, mais le résolveur de sources est isolé pour permettre leur ajout futur.
