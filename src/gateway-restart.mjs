import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Redemarrage du gateway depuis le gateway lui-meme.
//
// Particularite : le processus qui repond a la requete est celui que le
// script va arreter. Trois consequences qui commandent la conception :
//
// 1. Le processus enfant doit survivre a la mort de son parent, sinon il
//    serait emporte avec lui avant d'avoir relance quoi que ce soit : d'ou
//    detached + stdio ignore + unref.
// 2. La reponse HTTP doit partir AVANT l'arret, sinon l'interface reste
//    sans retour et l'utilisateur ne sait pas si l'action a ete prise. Le
//    declenchement est donc differe de quelques centaines de millisecondes,
//    le temps que la reponse soit ecrite sur le reseau.
// 3. L'action est irreversible a l'echelle de la session : elle exige une
//    confirmation explicite, comme les mutations du registre.

const SCRIPT = path.join(__dirname, '..', 'scripts', 'restart-voice-console.ps1');
const LOG = 'Z:\\AIOS\\09_LOGS\\gateway-restarts.jsonl';
const DELAY_MS = 450;

function trace(entry) {
  // LOG est un chemin Windows, correct sur la machine qui fait tourner AIOS.
  // Ailleurs (test, conteneur) il serait pris pour un nom de fichier
  // litteral -- « Z:\AIOS\... » est un nom valide sous Linux -- et creerait
  // un fichier parasite dans l'arborescence. On n'ecrit alors rien.
  if (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(LOG)) return;
  // Une trace de redemarrage ne doit jamais empecher le redemarrage.
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, JSON.stringify(entry) + '\n', 'utf8');
  } catch { /* sans effet */ }
}

export function createGatewayRestart({ script = SCRIPT, delayMs = DELAY_MS, spawnImpl = spawn, platform = process.platform } = {}) {
  return {
    config() {
      return {
        available: platform === 'win32' && fs.existsSync(script),
        script,
        requires_confirmation: true,
        note: "Arrête l'instance en écoute puis la relance par le script de démarrage, qui réinjecte les secrets TTS. Le rechargement est la seule façon de prendre en compte une route ajoutée dans src/.",
      };
    },

    request(input = {}) {
      if (input.confirm !== true) {
        throw new Error('confirmation explicite requise pour redémarrer le gateway');
      }
      if (platform !== 'win32') {
        throw new Error(`redémarrage disponible uniquement sous Windows (plateforme détectée : ${platform})`);
      }
      if (!fs.existsSync(script)) {
        throw new Error(`script de redémarrage introuvable : ${script}`);
      }

      const requestedAt = new Date().toISOString();
      trace({ at: requestedAt, action: 'restart_requested', source: input.source || 'centre de contrôle', pid: process.pid });

      // Differe : la reponse HTTP doit avoir quitte le processus avant que
      // le script ne l'arrete.
      const timer = setTimeout(() => {
        try {
          const child = spawnImpl('powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script],
            { detached: true, stdio: 'ignore', windowsHide: true });
          child.unref();
        } catch (error) {
          trace({ at: new Date().toISOString(), action: 'restart_failed', error: String(error.message || error) });
        }
      }, delayMs);
      timer.unref?.();

      return {
        accepted: true,
        requested_at: requestedAt,
        delay_ms: delayMs,
        pid: process.pid,
        note: "Redémarrage lancé. Le gateway va cesser de répondre quelques secondes, puis revenir sur le même port.",
      };
    },
  };
}
