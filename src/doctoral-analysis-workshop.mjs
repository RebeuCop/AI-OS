import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {retrievePassages, ragContext} from './provenance-rag.mjs';
import {libraryIdForPath} from './portal-data.mjs';
import {enrichEvidencePassages} from './bilingual-evidence.mjs';

const DEFAULT_ROOT = 'Z:\\AIOS\\04_ANALYSES\\ATELIER_DOCTORAL';
const MODES = new Set(['architecture','cartographie','articulation','comparaison','critique','evolution']);
const WRITING_MODES = new Set(['clarifier','approfondir','structurer','transition','contre_argumenter','reformuler']);

function clean(value, limit = 8000) { return String(value ?? '').trim().slice(0, limit); }
function list(value, limit = 30) { return [...new Set((Array.isArray(value) ? value : []).map(item => clean(item, 1800)).filter(Boolean))].slice(0, limit); }
function safeMode(value) { return MODES.has(value) ? value : 'articulation'; }
function analysisId() { return `ANALYSE-${new Date().toISOString().replace(/[-:.TZ]/g,'').slice(0,14)}-${crypto.randomUUID().slice(0,8).toUpperCase()}`; }
function parseJson(value) {
  const raw = clean(value, 120000).replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try { return JSON.parse(raw); } catch { return {summary:raw, concepts:[], articulations:[], weaknesses:[], questions:[]}; }
}
function validStageShape(value,purpose) {
  if(!value || typeof value!=='object' || Array.isArray(value)) return false;
  if(purpose==='inventory') return typeof value.summary==='string' && ['documents','concepts','methods','hypotheses'].some(key=>Array.isArray(value[key]));
  if(purpose==='synthesis') return typeof value.executive_summary==='string' && ['document_readings','concepts','articulations','methods','hypotheses'].some(key=>Array.isArray(value[key]));
  if(purpose==='critique') return ['weaknesses','counter_arguments','missing_evidence','methodological_risks','jury_questions','next_actions'].some(key=>Array.isArray(value[key]));
  if(purpose==='architecture') return value.research_problem!==undefined && value.downstream_briefs && typeof value.downstream_briefs==='object';
  return true;
}
async function strictStage(chat,request,purpose) {
  let parsed=parseJson(await chat(request));
  if(validStageShape(parsed,purpose)) return parsed;
  const malformed=clean(JSON.stringify(parsed),6000);
  parsed=parseJson(await chat({...request,user:`${request.user}\n\nLa sortie précédente ne respectait pas le contrat JSON du stade ${purpose} :\n${malformed}\n\nRecommence intégralement. Retourne uniquement le JSON strict demandé, avec les rubriques exigées et les marqueurs de preuve RAG-n.`}));
  if(!validStageShape(parsed,purpose)) throw new Error(`sortie ${purpose} non conforme après une relance contrôlée`);
  return parsed;
}
function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value,null,2)}\n`, 'utf8');
  fs.renameSync(temporary,file);
}
function citationMap(retrieval) {
  return retrieval.results.map((item,index)=>({
    marker:`RAG-${index+1}`, chunk_id:item.chunk_id, document_id:item.document_id,
    source_path:item.source_path, locator:item.locator, passage:item.passage,
    library_id:libraryIdForPath(item.source_path),
    document_sha256:item.document_sha256, passage_sha256:item.passage_sha256,
    source_identity_status:item.source_identity_status || 'UNVERIFIED', support_status:'UNVERIFIED'
  }));
}

function analyticalClaims(value, trail='analysis', output=[]) {
  if(Array.isArray(value)) { value.forEach((item,index)=>analyticalClaims(item,`${trail}.${index}`,output)); return output; }
  if(!value || typeof value!=='object') return output;
  if(typeof value.claim==='string' || typeof value.action==='string' || typeof value.question==='string') {
    output.push({trail, text:clean(value.claim||value.action||value.question,1800), status:clean(value.status||'UNVERIFIED',30), markers:list(value.evidence_markers,60)});
  }
  for(const [key,item] of Object.entries(value)) if(key!=='evidence_markers') analyticalClaims(item,`${trail}.${key}`,output);
  return output;
}

function scientificAudit(synthesis,critique,citations) {
  const known=new Set(citations.map(item=>item.marker));
  const claims=analyticalClaims({synthesis,critique});
  const unsupported=[]; const invalid=[]; const status_counts={VERIFIED:0,PARTIAL:0,INFERENCE:0,UNVERIFIED:0,CONTRADICTED:0};
  for(const claim of claims){
    if(status_counts[claim.status]===undefined) status_counts.UNVERIFIED+=1; else status_counts[claim.status]+=1;
    const unknown=claim.markers.filter(marker=>!known.has(marker));
    if(unknown.length) invalid.push({...claim,unknown_markers:unknown});
    if(!claim.markers.length && claim.status!=='INFERENCE') unsupported.push(claim);
  }
  const supported=claims.filter(claim=>claim.markers.some(marker=>known.has(marker))).length;
  const source_paths=[...new Set(citations.map(item=>item.source_path).filter(Boolean))];
  const warnings=[];
  if(source_paths.length<2) warnings.push('Analyse fondée sur un seul document : aucune convergence interdocumentaire ne peut être établie.');
  if(!claims.length) warnings.push('Aucune affirmation structurée n’a pu être auditée : résultat incomplet à régénérer.');
  if(unsupported.length) warnings.push(`${unsupported.length} affirmation(s) sans marqueur de preuve explicite.`);
  if(invalid.length) warnings.push(`${invalid.length} affirmation(s) utilisent un marqueur de preuve inconnu.`);
  return {claim_count:claims.length,supported_claim_count:supported,coverage_percent:claims.length?Math.round(supported*100/claims.length):0,source_count:source_paths.length,source_paths,status_counts,unsupported_claims:unsupported,invalid_markers:invalid,warnings,decision:!claims.length||unsupported.length||invalid.length?'REVIEW_REQUIRED':'READY_FOR_HUMAN_REVIEW'};
}
export function validateDoctoralAnalysisInput(input={}) {
  const question=clean(input.question,6000);
  const documentIds=list(input.document_ids,40);
  const sourcePaths=list(input.source_paths,40);
  if(!question) throw new Error('question ou objectif obligatoire');
  if(!documentIds.length && !sourcePaths.length && input.use_library!==true) throw new Error('sélectionnez des documents ou autorisez la bibliothèque');
  return {question,document_ids:documentIds,source_paths:sourcePaths,use_library:input.use_library===true,mode:input.mode ? safeMode(input.mode) : 'architecture'};
}

export async function runDoctoralAnalysis(input={}, dependencies={}) {
  if(typeof dependencies.chat!=='function') throw new Error('moteur d’analyse absent');
  const validated=validateDoctoralAnalysisInput(input);
  const retrieve=dependencies.retrieve || retrievePassages;
  const id=analysisId(); const created_at=new Date().toISOString();
  const retrieval=await retrieve(validated.question,{
    endpoint:dependencies.endpoint, limit:Number(input.limit || 30),
    documentIds:validated.use_library ? [] : validated.document_ids,
    sourcePaths:validated.use_library ? [] : validated.source_paths
  });
  if(!retrieval.results.length) throw new Error('aucun passage retrouvé pour les sources choisies');
  const context=ragContext(retrieval);
  const header=`Analyse doctorale en sociologie et sciences de l’éducation. Objectif : ${validated.question}\nMode : ${validated.mode}.`;
  const common=`${header}${context}`;
  const inventory=await strictStage(dependencies.chat,{purpose:'inventory',maxTokens:2800,system:`Travaille uniquement à partir des passages fournis. Retourne du JSON strict avec summary, documents, concepts, methods, hypotheses, explicit_relations et uncertainties. Chaque élément important porte evidence_markers, un tableau de marqueurs RAG-n. N’invente ni auteur, page, citation ou résultat. Une relation non explicitement formulée dans les sources est absente à cette étape.`,user:common},'inventory');
  const synthesis=await strictStage(dependencies.chat,{purpose:'synthesis',maxTokens:4200,system:`Reconstruis le raisonnement comme le ferait un excellent directeur de thèse : commence par comprendre chaque document, puis explicite les relations sans les forcer. Retourne du JSON strict avec executive_summary, document_readings, concepts, articulations, theoretical_tensions, convergences, divergences, methods, hypotheses, thesis_uses, counterfactuals et open_questions. executive_summary est une explication dense mais lisible. Chaque objet des autres rubriques porte claim, evidence_markers et status. Pour thesis_uses, précise concrètement ce que cela change dans la problématique, les hypothèses, le terrain, le plan ou la rédaction. Pour methods, distingue la méthode réellement employée de celle seulement recommandée. status vaut VERIFIED, PARTIAL, INFERENCE, UNVERIFIED ou CONTRADICTED. VERIFIED est interdit sauf si le passage et l’identité documentaire le permettent explicitement. Les rapprochements intellectuels proposés doivent être INFERENCE. N’invente rien.`,user:`${common}\n\nINVENTAIRE FIDÈLE :\n${JSON.stringify(inventory)}`},'synthesis');
  const critique=await strictStage(dependencies.chat,{purpose:'critique',maxTokens:3000,system:`Agis comme un directeur de thèse exigeant, précis et intellectuellement honnête. Ne cherche pas seulement des défauts : teste la solidité de la chaîne argumentative, les définitions, la transférabilité des résultats et les explications concurrentes. Retourne du JSON strict avec weaknesses, counter_arguments, alternative_explanations, missing_evidence, methodological_risks, jury_questions et next_actions. Les next_actions doivent être concrètes, ordonnées et réalisables. Cite evidence_markers quand une critique dépend d’un passage. Distingue absence dans les extraits et absence dans la recherche. Ne valide pas automatiquement les idées du doctorant.`,user:`${header}\n\nSYNTHÈSE À AUDITER :\n${JSON.stringify(synthesis)}`},'critique');
  const architecture=await strictStage(dependencies.chat,{purpose:'architecture',maxTokens:4200,system:`Tu es l Architecte de raisonnement doctoral AIOS. À partir de l inventaire, de la synthèse et de la critique, produis un plan de pensée avant toute rédaction. Retourne du JSON strict avec research_problem, argumentative_chain, concept_system, hypothesis_matrix, method_alignment, contradictions, missing_evidence, writing_outline et downstream_briefs. argumentative_chain et writing_outline explicitent la fonction de chaque étape, pas seulement des titres. Chaque objet analytique porte claim, function, evidence_markers et status. Une relation construite ou proposée vaut INFERENCE. Une absence dans les extraits ne prouve pas une absence dans la littérature. downstream_briefs contient trois chaînes : writing, mirror et podcast. Aucun brief ne demande d inventer une source. N invente ni auteur, citation, page, résultat ou donnée.`,user:`${header}\n\nINVENTAIRE :\n${JSON.stringify(inventory)}\n\nSYNTHÈSE :\n${JSON.stringify(synthesis)}\n\nCONTRE-ANALYSE :\n${JSON.stringify(critique)}`},'architecture');
  const citations=await enrichEvidencePassages(citationMap(retrieval),{limit:24,endpoint:dependencies.endpoint});
  const output={id,created_at,mode:validated.mode,question:validated.question,scope:{document_ids:validated.document_ids,source_paths:validated.source_paths,use_library:validated.use_library},retrieval:{method:retrieval.method,count:retrieval.results.length},inventory,synthesis,critique,architecture,citations,scientific_audit:scientificAudit({synthesis,architecture},critique,citations),policy:{source_and_inference_separated:true,consensus_is_not_evidence:true,automatic_verified_forbidden:true,analysis_does_not_modify_sources:true,canonical_thesis_write:false,human_validation_required:true,bilingual_evidence:true,original_quote_is_citable:true,translation_is_citable:false}};
  const root=dependencies.root || DEFAULT_ROOT;
  writeAtomic(path.join(root,`${id}.json`),output);
  return output;
}

export function listDoctoralAnalyses({root=DEFAULT_ROOT,limit=50}={}) {
  if(!fs.existsSync(root)) return {analyses:[]};
  const analyses=fs.readdirSync(root).filter(name=>/^ANALYSE-.*\.json$/.test(name)).map(name=>{
    try { const value=JSON.parse(fs.readFileSync(path.join(root,name),'utf8')); return {id:value.id,created_at:value.created_at,mode:value.mode,question:value.question,retrieval:value.retrieval}; } catch { return null; }
  }).filter(Boolean).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,Math.max(1,Math.min(Number(limit)||50,200)));
  return {analyses};
}

export function getDoctoralAnalysis(id,{root=DEFAULT_ROOT}={}) {
  if(!/^ANALYSE-[A-Za-z0-9-]{12,50}$/.test(String(id||''))) throw new Error('identifiant invalide');
  const file=path.join(root,`${id}.json`);
  if(!fs.existsSync(file)) throw new Error('analyse introuvable');
  return JSON.parse(fs.readFileSync(file,'utf8'));
}

export async function generateDoctoralWritingProposal(input={}, dependencies={}) {
  if(typeof dependencies.chat!=='function') throw new Error('moteur d’écriture absent');
  const analysis=dependencies.analysis || getDoctoralAnalysis(clean(input.analysis_id,80),{root:dependencies.root||DEFAULT_ROOT});
  const draft=clean(input.draft,20000);
  if(draft.length<20) throw new Error('texte trop court : fournissez au moins 20 caractères');
  const mode=WRITING_MODES.has(input.mode)?input.mode:'clarifier';
  const instruction=clean(input.instruction,1800);
  const citations=(analysis.citations||[]).slice(0,60).map(item=>({marker:item.marker,passage:clean(item.passage_original||item.passage,1600),passage_original:clean(item.passage_original||item.passage,1600),passage_translation_fr:clean(item.passage_translation_fr,1600),translation_status:item.translation_status,translation_citable:false,library_id:item.library_id,source_path:item.source_path,locator:item.locator}));
  const known=new Set(citations.map(item=>item.marker));
  const system=`Tu es le copilote d’écriture doctorale AIOS. Tu proposes, tu ne remplaces jamais l’auteur.
- Préserve les idées, la prudence, la double posture praticien-chercheur et la voix du texte initial.
- N’invente aucun auteur, concept attribué, résultat, citation, page ou donnée.
- Toute addition factuelle ou théorique doit être soutenue par un marqueur RAG-n fourni. Sinon, insère exactement [À SOURCER].
- Les rapprochements intellectuels sont des propositions et doivent être signalés comme tels.
- Produis un texte doctoral naturel, précis et lisible, sans remplissage ni style générique.
- Retourne uniquement du JSON strict avec proposal, editorial_notes, unsupported_points, questions_for_author et source_anchors.
editorial_notes est un tableau d’objets {change,reason}; unsupported_points un tableau d’objets {claim,reason}; questions_for_author un tableau de chaînes; source_anchors un tableau d’objets {marker,use}.`;
  const user=`MODE : ${mode}\nCONSIGNE : ${instruction||'Améliorer ce passage sans en changer le sens.'}\nQUESTION DE L’ANALYSE : ${analysis.question}\nARCHITECTURE DE TRAVAIL NON PROBATOIRE : ${JSON.stringify(analysis.architecture||{})}\nSYNTHÈSE ACTIVE : ${JSON.stringify(analysis.synthesis||{})}\nSOURCES AUTORISÉES : ${JSON.stringify(citations)}\n\nTEXTE DE L’AUTEUR :\n<<<\n${draft}\n>>>`;
  const parsed=parseJson(await dependencies.chat({purpose:'writing',maxTokens:4200,system,user}));
  const anchors=(Array.isArray(parsed.source_anchors)?parsed.source_anchors:[]).map(item=>({marker:clean(item?.marker,40),use:clean(item?.use,1000)})).filter(item=>item.marker);
  const invalid_source_markers=anchors.filter(item=>!known.has(item.marker));
  const proposal=clean(parsed.proposal||parsed.revised_text||parsed.summary,40000);
  if(!proposal) throw new Error('aucune proposition produite');
  return {
    id:`ECRITURE-${crypto.randomUUID()}`,created_at:new Date().toISOString(),analysis_id:analysis.id,mode,original:draft,proposal,
    editorial_notes:(Array.isArray(parsed.editorial_notes)?parsed.editorial_notes:[]).slice(0,30),
    unsupported_points:(Array.isArray(parsed.unsupported_points)?parsed.unsupported_points:[]).slice(0,30),
    questions_for_author:list(parsed.questions_for_author,20),source_anchors:anchors.filter(item=>known.has(item.marker)),source_evidence:citations.filter(item=>anchors.some(anchor=>anchor.marker===item.marker)),
    source_audit:{known_markers:[...known],invalid_source_markers,review_required:invalid_source_markers.length>0||proposal.includes('[À SOURCER]')},
    policy:{proposal_not_evidence:true,original_untouched:true,no_fabricated_citation:true,author_validation_required:true,original_quote_is_citable:true,translation_is_citable:false}
  };
}
export const __test={parseJson,citationMap,scientificAudit,validStageShape};
