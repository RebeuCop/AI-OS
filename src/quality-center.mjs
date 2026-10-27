import os from 'node:os';
import {buildControlCenterState} from './system-control-center.mjs';
import {listLibrary} from './portal-data.mjs';
import {getLibraryRagStatus} from './document-reports.mjs';
import {getClaimRegistryState} from './claim-registry.mjs';
import {buildScientificReviewQueue} from './scientific-review-queue.mjs';
import {listDoctoralSandboxRuns} from './doctoral-sandbox-agent.mjs';

const severityWeight={critical:25,warning:10,attention:4,info:0};
const issue=(severity,domain,title,detail,url,action=null,steps=[])=>({id:`${domain}:${title}`.toLowerCase().replace(/[^a-z0-9:]+/g,'-'),severity,domain,title,detail,url,action,steps:steps.length?steps:['Ouvrir la page indiquée.','Examiner les éléments signalés avant toute validation.']});
function memoryState(){const total=os.totalmem(),free=os.freemem(),used=total-free,percent=total?Math.round(used/total*100):0;return {total_bytes:total,free_bytes:free,used_bytes:used,used_percent:percent,status:percent>=92?'CRITICAL':percent>=82?'WARNING':'HEALTHY'}}
function safe(provider,fallback,errors,name){try{return provider()}catch(error){errors.push({name,error:String(error.message||error).slice(0,500)});return fallback}}

export async function buildQualityCenterState(options={}){
  const errors=[];
  const control=await (options.controlProvider||buildControlCenterState)();
  const library=safe(options.libraryProvider||listLibrary,{files:[]},errors,'bibliothèque');
  const rag=safe(options.ragProvider||getLibraryRagStatus,{status:'UNKNOWN',pending:0,complete:0,errors:0,skipped:0,running:0},errors,'RAG');
  const claims=safe(options.claimProvider||getClaimRegistryState,{claims:[],counts:{}},errors,'affirmations');
  const review=safe(options.reviewProvider||buildScientificReviewQueue,{items:[],counts:{}},errors,'validation scientifique');
  const sandbox=safe(options.sandboxProvider||listDoctoralSandboxRuns,{runs:[]},errors,'miroir IA');
  const files=(library.files||[]).filter(item=>!item.virtual_reference&&item.document_role!=='analysis_report');
  // Translations, appropriation notes and Elyes' own texts are working tools.
  // Missing DOI/author data is not a bibliographic anomaly and must never
  // promote those files artificially to VERIFIED.
  const scientificFiles=files.filter(item=>item.document_role!=='working_document'&&(item.extension==='.pdf'||Boolean(item.doi)||(Array.isArray(item.authors)&&item.authors.length>0)||Boolean(item.external_url)));
  const reports={complete:scientificFiles.filter(x=>x.report_processing==='COMPLETE').length,pending:scientificFiles.filter(x=>['QUEUED','RUNNING',''].includes(x.report_processing)).length,errors:scientificFiles.filter(x=>x.report_processing==='ERROR').length,total:scientificFiles.length,working_documents_excluded:files.length-scientificFiles.length};
  const identity={verified:scientificFiles.filter(x=>x.source_identity_status==='VERIFIED').length,partial:scientificFiles.filter(x=>x.source_identity_status==='PARTIAL').length,unverified:scientificFiles.filter(x=>!x.source_identity_status||x.source_identity_status==='UNVERIFIED').length,working_documents_excluded:files.length-scientificFiles.length};
  const issues=[];
  for(const service of (control.services||[]).filter(x=>(x.required||x.expected)&&x.status!=='ONLINE'))issues.push(issue(service.required?'critical':'warning','services',`${service.label} indisponible`,service.note||'Le service attendu ne répond pas.','/controle',null,['Ouvrir Infrastructure et repérer ce service.','Cliquer sur sa relance ciblée si elle est proposée.','Si le service reste rouge, utiliser /relancer_aios dans le bot Personnel.']));
  if(reports.errors)issues.push(issue('critical','documents',`${reports.errors} rapport(s) en erreur`,'Ces documents ne peuvent pas alimenter correctement les analyses.','/bibliotheque','queue_reports',['Cliquer sur « Relancer les rapports en attente ».','Revenir dans la bibliothèque et contrôler les rapports encore marqués ERREUR.']));
  if(reports.pending)issues.push(issue(reports.pending>20?'warning':'attention','documents',`${reports.pending} rapport(s) à produire`,'Analyse documentaire incomplète ou en attente.','/bibliotheque','queue_reports',['Cliquer sur « Relancer les rapports en attente ».','Laisser le PC allumé pendant le traitement local.','Contrôler ensuite que le nombre en attente diminue.']));
  if(Number(rag.errors))issues.push(issue('critical','RAG',`${rag.errors} indexation(s) en erreur`,'La recherche documentaire peut ignorer certains documents.','/bibliotheque','queue_rag',['Cliquer sur « Relancer l’indexation documentaire ».','Vérifier ensuite le statut RAG des documents concernés.']));
  if(Number(rag.pending))issues.push(issue('warning','RAG',`${rag.pending} document(s) à indexer`,'Les nouveaux contenus ne sont pas encore tous interrogeables.','/bibliotheque','queue_rag',['Cliquer sur « Relancer l’indexation documentaire ».','Attendre la fin de l’indexation avant une analyse ou un podcast.']));
  if(identity.unverified)issues.push(issue('attention','provenance',`${identity.unverified} source(s) non vérifiée(s)`,'Leur identité bibliographique doit être contrôlée avant usage scientifique.','/bibliotheque',null,['Filtrer la bibliothèque sur UNVERIFIED.','Contrôler auteur, titre, année, DOI ou URL officielle.','Valider humainement seulement après comparaison avec le document original.']));
  if(Number(claims.counts?.without_evidence))issues.push(issue('warning','preuves',`${claims.counts.without_evidence} affirmation(s) sans preuve`,'Elles ne doivent pas être considérées comme établies.','/affirmations',null,['Ouvrir chaque affirmation signalée.','Ajouter un passage précis avec page ou la reclasser comme INFERENCE.','Ne valider que les affirmations réellement soutenues.']));
  if(Number(review.counts?.urgent))issues.push(issue('critical','validation',`${review.counts.urgent} validation(s) urgente(s)`,'Des contenus bloqués ou contradictoires demandent une décision humaine.','/validation-scientifique',null,['Traiter d’abord les éléments marqués urgents ou contradictoires.','Lire le passage source avant Accepter, Modifier ou Rejeter.']));
  if(Number(review.counts?.total))issues.push(issue('attention','validation',`${review.counts?.daily||Math.min(5,review.counts.total)} priorité(s) aujourd’hui · ${review.counts.total} en réserve`,'AIOS présente un lot quotidien court ; le reste demeure traçable sans vous submerger.','/validation-scientifique?daily=1',null,['Ouvrir la sélection du jour.','Contrôler au maximum 5 éléments en revenant au passage source.','Accepter, modifier ou rejeter chaque proposition après lecture de la source.']));
  const recentThreshold=Date.now()-7*86400000,activeRuns=(sandbox.runs||[]).filter(x=>!x.archived_at),failed=activeRuns.filter(x=>x.status==='FAILED'&&Date.parse(x.created_at||0)>=recentThreshold).length,running=activeRuns.filter(x=>['RUNNING','QUEUED'].includes(x.status)).length;
  if(failed)issues.push(issue('warning','miroir',`${failed} expérience(s) miroir interrompue(s)`,'Ces échecs restent isolés et n’affectent pas la thèse réelle.','/labo-doctoral',null,['Ouvrir le laboratoire doctoral.','Archiver les expériences inutiles.','Relancer uniquement celles dont le brouillon partiel mérite d’être poursuivi.']));
  if(control.storage?.status==='CRITICAL')issues.push(issue('critical','stockage','Disque presque plein',`${control.storage.free_label||'Peu d’espace'} disponible(s).`,'/controle',null,['Ouvrir Infrastructure et identifier les espaces volumineux.','Archiver ou déplacer les exports et anciens audios, sans supprimer les sources scientifiques.']));
  if(control.backups?.recent?.length===0)issues.push(issue('critical','sauvegardes','Aucune sauvegarde récente détectée','La continuité du projet n’est pas suffisamment garantie.','/controle',null,['Ouvrir Infrastructure.','Lancer une sauvegarde AIOS avant toute production longue.','Vérifier la date et la taille de la sauvegarde obtenue.']));
  for(const error of errors)issues.push(issue('warning','diagnostic',`Diagnostic ${error.name} incomplet`,error.error,'/qualite'));
  const order={critical:0,warning:1,attention:2,info:3};issues.sort((a,b)=>order[a.severity]-order[b.severity]||a.domain.localeCompare(b.domain,'fr'));
  const score=Math.max(0,100-issues.reduce((sum,x)=>sum+severityWeight[x.severity],0));
  return {generated_at:new Date().toISOString(),score,status:score>=90?'EXCELLENT':score>=75?'BON':score>=55?'A_SURVEILLER':'ACTION_REQUISE',issues,summary:{critical:issues.filter(x=>x.severity==='critical').length,warning:issues.filter(x=>x.severity==='warning').length,attention:issues.filter(x=>x.severity==='attention').length,documents:reports.total,documents_analyzed:reports.complete,rag_complete:Number(rag.complete)||0,claims:Number(claims.counts?.total)||0,review_queue:Number(review.counts?.total)||0,mirror_running:running},domains:{services:{overall:control.overall,online:control.summary?.online||0,total:control.summary?.services||0},documents:{reports,identity},rag,claims:claims.counts||{},review:review.counts||{},mirror:{failed,running,total:(sandbox.runs||[]).length},storage:control.storage,memory:memoryState(),backups:control.backups},quick_actions:[{id:'queue_reports',label:'Relancer les rapports en attente',scope:'documents',safe:true},{id:'queue_rag',label:'Relancer l’indexation documentaire',scope:'RAG',safe:true}],policy:{read_only_by_default:true,actions_local_only:true,no_service_restart:true,no_model_download:true,no_research_content_exposed:true,raw_field_data_scanned:false,human_scientific_validation_required:true}};
}

export const __test={memoryState};
