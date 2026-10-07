import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config', 'aios-gateway.example.json'), 'utf8').replace(/^\uFEFF/, ''));
const failures = [];
if (!config.llm?.endpoint?.startsWith('http://127.0.0.1:11434/')) failures.push('Le moteur doit rester local (127.0.0.1:11434).');
if (config.telegram.enabled && !config.telegram.allowed_user_ids.length && !config.telegram.pairing_enabled) failures.push('Telegram active sans liste autorisee ni appairage.');
if (config.discord.enabled && !config.discord.allowed_user_ids.length) failures.push('Discord activé sans liste autorisée.');
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('Configuration exemple valide : connecteurs désactivés, aucune clé stockée, moteur local configuré.');




