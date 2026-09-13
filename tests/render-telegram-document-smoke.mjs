import path from 'node:path';
import {renderTelegramDocument} from '../src/telegram-documents.mjs';

const outputRoot = path.resolve(process.argv[2] || 'tests/output/unicode-smoke');
const document = await renderTelegramDocument({
  request: 'Prépare une fiche avec des caractères français',
  content: '# Vérification des accents\n\n## Objectif\n\nUne séance complète, vérifiable et adaptée aux élèves. L’enseignant prépare l’évaluation sans inventer de réponse.',
  project: 'enseignement',
  rendererPath: path.resolve('scripts/render-telegram-docx.py'),
  outputRoot
});

console.log(JSON.stringify({path: document.path, size: document.bytes.length, status: document.metadata.status}));
