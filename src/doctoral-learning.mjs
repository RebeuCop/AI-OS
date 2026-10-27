import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.AIOS_LEARNING_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\PILOTAGE_DOCTORAL';
const FILE = path.join(ROOT, 'learning.json');
const KINDS = new Set(['concept','hypothesis','method','author','article']);
const RESULTS = new Set(['forgot','hard','partial','easy']);
const STATUSES = new Set(['VERIFIED','PARTIAL','INFERENCE','UNVERIFIED','CONTRADICTED']);

// Supports pédagogiques de démarrage. Ce ne sont ni des définitions
// bibliographiques ni des affirmations vérifiées : la page l'indique toujours.
const STARTER_NOTIONS = [
  {name:'Genèse instrumentale',kind:'concept',explanation:'La notion invite à étudier comment une personne transforme progressivement un artefact en instrument pour agir. Pour la thèse, elle aide à ne pas réduire l’usage de l’IA à la simple présence d’un outil.',question:'Comment un enseignant transforme-t-il une IA disponible en instrument réellement utilisable dans son travail ?',links:['appropriation','instrumentalisation','instrumentation']},
  {name:'Instrumentalisation et instrumentation',kind:'concept',explanation:'Cette distinction permet d’observer simultanément la manière dont l’utilisateur adapte l’outil et celle dont les propriétés de l’outil orientent son activité.',question:'Dans un usage enseignant de l’IA, qu’est-ce qui relève de la transformation de l’outil et qu’est-ce qui relève de la transformation de l’activité ?',links:['genèse instrumentale','activité enseignante']},
  {name:'Appropriation',kind:'concept',explanation:'L’appropriation permet d’interroger le passage entre découverte, essai, adaptation, intégration et éventuel abandon d’un dispositif dans une pratique située.',question:'Quels indices permettraient de distinguer un simple essai d’une véritable appropriation de l’IA ?',links:['usages','non-usages','professionnalité']},
  {name:'Professionnalité enseignante',kind:'concept',explanation:'Cette notion conduit à étudier les savoirs, normes, valeurs, responsabilités et manières de juger qui structurent l’exercice du métier enseignant.',question:'Quelles dimensions de la professionnalité pourraient être renforcées, déplacées ou fragilisées par l’IA générative ?',links:['identité professionnelle','autonomie','jugement professionnel']},
  {name:'Travail prescrit et travail réel',kind:'concept',explanation:'La distinction aide à comparer ce qui est officiellement attendu avec ce que les enseignants font effectivement pour tenir les contraintes du quotidien.',question:'Où chercher les écarts entre les règles institutionnelles sur l’IA et les pratiques réelles des professeurs des écoles ?',links:['activité','régulation','contraintes']},
  {name:'Usages, non-usages et résistances',kind:'concept',explanation:'Ne pas utiliser un outil ne signifie pas nécessairement ignorer son existence. Le non-usage peut relever d’un choix, d’une contrainte, d’une difficulté ou d’une opposition argumentée.',question:'Comment distinguer empiriquement impossibilité, hésitation, désintérêt et résistance à l’IA ?',links:['appropriation','acceptabilité','controverses']},
  {name:'Acceptabilité',kind:'concept',explanation:'L’acceptabilité invite à examiner les conditions pratiques, sociales, éthiques et professionnelles sous lesquelles un dispositif est jugé envisageable ou non.',question:'Quels critères les enseignants mobilisent-ils pour juger qu’un usage de l’IA est acceptable ?',links:['confiance','utilité perçue','normes professionnelles']},
  {name:'Indice et variable',kind:'method',explanation:'Passer d’une notion générale à des indices observables aide à construire des dimensions d’enquête et à préparer les questions d’entretien ou de questionnaire.',question:'Quels indices observables pourraient rendre compte d’une appropriation de l’IA par un professeur des écoles ?',links:['opérationnalisation','dimensions','questionnaire']},
  {name:'Échantillon diversifié',kind:'method',explanation:'Un échantillon qualitatif diversifié cherche moins à reproduire statistiquement une population qu’à organiser la variation pertinente des situations étudiées.',question:'Quelles différences de territoire, d’ancienneté, de formation ou d’usage doivent apparaître dans votre terrain ?',links:['terrain','variation','entretiens']},
  {name:'Saturation analytique',kind:'method',explanation:'La saturation constitue un repère de terrain lorsque de nouveaux matériaux n’apportent plus de dimensions suffisamment nouvelles à l’analyse en cours.',question:'Quels critères concrets permettraient de décider que de nouveaux entretiens apportent encore quelque chose ?',links:['entretiens','codage','échantillonnage']},
  {name:'Réflexivité',kind:'concept',explanation:'La réflexivité consiste à examiner comment la position, l’expérience et les choix du chercheur participent à la production et à l’interprétation des données.',question:'Comment votre double posture de professeur des écoles et de doctorant influence-t-elle l’accès au terrain et l’analyse ?',links:['positionnement','méthodologie','double posture']},
  {name:'Hypothèse et proposition analytique',kind:'hypothesis',explanation:'Une hypothèse organise une attente susceptible d’être confrontée au terrain ; une proposition analytique peut émerger ou se préciser au cours de l’analyse qualitative.',question:'Qu’est-ce qui, dans votre formulation actuelle, pourra réellement être soutenu, nuancé ou contredit par le terrain ?',links:['problématique','terrain','preuve']}
];

function atomicWrite(value) {
  fs.mkdirSync(ROOT,{recursive:true});
  const temporary = `${FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary,`${JSON.stringify(value,null,2)}\n`,'utf8');
  fs.renameSync(temporary,FILE);
}
function ensure() { if (!fs.existsSync(FILE)) atomicWrite({version:1,concepts:[],sessions:[]}); }
function read() {
  ensure();
  try { const value=JSON.parse(fs.readFileSync(FILE,'utf8')); return {version:1,concepts:Array.isArray(value.concepts)?value.concepts:[],sessions:Array.isArray(value.sessions)?value.sessions:[]}; }
  catch { return {version:1,concepts:[],sessions:[]}; }
}
function text(value,limit=5000){return String(value??'').trim().slice(0,limit)}
function list(value,limit=30){return Array.isArray(value)?[...new Set(value.map(v=>text(v,180)).filter(Boolean))].slice(0,limit):[]}
function safeUrl(value){try{const u=new URL(text(value,1200));return ['http:','https:'].includes(u.protocol)?u.toString():''}catch{return ''}}
function conceptId(kind,name){return `learn-${crypto.createHash('sha256').update(`${kind}:${name.toLowerCase().replace(/\s+/g,' ')}`).digest('hex').slice(0,14)}`}
function isoDateAfter(days){const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()+days);return date.toISOString()}
function due(item){return !item.review?.next_review_at || new Date(item.review.next_review_at).getTime()<=Date.now()}
function localDay(date=new Date()){return new Intl.DateTimeFormat('fr-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(date)}
function dayIndex(day){return [...day].reduce((sum,char)=>sum+char.charCodeAt(0),0)}
function sourceFrom(input){
  const status=STATUSES.has(input.source_status)?input.source_status:'UNVERIFIED';
  const source={status,source_id:text(input.source_id,200)||null,title:text(input.source_title,600)||null,author:text(input.source_author,300)||null,page:text(input.source_page,80)||null,passage:text(input.source_passage,5000)||null,doi:text(input.source_doi,300)||null,url:safeUrl(input.source_url)||null};
  if(status==='VERIFIED' && (!(source.source_id||source.doi||source.url)||!source.passage)) throw new Error('VERIFIED exige une source identifiable et un passage exact');
  return source;
}
function promptFor(item){
  if(item.kind==='hypothesis')return `Quelles observations pourraient soutenir ou contredire l’hypothèse « ${item.name} » ?`;
  if(item.kind==='author')return `Quel est l’apport de ${item.name} à votre cadre théorique, avec vos propres mots ?`;
  if(item.kind==='method')return `Quand et pourquoi utiliseriez-vous « ${item.name} » dans votre enquête ?`;
  if(item.kind==='article')return `Quelle idée centrale retenez-vous de « ${item.name} » et à quelle hypothèse la reliez-vous ?`;
  return `Comment définiriez-vous « ${item.name} » avec vos propres mots, puis quel exemple donneriez-vous ?`;
}
function dailyNotion(concepts,date=new Date()){
  const day=localDay(date);const pending=concepts.filter(due);
  if(pending.length){
    const item=pending[dayIndex(day)%pending.length];
    return {date:day,mode:'consolidation',origin:'learning_card',id:item.id,name:item.name,kind:item.kind,explanation:item.aios_explanation||item.verified_definition||item.personal_definition||'Cette fiche est à consolider. Commencez par répondre à la question sans afficher vos notes.',question:item.question,links:[...(item.linked_hypotheses||[]),...(item.linked_concepts||[])],source:item.source,can_add:false,caveat:'La maîtrise déclarée ne constitue jamais une preuve documentaire.'};
  }
  const starter=STARTER_NOTIONS[dayIndex(day)%STARTER_NOTIONS.length];
  return {date:day,mode:'discovery',origin:'aios_starter',name:starter.name,kind:starter.kind,explanation:starter.explanation,question:starter.question,links:starter.links,source:{status:'UNVERIFIED',source_id:null,title:null,author:null,page:null,passage:null,doi:null,url:null},can_add:true,caveat:'Présentation pédagogique AIOS non probatoire : à relier ensuite à une source identifiable et à un passage contrôlé.'};
}

export function getLearningState(){
  const state=read();
  const concepts=[...state.concepts].sort((a,b)=>Number(due(b))-Number(due(a))||String(a.name).localeCompare(String(b.name),'fr'));
  const coachSessions=state.sessions.filter(session=>session.type==='daily_coach');
  return {daily_notion:dailyNotion(concepts),concepts,sessions:state.sessions.slice(-100).reverse(),counts:{total:concepts.length,due:concepts.filter(due).length,fragile:concepts.filter(c=>(c.mastery?.observed||0)<3).length,hypotheses:concepts.filter(c=>c.kind==='hypothesis').length,coach_sessions:coachSessions.length,coach_minutes:coachSessions.reduce((sum,session)=>sum+Number(session.duration_minutes||0),0)},policy:{local_storage:true,tailnet_access:true,public_internet:false,raw_participant_data_forbidden:true,mastery_is_evidence:false,daily_starters_are_evidence:false,source_statuses:[...STATUSES]}};
}

export function upsertLearningConcept(input){
  const name=text(input.name,600);if(!name)throw new Error('nom obligatoire');
  const kind=KINDS.has(input.kind)?input.kind:'concept';
  const state=read();const id=text(input.id,100)||conceptId(kind,name);const index=state.concepts.findIndex(c=>c.id===id);
  const current=index>=0?state.concepts[index]:null;const source=sourceFrom(input);const now=new Date().toISOString();
  const item={id,kind,name,personal_definition:text(input.personal_definition,6000),aios_explanation:text(input.aios_explanation,6000),verified_definition:text(input.verified_definition,6000),example:text(input.example,3000),counterexample:text(input.counterexample,3000),linked_hypotheses:list(input.linked_hypotheses),linked_concepts:list(input.linked_concepts),source,mastery:current?.mastery||{self_rating:0,observed:0,last_result:'new'},review:current?.review||{interval_days:0,next_review_at:now,last_review_at:null},question:text(input.question,1500)||promptFor({kind,name}),created_at:current?.created_at||now,updated_at:now};
  if(index>=0)state.concepts[index]=item;else state.concepts.push(item);atomicWrite(state);return item;
}

export function recordLearningReview(input){
  const id=text(input.id,100);const result=text(input.result,30);if(!RESULTS.has(result))throw new Error('résultat de rappel invalide');
  const state=read();const index=state.concepts.findIndex(c=>c.id===id);if(index<0)throw new Error('fiche introuvable');
  const item=state.concepts[index];const previous=Number(item.review?.interval_days||0);
  const intervals={forgot:1,hard:Math.max(2,Math.round(previous*1.25)),partial:Math.max(3,Math.round(previous*2)),easy:Math.max(7,Math.round(previous*3))};
  const delta={forgot:-1,hard:0,partial:1,easy:2};const observed=Math.max(0,Math.min(5,Number(item.mastery?.observed||0)+delta[result]));const now=new Date().toISOString();
  item.mastery={self_rating:Math.max(0,Math.min(5,Number(input.self_rating??item.mastery?.self_rating??0))),observed,last_result:result};
  item.review={interval_days:intervals[result],last_review_at:now,next_review_at:isoDateAfter(intervals[result])};item.updated_at=now;
  state.sessions.push({session_id:`session-${crypto.randomUUID()}`,concept_id:id,result,learner_answer:text(input.learner_answer,6000),reflection:text(input.reflection,3000),source_status:item.source.status,reviewed_at:now,next_review_at:item.review.next_review_at});
  atomicWrite(state);return {concept:item,session:state.sessions.at(-1)};
}

export function recordDailyCoachSession(input={}){
  const state=read();const now=new Date().toISOString();
  const answers=Array.isArray(input.answers)?input.answers.map(answer=>text(answer,6000)).slice(0,10):[];
  const session={session_id:`coach-${crypto.randomUUID()}`,type:'daily_coach',date:localDay(),started_at:text(input.started_at,80)||null,completed_at:now,duration_minutes:Math.max(0,Math.min(240,Number(input.duration_minutes)||0)),notion:text(input.notion,600)||null,hypothesis:text(input.hypothesis,40)||null,source:text(input.source,1200)||null,answers,completed_steps:Math.max(0,Math.min(10,Number(input.completed_steps)||answers.filter(Boolean).length)),status:'PEDAGOGICAL_TRACE',scientific_evidence:false};
  state.sessions.push(session);atomicWrite(state);
  const coachSessions=state.sessions.filter(item=>item.type==='daily_coach');
  return {success:true,session,summary:{sessions:coachSessions.length,minutes:coachSessions.reduce((sum,item)=>sum+Number(item.duration_minutes||0),0)},policy:{pedagogical_trace_only:true,scientific_evidence:false}};
}

export const LEARNING_FILES={ROOT,FILE};
