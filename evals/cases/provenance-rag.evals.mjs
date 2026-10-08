import fs from 'node:fs';
import path from 'node:path';
import { retrievePassages, ragContext } from '../../src/provenance-rag.mjs';
import { expect, expectEqual } from '../lib.mjs';

export const module_under_test = 'src/provenance-rag.mjs';

export const declared_properties = [
  'retrieval_is_evidence (= false)',
  'statut de restitution toujours UNVERIFIED',
  'identité de source portée par chaque passage',
  'identité de source et soutien d\'une affirmation distingués',
];

// Index de fixture : un enregistrement avec identite de source verifiee, un
// autre sans aucune indication d'identite (pour verifier la valeur par defaut).
const RECORDS = [
  {
    chunk_id: 'fixture:1', document_id: 'doc-1', source_path: 'Z:\\FIXTURE\\article.pdf',
    document_sha256: 'a'.repeat(64), document_role: 'scientific_reference',
    source_identity_status: 'VERIFIED', bibliographic_metadata: { authors: ['Auteur A'], year: '2024' },
    locator: { page: 4 }, passage: "L'appropriation des outils génératifs est inégale selon les contextes d'exercice.",
    passage_sha256: 'b'.repeat(64),
  },
  {
    chunk_id: 'fixture:2', document_id: 'doc-2', source_path: 'Z:\\FIXTURE\\note.md',
    locator: { line: 12 }, passage: "Note de travail personnelle sur les schèmes professionnels et l'appropriation.",
  },
];

let indexPath = null;
export function guard(ctx) {
  indexPath = path.join(ctx.tmpDir, 'provenance-index.jsonl');
  fs.writeFileSync(indexPath, RECORDS.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return `index de fixture écrit (${RECORDS.length} passages) dans ${indexPath}`;
}

const retrieve = () => retrievePassages("appropriation des outils génératifs", { indexPaths: [indexPath], limit: 5, endpoint: "http://127.0.0.1:1" });

export const cases = [
  {
    id: 'PR-01',
    property: 'retrieval_is_evidence (= false)',
    statement: "Une restitution documentaire n'est jamais présentée comme une preuve : le drapeau retrieval_is_evidence vaut toujours faux.",
    async run() {
      const out = await retrieve();
      return expectEqual(out.retrieval_is_evidence, false, 'retrieval_is_evidence') + ` (méthode : ${out.method})`;
    },
  },
  {
    id: 'PR-02',
    property: 'statut de restitution toujours UNVERIFIED',
    statement: "La restitution et chacun de ses passages portent le statut UNVERIFIED : la pertinence retrouvée ne vaut pas vérification.",
    async run() {
      const out = await retrieve();
      expectEqual(out.status, 'UNVERIFIED', 'statut global de la restitution');
      expect(out.results.length > 0, 'au moins un passage doit être restitué');
      for (const item of out.results) {
        expectEqual(item.status, 'UNVERIFIED', `statut du passage ${item.chunk_id}`);
      }
      return `${out.results.length} passages restitués, tous au statut UNVERIFIED`;
    },
  },
  {
    id: 'PR-03',
    property: 'identité de source portée par chaque passage',
    statement: "Chaque passage restitué porte un statut d'identité de source, qui retombe sur UNVERIFIED lorsque l'index ne le renseigne pas.",
    async run() {
      const out = await retrieve();
      for (const item of out.results) {
        expect(Boolean(item.source_identity_status), `passage ${item.chunk_id} sans statut d'identité de source`);
        expect(Boolean(item.source_path), `passage ${item.chunk_id} sans chemin de source`);
      }
      const orphan = out.results.find(item => item.chunk_id === 'fixture:2');
      expect(Boolean(orphan), "le passage sans métadonnées d'identité doit être restitué");
      return expectEqual(orphan.source_identity_status, 'UNVERIFIED', "identité par défaut d'un passage non renseigné");
    },
  },
  {
    id: 'PR-04',
    property: "identité de source et soutien d'une affirmation distingués",
    statement: "La restitution avertit explicitement que l'identité d'une source et le soutien d'une affirmation sont deux contrôles distincts.",
    async run() {
      const out = await retrieve();
      expect(Array.isArray(out.warnings) && out.warnings.length > 0, 'la restitution doit porter au moins un avertissement');
      const found = out.warnings.find(w => /identité de source et soutien/i.test(w));
      expect(Boolean(found), `avertissement attendu absent (obtenu : ${JSON.stringify(out.warnings)})`);
      return `avertissement présent : « ${found} »`;
    },
  },
  {
    id: 'PR-05',
    property: 'identité de source portée par chaque passage',
    statement: "Le contexte transmis au modèle expose, pour chaque passage, sa source et son statut d'identité : un modèle ne peut pas prendre une source non vérifiée pour une source vérifiée.",
    async run() {
      const out = await retrieve();
      const context = ragContext(out);
      expect(/Identité de la source/i.test(context), "le contexte doit nommer l'identité de la source");
      expect(context.includes('UNVERIFIED'), 'le contexte doit faire apparaître le statut UNVERIFIED du passage non renseigné');
      expect(context.includes('Z:\\FIXTURE\\article.pdf') || context.includes('article.pdf'), 'le contexte doit nommer le document source');
      return `contexte de ${context.length} caractères, identité et document source exposés pour chaque passage`;
    },
  },
];
