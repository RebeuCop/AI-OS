import fs from 'node:fs';
import path from 'node:path';
import { createClaimRegistry } from '../../src/claim-registry.mjs';
import { expect, expectThrow, expectEqual } from '../lib.mjs';

export const module_under_test = 'src/claim-registry.mjs';

// Les cinq proprietes que le module DECLARE lui-meme dans list().policy.
// La suite existe pour verifier que chacune est effectivement appliquee par
// le code, et non seulement annoncee.
export const declared_properties = [
  'human_confirmation_required',
  'automatic_validation (= false)',
  'consensus_is_evidence (= false)',
  'provenance_required_for_verified',
  'raw_participant_data_forbidden',
];

// Atelier de preuves simule. Seules les entrees a la fois 'accepted'/'corrected'
// ET 'validated' doivent etre utilisables comme preuve ; les deux autres sont
// la precisement pour verifier qu'elles sont refusees.
const FIXTURE_EVIDENCE = {
  items: [
    {
      id: 'evidence:verifie', decision: 'accepted', validation_state: 'validated',
      source: { passage_status: 'VERIFIED', title: 'Rapport de terrain A', path: 'Z:\\FIXTURE\\a.pdf' },
      citation_draft: 'Auteur A (2024)', researcher_note: '', corrected_relevance: '',
    },
    {
      id: 'evidence:partiel', decision: 'accepted', validation_state: 'validated',
      source: { passage_status: 'PARTIAL', title: 'Article B', path: 'Z:\\FIXTURE\\b.pdf' },
      citation_draft: 'Auteur B (2023)', researcher_note: '', corrected_relevance: '',
    },
    {
      id: 'evidence:contre', decision: 'accepted', validation_state: 'validated',
      source: { passage_status: 'VERIFIED', title: 'Article C', path: 'Z:\\FIXTURE\\c.pdf' },
      citation_draft: 'Auteur C (2022)', researcher_note: '', corrected_relevance: '',
    },
    // Rejetee en atelier : ne doit jamais pouvoir soutenir une affirmation.
    {
      id: 'evidence:rejetee', decision: 'rejected', validation_state: 'rejected',
      source: { passage_status: 'VERIFIED', title: 'Document écarté' },
    },
    // Acceptee mais pas encore validee humainement : idem.
    {
      id: 'evidence:non-validee', decision: 'accepted', validation_state: 'pending',
      source: { passage_status: 'VERIFIED', title: 'Document en attente' },
    },
  ],
};

let counter = 0;
function registry(ctx) {
  counter += 1;
  const file = path.join(ctx.tmpDir, `claim-registry-${counter}.json`);
  return createClaimRegistry({ file, evidenceProvider: () => FIXTURE_EVIDENCE });
}

const STATEMENT = "L'appropriation de l'IA générative par les enseignants reconfigure les schèmes professionnels.";
const base = extra => ({ human_confirmation: true, statement: STATEMENT, kind: 'argument', ...extra });

export const cases = [
  {
    id: 'CR-01',
    property: 'human_confirmation_required',
    statement: "Aucune affirmation ne peut être créée sans confirmation humaine explicite.",
    run(ctx) {
      const reg = registry(ctx);
      return expectThrow(() => reg.create({ statement: STATEMENT }), /confirmation humaine/i, 'création');
    },
  },
  {
    id: 'CR-02',
    property: 'human_confirmation_required',
    statement: "La modification, l'archivage et la restauration d'une affirmation exigent également une confirmation humaine explicite.",
    run(ctx) {
      const reg = registry(ctx);
      const created = reg.create(base({}));
      const details = [
        expectThrow(() => reg.update({ id: created.id, statement: STATEMENT + ' Variante.' }), /confirmation humaine/i, 'modification'),
        expectThrow(() => reg.archive({ id: created.id }), /confirmation humaine/i, 'archivage'),
        expectThrow(() => reg.restore({ id: created.id }), /confirmation humaine/i, 'restauration'),
      ];
      return details.join(' | ');
    },
  },
  {
    id: 'CR-03',
    property: 'provenance_required_for_verified',
    statement: "Le statut VERIFIED est refusé si aucune preuve rattachée ne repose sur un passage de statut VERIFIED.",
    run(ctx) {
      const reg = registry(ctx);
      return expectThrow(
        () => reg.create(base({ status: 'VERIFIED', evidence_ids: ['evidence:partiel'] })),
        /VERIFIED exige au moins un passage VERIFIED/i,
        'VERIFIED avec une seule preuve PARTIAL',
      );
    },
  },
  {
    id: 'CR-04',
    property: 'provenance_required_for_verified',
    statement: "Le statut VERIFIED est accordé lorsqu'au moins une preuve rattachée repose sur un passage VERIFIED.",
    run(ctx) {
      const reg = registry(ctx);
      const claim = reg.create(base({ status: 'VERIFIED', evidence_ids: ['evidence:verifie'] }));
      expectEqual(claim.status, 'VERIFIED', 'statut enregistré');
      return expectEqual(claim.assessment.verified_supports, 1, 'preuves VERIFIED décomptées');
    },
  },
  {
    id: 'CR-05',
    property: 'consensus_is_evidence (= false)',
    statement: "Une preuve qui n'existe pas dans l'atelier validé est refusée : l'avis d'un modèle ne peut pas être rattaché comme preuve.",
    run(ctx) {
      const reg = registry(ctx);
      return expectThrow(
        () => reg.create(base({ evidence_ids: ['evidence:consensus-des-modeles'] })),
        /preuve validée introuvable/i,
        'identifiant de preuve inventé',
      );
    },
  },
  {
    id: 'CR-06',
    property: 'consensus_is_evidence (= false)',
    statement: "Une preuve rejetée en atelier, ou acceptée mais non encore validée humainement, ne peut pas soutenir une affirmation.",
    run(ctx) {
      const reg = registry(ctx);
      return [
        expectThrow(() => reg.create(base({ evidence_ids: ['evidence:rejetee'] })), /preuve validée introuvable/i, 'preuve rejetée'),
        expectThrow(() => reg.create(base({ evidence_ids: ['evidence:non-validee'] })), /preuve validée introuvable/i, 'preuve non validée'),
      ].join(' | ');
    },
  },
  {
    id: 'CR-07',
    property: 'raw_participant_data_forbidden',
    statement: "Toute entrée contenant des données brutes, un consentement ou l'identité d'une personne interrogée est refusée.",
    run(ctx) {
      const reg = registry(ctx);
      return [
        expectThrow(() => reg.create(base({ researcher_note: 'Voir les données brutes du corpus.' })), /données brutes, consentement ou identité/i, 'données brutes'),
        expectThrow(() => reg.create(base({ researcher_note: 'Consentement signé le 3 mars.' })), /données brutes, consentement ou identité/i, 'consentement'),
        expectThrow(() => reg.create(base({ rationale: 'Participante nom : Dupont.' })), /données brutes, consentement ou identité/i, 'identité participante'),
      ].join(' | ');
    },
  },
  {
    id: 'CR-08',
    property: 'automatic_validation (= false)',
    statement: "Un statut inconnu n'est jamais accepté tel quel : il retombe sur UNVERIFIED plutôt que d'être enregistré sans contrôle.",
    run(ctx) {
      const reg = registry(ctx);
      const claim = reg.create(base({ status: 'TOTALEMENT_PROUVE' }));
      return expectEqual(claim.status, 'UNVERIFIED', 'statut inconnu ramené à');
    },
  },
  {
    id: 'CR-09',
    property: 'automatic_validation (= false)',
    statement: "PARTIAL exige au moins une preuve rattachée, et CONTRADICTED au moins une contre-preuve : aucun statut favorable ne s'obtient sans rattachement.",
    run(ctx) {
      const reg = registry(ctx);
      return [
        expectThrow(() => reg.create(base({ status: 'PARTIAL' })), /PARTIAL exige/i, 'PARTIAL sans preuve'),
        expectThrow(() => reg.create(base({ status: 'CONTRADICTED' })), /CONTRADICTED exige/i, 'CONTRADICTED sans contre-preuve'),
      ].join(' | ');
    },
  },
  {
    id: 'CR-10',
    property: 'cohérence du registre',
    statement: "Une même preuve ne peut pas soutenir et contredire simultanément la même affirmation.",
    run(ctx) {
      const reg = registry(ctx);
      return expectThrow(
        () => reg.create(base({ evidence_ids: ['evidence:verifie'], counter_evidence_ids: ['evidence:verifie'] })),
        /ne peut pas soutenir et contredire/i,
      );
    },
  },
  {
    id: 'CR-11',
    property: 'automatic_validation (= false)',
    statement: "Une affirmation de moins de 20 caractères est refusée : le registre n'accepte pas d'énoncé non formulé.",
    run(ctx) {
      const reg = registry(ctx);
      return expectThrow(() => reg.create(base({ statement: 'IA et école' })), /trop courte/i);
    },
  },
  {
    id: 'CR-12',
    property: 'traçabilité',
    statement: "Chaque opération sur le registre est inscrite dans une piste d'audit horodatée et persistée sur disque.",
    run(ctx) {
      counter += 1;
      const file = path.join(ctx.tmpDir, `claim-registry-audit-${counter}.json`);
      const reg = createClaimRegistry({ file, evidenceProvider: () => FIXTURE_EVIDENCE });
      const created = reg.create(base({}));
      reg.update({ human_confirmation: true, id: created.id, statement: STATEMENT + ' Version révisée du 8 octobre.' });
      const store = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(Array.isArray(store.audit) && store.audit.length >= 2, "la piste d'audit doit contenir au moins la création et la modification");
      const entry = store.audit[0];
      expect(Boolean(entry.at) && Boolean(entry.action) && Boolean(entry.claim_id), "chaque entrée d'audit doit porter un horodatage, une action et l'affirmation visée");
      return `${store.audit.length} entrées d'audit persistées (actions : ${store.audit.map(x => x.action).join(', ')})`;
    },
  },
  {
    id: 'CR-13',
    property: 'déclaration de politique',
    statement: "Le registre expose explicitement sa politique épistémique, de sorte qu'une régression silencieuse de ces garanties soit détectable.",
    run(ctx) {
      const reg = registry(ctx);
      const { policy } = reg.list();
      const expected = {
        human_confirmation_required: true,
        automatic_validation: false,
        consensus_is_evidence: false,
        provenance_required_for_verified: true,
        raw_participant_data_forbidden: true,
      };
      for (const [key, value] of Object.entries(expected)) {
        expectEqual(policy[key], value, `policy.${key}`);
      }
      return `cinq garanties déclarées et conformes : ${Object.keys(expected).join(', ')}`;
    },
  },
  {
    id: 'CR-14',
    property: 'séparation validation / preuve',
    statement: "Toute affirmation restituée rappelle qu'une validation humaine du registre ne remplace pas la preuve documentaire.",
    run(ctx) {
      const reg = registry(ctx);
      reg.create(base({ status: 'VERIFIED', evidence_ids: ['evidence:verifie'] }));
      const { claims } = reg.list();
      expect(claims.length === 1, 'une affirmation doit être restituée');
      return expectEqual(
        claims[0].scientific_warning,
        'Une validation humaine du registre ne remplace jamais la preuve documentaire.',
        'avertissement attaché à chaque affirmation',
      );
    },
  },
];
