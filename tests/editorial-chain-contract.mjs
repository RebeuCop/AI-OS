import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateSandboxMission} from '../src/doctoral-sandbox-agent.mjs';

const mission=validateSandboxMission({
  objective:'Rédiger une section doctorale sur la professionnalité enseignante.',
  section_type:'section',
  editorial_contract:{
    thesis_location:'Partie I, chapitre 2',
    argumentative_goal:'Montrer comment le concept permet de lire les transformations du métier.',
    required_elements:['définition','contre-argument'],
    excluded_elements:['résultats empiriques non recueillis'],
    author_material:'Je souhaite partir de ma double posture de praticien et de chercheur.'
  }
});

assert.equal(mission.editorial_contract.thesis_location,'Partie I, chapitre 2');
assert.equal(mission.editorial_contract.required_elements.length,2);
assert.equal(mission.editorial_contract.validation_mode,'HUMAN_BEFORE_CANONICAL_INSERTION');
assert.match(mission.editorial_contract.citation_style,/auteur-date/);

const js=fs.readFileSync(new URL('../voice-console/labo-doctoral.js',import.meta.url),'utf8');
const engine=fs.readFileSync(new URL('../src/doctoral-sandbox-agent.mjs',import.meta.url),'utf8');
assert.match(js,/Contrat de rédaction doctorale/);
assert.match(js,/editorial_contract:editorialContract\(\)/);
assert.match(engine,/pré-plan argumentatif/);
assert.match(engine,/HUMAN_BEFORE_CANONICAL_INSERTION/);
assert.match(engine,/contractText/);

console.log('editorial-chain-contract: OK');
