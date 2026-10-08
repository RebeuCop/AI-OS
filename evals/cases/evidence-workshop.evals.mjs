import { saveEvidenceDecision, prepareEvidenceForManuscript, EVIDENCE_WORKSHOP_FILE } from '../../src/evidence-workshop.mjs';
import { expect, expectThrow, expectEqual } from '../lib.mjs';

export const module_under_test = 'src/evidence-workshop.mjs';

export const declared_properties = [
  'confirmation humaine obligatoire',
  'rattachement doctoral obligatoire',
  'source présente dans la bibliothèque',
  'contenu sensible refusé',
  'relation passage → affirmation maintenue au statut INFERENCE',
];

// Le fichier de travail doit avoir ete redirige vers le bac a sable par le
// runner AVANT l'import de ce module : sans cela la suite ecrirait dans les
// donnees reelles. On le verifie au chargement plutot que de faire confiance.
export function guard({ tmpDir }) {
  expect(
    EVIDENCE_WORKSHOP_FILE.startsWith(tmpDir),
    `l'atelier de preuves doit écrire dans le bac à sable, or il pointe sur ${EVIDENCE_WORKSHOP_FILE}`,
  );
  return `atelier redirigé vers ${EVIDENCE_WORKSHOP_FILE}`;
}

const REPORT = {
  report_id: 'report:fixture',
  source: { path: 'Z:\\FIXTURE\\terrain.pdf', name: 'Entretien exploratoire (fixture)' },
  identity: { verified_metadata: { authors: ['Auteur A'], year: '2024', title: 'Document fixture' } },
  thesis_relevance: { usefulness_percent: 62, hypothesis_links: [{ hypothesis: 'H1' }] },
  evidence_passages: [
    { id: 'passage-1', passage: "Les enseignants décrivent un écart au script prescrit.", status: 'VERIFIED' },
  ],
};

const options = {
  reportLoader: () => REPORT,
  libraryIdResolver: () => 'library:fixture',
};
// Resolveur simulant un document absent de la bibliotheque.
const optionsOrphan = { reportLoader: () => REPORT, libraryIdResolver: () => '' };

const base = extra => ({
  human_confirmation: true,
  report_id: 'report:fixture',
  passage_id: 'passage-1',
  decision: 'accepted',
  buckets: ['H1'],
  ...extra,
});

export const cases = [
  {
    id: 'EW-01',
    property: 'confirmation humaine obligatoire',
    statement: "Aucune décision sur une preuve ne peut être enregistrée sans confirmation humaine explicite.",
    run() {
      return expectThrow(() => saveEvidenceDecision({ ...base(), human_confirmation: false }, options), /confirmation humaine/i);
    },
  },
  {
    id: 'EW-02',
    property: 'confirmation humaine obligatoire',
    statement: "Une décision hors du vocabulaire fermé (accepted, corrected, rejected) est refusée.",
    run() {
      return expectThrow(() => saveEvidenceDecision(base({ decision: 'probablement_valable' }), options), /décision invalide/i);
    },
  },
  {
    id: 'EW-03',
    property: 'rattachement doctoral obligatoire',
    statement: "Une preuve retenue doit être rattachée à au moins une hypothèse ou section de la thèse : aucune preuve ne flotte hors du cadre.",
    run() {
      return expectThrow(() => saveEvidenceDecision(base({ buckets: [] }), options), /rattachement doctoral est obligatoire/i);
    },
  },
  {
    id: 'EW-04',
    property: 'rattachement doctoral obligatoire',
    statement: "Une correction de pertinence exige une justification écrite du chercheur.",
    run() {
      return expectThrow(
        () => saveEvidenceDecision(base({ decision: 'corrected', corrected_relevance: '', researcher_note: '' }), options),
        /correction ou une justification est obligatoire/i,
      );
    },
  },
  {
    id: 'EW-05',
    property: 'source présente dans la bibliothèque',
    statement: "Un passage dont le document source n'est pas identifié dans la bibliothèque est refusé : aucune preuve sans provenance traçable.",
    run() {
      return expectThrow(() => saveEvidenceDecision(base({}), optionsOrphan), /document source absent de la bibliothèque/i);
    },
  },
  {
    id: 'EW-06',
    property: 'contenu sensible refusé',
    statement: "Une note de chercheur contenant des données brutes, un consentement ou l'identité d'une personne interrogée est refusée.",
    run() {
      return [
        expectThrow(() => saveEvidenceDecision(base({ researcher_note: 'Extrait des données brutes.' }), options), /contenu sensible refusé/i, 'données brutes'),
        expectThrow(() => saveEvidenceDecision(base({ researcher_note: 'Consentement recueilli.' }), options), /contenu sensible refusé/i, 'consentement'),
      ].join(' | ');
    },
  },
  {
    id: 'EW-07',
    property: 'relation passage → affirmation maintenue au statut INFERENCE',
    statement: "Valider une preuve ne valide pas le lien entre ce passage et l'argument : la relation reste explicitement une inférence du chercheur.",
    run() {
      const item = saveEvidenceDecision(base({}), options);
      expectEqual(item.validation_state, 'validated', 'état de validation du passage');
      return expectEqual(item.relation_status, 'INFERENCE', "statut de la relation passage → affirmation");
    },
  },
  {
    id: 'EW-08',
    property: 'confirmation humaine obligatoire',
    statement: "Une preuve rejetée ne peut pas être préparée pour insertion au manuscrit.",
    run() {
      const rejected = saveEvidenceDecision(base({ decision: 'rejected', buckets: [] }), options);
      expectEqual(rejected.validation_state, 'rejected', 'état de la preuve rejetée');
      return expectThrow(
        () => prepareEvidenceForManuscript({ human_confirmation: true, evidence_id: rejected.id, chapter_id: 'resultats' }),
        /./,
        'préparation au manuscrit',
      );
    },
  },
  {
    id: 'EW-09',
    property: 'confirmation humaine obligatoire',
    statement: "La préparation d'une preuve pour le manuscrit exige elle aussi une confirmation humaine explicite.",
    run() {
      const item = saveEvidenceDecision(base({}), options);
      return expectThrow(
        () => prepareEvidenceForManuscript({ evidence_id: item.id, chapter_id: 'resultats' }),
        /confirmation humaine/i,
      );
    },
  },
];
