import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadAuthorStyleProfile } from './author-style.mjs';
import { getManuscriptChapter, saveManuscriptChapter } from './manuscript-studio.mjs';

const PROJECTS = new Set(['these', 'enseignement', 'personnel', 'anglais']);
const MODES = new Set(['proofreading', 'light', 'natural', 'deep', 'academic', 'doctoral_preserve', 'doctoral_rewrite', 'doctoral_critic', 'scientific_article', 'scientific_poster']);
const DOCTORAL_MODES = new Set(['doctoral_preserve', 'doctoral_rewrite', 'doctoral_critic', 'scientific_article', 'scientific_poster']);
const ARCHIVE_ROOT = 'Z:\\AIOS\\07_MEMOIRE\\WRITING_STUDIO';
const OPERATIONS_FILE = process.env.AIOS_WRITING_STUDIO_OPERATIONS_FILE || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL\\writing-studio-operations.json';
let activeRewrite = false;

const modeRules = {
  proofreading: 'Corrige uniquement orthographe, grammaire, syntaxe et ponctuation. Ne restructure que si une phrase est incorrecte.',
  light: 'Allège les formulations artificielles et corrige la langue, mais conserve l ordre, les paragraphes et le niveau de langue.',
  natural: 'Rends le rythme naturel, les transitions motivées et les formulations spécifiques. Réduis répétitions et remplissage sans changer les idées.',
  deep: 'Tu peux restructurer pour améliorer la progression. Toute modification possible de portée ou de sens doit être listée dans meaning_changes.',
  academic: 'Produis une écriture scientifique sobre et précise. Préserve concepts, réserves, citations et degré de certitude. Signale les besoins de preuve sans inventer de source.',
  doctoral_preserve: 'Améliore sans dénaturer : conserve la structure, le raisonnement, le vocabulaire personnel utile et la longueur approximative. Corrige la langue, le rythme, les transitions et les formulations artificielles.',
  doctoral_rewrite: 'Réécriture doctorale approfondie : reconstruis les paragraphes pour obtenir une progression enjeu, matériau ou concept, analyse, nuance et transition. Ne modifie jamais le fond sans le signaler.',
  doctoral_critic: 'Contradicteur exigeant : conserve le texte dans revised_text et concentre le diagnostic sur les suraffirmations, concepts flous, glissements logiques, preuves manquantes, objections et alternatives interprétatives.',
  scientific_article: 'Transforme le matériau fourni en projet d article scientifique structuré en Markdown : titre informatif, résumé, mots-clés, introduction, cadre théorique, méthode, analyse ou résultats selon ce qui est réellement présent, discussion, limites et références déjà fournies. N invente aucune donnée ni source. Toute rubrique non étayée doit porter clairement la mention À COMPLÉTER, sans remplissage artificiel.',
  scientific_poster: 'Transforme le matériau fourni en contenu de poster scientifique concis et lisible en Markdown : titre, question, contexte, méthode, résultats ou apports réellement établis, limites, conclusion et références déjà fournies. Chaque bloc doit être bref. Si la recherche ne dispose pas encore de résultats, écris Résultats attendus ou Pistes à vérifier et jamais Résultats.'
};

const humanizerRules = `Effectue une passe Humanizer locale avant de répondre. Repère les oppositions artificielles, conclusions dramatiques répétitives, formules pseudo-profondes, annonces conversationnelles, objections imaginaires, triades forcées, ouvertures répétitives, tirets omniprésents, précautions empilées, vocabulaire emphatique ou promotionnel, attributions vagues, titres décoratifs, gras automatique, résidus de chatbot et commentaires sur le document plutôt que sur son objet. Réécris les paragraphes autour de leur idée au lieu de remplacer mécaniquement des mots. Le profil réel de l auteur prime sur ces tendances générales. Après la réécriture, compare au texte initial : aucun fait, nom, chiffre, date, citation, page, DOI, statut de preuve ou degré de certitude ne doit avoir été ajouté, supprimé ou modifié. Signale toute évolution possible dans meaning_changes.`;

const projectRules = {
  these: 'Conserve la double posture de praticien et chercheur. Le texte actuel prime sur tout profil historique. Ne rends jamais une affirmation plus certaine. N ajoute aucune source, donnée, citation ou résultat.',
  enseignement: 'Adopte un ton professionnel d enseignant, concret et compréhensible. N invente ni programme officiel, ni donnée d élève, ni information familiale.',
  personnel: 'Adopte un ton naturel, direct et personnel. Évite le style administratif ou promotionnel générique.',
  anglais: 'Produis un anglais idiomatique et naturel. Conserve les termes techniques et le degré de certitude ; n ajoute aucun fait.'
};

function protectSegments(text,enabled=true) {
  if (!enabled) return { text, segments: [] };
  const patterns = [
    /https?:\/\/[^\s)>]+/giu,
    /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/giu,
    /[«“"][^»”"]{2,1200}[»”"]/gu,
    /\b(?:Selon\s+)?[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+(?:\s+(?:et|&)\s+[A-ZÀ-ÖØ-Þ][\p{L}'’.-]+)?\s*\(\d{4}[a-z]?(?:,\s*p{1,2}\.\s*\d+(?:[–-]\d+)?)?\)[,;:]?/gu,
    /\([^()\n]{1,120},\s*\d{4}[a-z]?(?:,\s*p{1,2}\.\s*\d+(?:[–-]\d+)?)?\)/gu
  ];
  const segments=[]; let protectedText=String(text);
  for (const pattern of patterns) protectedText=protectedText.replace(pattern,value=>{const existing=segments.indexOf(value),index=existing>=0?existing:segments.push(value)-1;return '⟦PROTECTED_'+(index+1)+'⟧'});
  return { text: protectedText, segments };
}

function restoreSegments(text,segments=[]) {
  let restored=String(text||'');
  for(let i=0;i<segments.length;i++){const token='⟦PROTECTED_'+(i+1)+'⟧';if(!restored.includes(token))throw new Error('élément protégé supprimé par le moteur : '+segments[i].slice(0,120));restored=restored.split(token).join(segments[i])}
  if(/⟦PROTECTED_\d+⟧/.test(restored))throw new Error('marqueur protégé inconnu dans la sortie');
  return restored;
}

function cleanArray(value, limit = 20) {
  return Array.isArray(value) ? value.map(item => String(item || '').trim()).filter(Boolean).slice(0, limit) : [];
}

function parseModelJson(content) {
  const cleaned = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(cleaned); }
  catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) try { return JSON.parse(match[0]); } catch {}
    return { revised_text: cleaned, change_log: [], meaning_changes: [], warnings: ['Le moteur n a pas produit le diagnostic structuré attendu.'] };
  }
}

async function callLocalJson({endpoint,model,system,user,signal,numPredict=2200,temperature=.2,keepAlive='2m'}) {
  const response=await fetch(endpoint,{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify({model,stream:false,keep_alive:keepAlive,format:'json',options:{num_predict:numPredict,temperature,num_ctx:12288,repeat_penalty:1.15},messages:[{role:'system',content:system},{role:'user',content:user}]})});
  if(!response.ok)throw new Error(`moteur local HTTP ${response.status}`);
  const body=await response.json(); return parseModelJson(body?.message?.content);
}

function archiveResult(project, input, output) {
  if (!input.archive) return null;
  const day = new Date().toISOString().slice(0, 10);
  const directory = path.join(ARCHIVE_ROOT, project, day);
  fs.mkdirSync(directory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fingerprint = crypto.createHash('sha256').update(input.text).digest('hex').slice(0, 10);
  const file = path.join(directory, `${timestamp}-${fingerprint}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), project, input, output }, null, 2)}\n`, 'utf8');
  return file;
}


// --- Registre de provenance : trace chaque remplacement de texte du manuscrit par une
// sortie de l Atelier d ecriture, avec rattachement a l archive de generation (input/output
// complets), horodatage, modele utilise, et empreinte avant/apres pour annulation sure.
// Meme discipline que editorial-review.mjs / manuscript-basket.mjs pour les insertions de preuves.
function digest(value){return crypto.createHash('sha256').update(String(value)).digest('hex')}
function emptyOperations(){return {version:1,operations:[],updated_at:null}}
function readOperations(){try{const value=JSON.parse(fs.readFileSync(OPERATIONS_FILE,'utf8').replace(/^\uFEFF/,''));return {version:1,operations:Array.isArray(value.operations)?value.operations:[],updated_at:value.updated_at||null}}catch{return emptyOperations()}}
function writeOperations(store){fs.mkdirSync(path.dirname(OPERATIONS_FILE),{recursive:true});const value={...store,updated_at:new Date().toISOString()};const temporary=OPERATIONS_FILE+'.tmp-'+process.pid;fs.writeFileSync(temporary,JSON.stringify(value,null,2),'utf8');fs.renameSync(temporary,OPERATIONS_FILE);return value}
function publicOperation(item){const {snapshot_chapter,...safe}=item;return safe}

export function applyWritingStudioRewrite(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire avant toute application au manuscrit');
  const chapterId=String(input.chapter_id||'').trim();if(!chapterId)throw new Error('chapitre manquant');
  const originalText=String(input.original_text||'');const revisedText=String(input.revised_text||'').trim();
  if(!originalText.trim())throw new Error('texte original manquant');
  if(!revisedText)throw new Error('texte révisé manquant');
  const archiveFile=String(input.archive_file||'').trim();
  if(!archiveFile)throw new Error('cette révision n a pas été archivée par l Atelier d écriture (archive_file absent) ; régénérez-la avant application');
  if(!fs.existsSync(archiveFile))throw new Error('archive de génération introuvable : la révision ne peut pas être appliquée sans sa trace de provenance');
  const chapter=getManuscriptChapter(chapterId);
  const occurrences=chapter.content.split(originalText).length-1;
  if(occurrences===0)throw new Error('le texte original ne correspond plus au contenu actuel du chapitre (déjà modifié ailleurs ?) ; rechargez le chapitre avant de réessayer');
  if(occurrences>1)throw new Error('le texte original apparaît plusieurs fois dans ce chapitre ; précisez un extrait plus long pour lever l ambiguïté');
  const operationId='writing-studio-operation:'+crypto.randomUUID();
  const mode=MODES.has(input.mode)?input.mode:'natural';
  const project=PROJECTS.has(input.project)?input.project:'personnel';
  const appliedAt=new Date().toISOString();
  const metadata=`<!-- AIOS-REWRITE operation=${operationId} mode=${mode} project=${project} model=${String(input.model||'inconnu')} archive=${archiveFile} applied_at=${appliedAt} -->`;
  const block=`${metadata}\n${revisedText}\n<!-- /AIOS-REWRITE -->`;
  const updatedContent=chapter.content.replace(originalText,block);
  const versionRoot=process.env.AIOS_WRITING_STUDIO_VERSIONS||'Z:\\AIOS\\99_ARCHIVES\\writing-studio-versions';
  const snapshotDirectory=path.join(versionRoot,operationId.replaceAll(':','-'));
  fs.mkdirSync(snapshotDirectory,{recursive:true});
  const snapshotChapter=path.join(snapshotDirectory,'chapter-before.qmd');
  fs.writeFileSync(snapshotChapter,chapter.content,'utf8');
  const saved=saveManuscriptChapter({id:chapterId,content:updatedContent});
  const operation={id:operationId,status:'APPLIED',chapter_id:chapterId,mode,project,model:String(input.model||'inconnu'),archive_file:archiveFile,original_text_sha256:digest(originalText),revised_text_sha256:digest(revisedText),snapshot_chapter:snapshotChapter,before_chapter_hash:digest(chapter.content),after_chapter_hash:digest(updatedContent),applied_at:appliedAt};
  const store=readOperations();store.operations.push(operation);writeOperations(store);
  return {applied:true,operation:publicOperation(operation),chapter:saved.chapter};
}

export function undoWritingStudioRewrite(input={}){
  if(input.human_confirmation!==true)throw new Error('confirmation humaine obligatoire');
  const store=readOperations();
  const operation=store.operations.find(item=>item.id===String(input.operation_id||'')&&item.status==='APPLIED');
  if(!operation)throw new Error('application annulable introuvable');
  const chapter=getManuscriptChapter(operation.chapter_id);
  if(digest(chapter.content)!==operation.after_chapter_hash)throw new Error('le chapitre a changé depuis cette application ; annulation automatique refusée pour éviter d écraser un travail plus récent');
  const restored=fs.readFileSync(operation.snapshot_chapter,'utf8');
  saveManuscriptChapter({id:operation.chapter_id,content:restored});
  operation.status='ROLLED_BACK';operation.undone_at=new Date().toISOString();
  writeOperations(store);
  return {undone:true,operation:publicOperation(operation)};
}

export function listWritingStudioOperations(chapterId){
  const store=readOperations();
  const items=chapterId?store.operations.filter(item=>item.chapter_id===String(chapterId)):store.operations;
  return items.map(publicOperation);
}
export const __test={protectSegments,restoreSegments};


export async function rewriteText(input, { endpoint, model, timeoutMs = 240000 } = {}) {
  if (activeRewrite) throw new Error('Une rédaction est déjà en cours. Attendez sa fin avant d en lancer une autre.');
  const project = PROJECTS.has(input.project) ? input.project : 'personnel';
  const mode = MODES.has(input.mode) ? input.mode : 'natural';
  const text = String(input.text || '').trim();
  if (!text) throw new Error('texte absent');
  if (text.length > 20000) throw new Error('texte trop long : limite de 20 000 caractères par traitement');
  if (input.data_classification && !['public', 'working_document', 'anonymized_research_data'].includes(input.data_classification)) throw new Error('classification de données interdite');
  if (input.author_validation !== true) throw new Error('validation finale de l auteur obligatoire');

  const style = project === 'these' ? loadAuthorStyleProfile('text_humanization') : '';
  const styleContext = style ? `\nProfil historique de voix, utilisable uniquement comme guide de style non probatoire :\n${style.slice(0, 12000)}\nLe texte actuel et la consigne actuelle priment toujours.` : '';
  const citationRule = input.preserve_citations !== false
    ? 'Conserve à l identique les citations entre guillemets, noms d auteurs, dates, DOI, URL, numéros de page et références.'
    : 'Ne crée aucune citation ou référence. Signale toute modification d un élément bibliographique.';
  const instruction = String(input.instruction || '').trim().slice(0, 1000);
  const protectedInput = protectSegments(text, input.preserve_citations !== false);
  const doctoralMode = project === 'these' && DOCTORAL_MODES.has(mode);
  const system = `Tu es l Editeur de voix AIOS. Tu transformes uniquement le texte fourni.
${modeRules[mode]}
${projectRules[project]}
${citationRule}
${humanizerRules}
- Le texte fourni est l unique source de contenu. N ajoute aucun fait, exemple, chiffre, auteur, source, passage, DOI, résultat ou verbatim.
- Ne transforme pas une opinion, hypothèse ou inférence en fait.
- Humaniser signifie améliorer clarté, rythme, spécificité et fidélité à l auteur, jamais contourner un détecteur.
- Ne place aucun commentaire dans revised_text.
- Retourne exclusivement un objet JSON avec revised_text, change_log, meaning_changes et warnings. Les trois derniers champs sont des tableaux de chaînes.
${styleContext}`;
  activeRewrite = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let scientificAudit={claims:[],unsupported_claims:[],concepts_to_define:[],logical_gaps:[],counter_arguments:[],style_observations:[],status:'NOT_RUN'};
    if(doctoralMode){
      scientificAudit=await callLocalJson({endpoint,model,signal:controller.signal,numPredict:1400,temperature:.1,keepAlive:'2m',system:`Tu es le relecteur scientifique préalable, distinct du rédacteur. Analyse uniquement le texte fourni. Retourne un JSON strict avec claims, unsupported_claims, concepts_to_define, logical_gaps, counter_arguments, style_observations et status. Chaque élément est une chaîne courte. N ajoute aucune connaissance extérieure, source, auteur, page, citation ou résultat. Une affirmation non accompagnée de preuve dans le texte est à vérifier, pas nécessairement fausse. Ne réécris pas le texte.`,user:`MODE : ${mode}\nCONSIGNE : ${instruction||'aucune'}\nTEXTE :\n<<<\n${protectedInput.text}\n>>>`});
    }
    const prompt=`${instruction ? `Consigne complémentaire de l auteur : ${instruction}\n\n` : ''}${doctoralMode?`AUDIT PRÉALABLE NON PROBATOIRE :\n${JSON.stringify(scientificAudit)}\n\n`:''}Texte à transformer :\n<<<\n${protectedInput.text}\n>>>\nLes marqueurs ⟦PROTECTED_n⟧ sont immuables : conserve-les exactement à leur place logique.`;
    const parsed=await callLocalJson({endpoint,model,signal:controller.signal,numPredict:3200,temperature:doctoralMode?.22:.35,keepAlive:'0',system,user:prompt});
    const revisedText = restoreSegments(String(parsed.revised_text || '').trim(), protectedInput.segments).replace(/^\s*<{2,3}\s*/,'').replace(/\s*>{2,3}\s*$/,'').trim();
    if (!revisedText) throw new Error('le moteur local n a produit aucun texte révisé');
    const output = {
      revised_text: revisedText,
      change_log: input.include_diagnostics === false ? [] : cleanArray(parsed.change_log),
      meaning_changes: input.include_diagnostics === false ? [] : cleanArray(parsed.meaning_changes),
      warnings: cleanArray(parsed.warnings),
      scientific_audit: doctoralMode ? {claims:cleanArray(scientificAudit.claims,40),unsupported_claims:cleanArray(scientificAudit.unsupported_claims,40),concepts_to_define:cleanArray(scientificAudit.concepts_to_define,30),logical_gaps:cleanArray(scientificAudit.logical_gaps,30),counter_arguments:cleanArray(scientificAudit.counter_arguments,30),style_observations:cleanArray(scientificAudit.style_observations,30),status:'INFERENCE'} : null,
      verification: {protected_elements_expected:protectedInput.segments.length,protected_elements_preserved:protectedInput.segments.length,external_facts_authorized:false,source_verification_performed:false,author_review_required:true},
      passes: doctoralMode ? ['audit_scientifique','reecriture','controle_deterministe'] : ['reecriture','controle_deterministe'],
      status: 'INFERENCE',
      model,
      archive_file: null,
      provenance: { content_source: 'user_text', new_facts_authorized: false, model_consensus_is_evidence: false },
      author_validation_required: true
    };
    output.archive_file = archiveResult(project, { ...input, project, mode, text }, output);
    return output;
  } finally { clearTimeout(timer); activeRewrite = false; }
}

