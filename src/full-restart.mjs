import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Redemarrage COMPLET d'AIOS, distinct de gateway-restart.mjs.
//
// gateway-restart.mjs arrete uniquement le processus node qui ecoute sur le
// port 8787, en supposant que ca suffit a remettre a zero tout l'etat. Ce
// module existe parce que ce n'est pas toujours vrai : un travailleur Python
// orphelin (document-report-worker.py, etc.) ou un bail de ressource
// incoherent dans resource-governor.json peuvent survivre a ce redemarrage
// cible et laisser la file de traitement documentaire bloquee en
// permanence, meme apres plusieurs "Redemarrer le gateway".
//
// Le script sous-jacent (scripts/full-restart-aios.ps1) arrete explicitement
// tous les processus node ET python d'AIOS par ligne de commande (Ollama
// compris, processus natif Windows distinct des conteneurs Docker),
// reinitialise le bail de ressource, redemarre GROBID, Open WebUI et la
// synthese vocale locale hors-ligne, puis relance tout via start-aios.ps1.
// Memes contraintes de conception que gateway-restart.mjs :
// processus detache (survit a la mort du gateway qui le lance), reponse HTTP
// envoyee avant l'arret, confirmation explicite obligatoire.

const SCRIPT = path.join(__dirname, '..', 'scripts', 'full-restart-aios.ps1');
const LOG = 'Z:\\AIOS\\09_LOGS\\full-restarts.jsonl';
const DELAY_MS = 450;

function trace(entry) {
  if (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(LOG)) return;
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, JSON.stringify(entry) + '\n', 'utf8');
  } catch { /* une trace ne doit jamais empecher le redemarrage */ }
}

export function createFullRestart({ script = SCRIPT, delayMs = DELAY_MS, spawnImpl = spawn, platform = process.platform } = {}) {
  return {
    config() {
      return {
        available: platform === 'win32' && fs.existsSync(script),
        script,
        requires_confirmation: true,
        note: "Arrête tous les processus node et python d'AIOS (pas seulement le gateway), y compris Ollama, réinitialise le bail de ressource, redémarre GROBID, Open WebUI et la synthèse vocale locale hors-ligne, puis relance tout via start-aios.ps1. À utiliser quand « Redémarrer le gateway » seul ne suffit pas à débloquer la file de traitement.",
      };
    },

    request(input = {}) {
      if (input.confirm !== true) {
        throw new Error('confirmation explicite requise pour le redémarrage complet');
      }
      if (platform !== 'win32') {
        throw new Error(`redémarrage complet disponible uniquement sous Windows (plateforme détectée : ${platform})`);
      }
      if (!fs.existsSync(script)) {
        throw new Error(`script de redémarrage complet introuvable : ${script}`);
      }

      const requestedAt = new Date().toISOString();
      trace({ at: requestedAt, action: 'full_restart_requested', source: input.source || 'centre de contrôle', pid: process.pid });

      const timer = setTimeout(() => {
        try {
          const child = spawnImpl('powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
            { detached: true, stdio: 'ignore', windowsHide: true });
          // Trace la creation reelle du processus (avec son PID) : un silence
          // total dans le journal du script lui-meme (ce que Trace() ecrit
          // dans full-restart-aios.ps1) ne permettait pas de distinguer
          // "le script n'a jamais ete lance" de "le script a ete lance puis
          // tue avant sa premiere ligne" (ex. antivirus/EDR bloquant un
          // PowerShell detache sans fenetre qui arrete plusieurs processus).
          // Avec cette trace cote Node, un spawn qui reussit mais dont le
          // processus meurt tout de suite devient visible (exit trace
          // ci-dessous), au lieu de rester un echec totalement muet.
          trace({ at: new Date().toISOString(), action: 'full_restart_spawned', child_pid: child.pid ?? null });
          child.on('error', (error) => {
            trace({ at: new Date().toISOString(), action: 'full_restart_process_error', error: String(error.message || error) });
          });
          child.on('exit', (code, signal) => {
            trace({ at: new Date().toISOString(), action: 'full_restart_process_exit', code, signal });
          });
          child.unref();
        } catch (error) {
          trace({ at: new Date().toISOString(), action: 'full_restart_failed', error: String(error.message || error) });
        }
      }, delayMs);
      timer.unref?.();

      return {
        accepted: true,
        requested_at: requestedAt,
        delay_ms: delayMs,
        pid: process.pid,
        note: "Redémarrage complet lancé : arrêt de tous les processus AIOS (gateway, bots, travailleurs Python, Ollama), redémarrage de GROBID, Open WebUI et la synthèse vocale locale, puis relance intégrale. Compter jusqu'à 4 minutes avant le retour du gateway (démarrage à froid de Docker Desktop et rechargement des modèles GROBID compris).",
      };
    },
  };
}
