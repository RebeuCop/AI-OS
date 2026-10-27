import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {buildCourseCatalog} from './pixel-capsules.mjs';

export const PRINT_WORKSHOP_ROOT = process.env.AIOS_PRINT_WORKSHOP_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\APPRENTISSAGE_DOCTORAL\\FICHES_PAPIER';
const ITEMS_DIR = path.join(PRINT_WORKSHOP_ROOT, 'items');
const PACK_TYPES = new Set(['lesson','active','mastery','reading','session']);
const clean=(value,max=12000)=>String(value??'').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const esc=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const now=()=>new Date().toISOString();
const safeId=value=>/^[a-z0-9-]{8,100}$/i.test(String(value||''))?String(value):'';
const safeRead=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{return null}};
const writeAtomic=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true});const temporary=`${file}.${process.pid}.${Date.now()}.tmp`;fs.writeFileSync(temporary,typeof value==='string'?value:`${JSON.stringify(value,null,2)}\n`,'utf8');fs.renameSync(temporary,file)};

function templates(){return[
  {id:'lesson',label:'Fiche-leçon',pages:4,description:'Un cours rédigé et sourcé : comprendre d’abord, annoter ensuite.'},
  {id:'active',label:'Fiche active',pages:3,description:'Comprendre, annoter, relier puis reformuler sans regarder.'},
  {id:'mastery',label:'Maîtrise A à Z',pages:4,description:'Définition, mécanisme, objections, articulation et rappel différé.'},
  {id:'reading',label:'Lecture scientifique',pages:4,description:'Question, méthode, argument, passages exacts, limites et usage dans la thèse.'},
  {id:'session',label:'Feuille de séance',pages:2,description:'Objectif, étapes, prises de notes, résultat et prochaine action.'}
]}
function sourceCatalog({learningProvider,hypothesesProvider,libraryProvider}){return buildCourseCatalog({learningState:learningProvider(),hypothesesState:hypothesesProvider(),libraryState:libraryProvider({limit:1200})}).items.map(item=>({id:item.id,kind:item.kind,title:item.title,summary:item.summary,source_label:item.source_label,source_status:item.source_status,library_id:item.library_id||null,lesson_sections:item.lesson_sections||[],exercise:item.exercise||{}}))}
function ruled(lines=7){const safe=Math.max(4,Math.min(10,Number(lines)||7));return `<div class="ruled lines-${safe}"></div>`}
function checkList(items){return `<ul class="checks">${items.map(item=>`<li><span></span>${esc(item)}</li>`).join('')}</ul>`}
function statusClass(value){return /VERIFIED/i.test(value)&&!/UNVERIFIED/i.test(value)?'verified':/WORKING|INFERENCE|PARTIAL/i.test(value)?'working':'unverified'}
function page(title,kicker,body,number,total){return `<section class="page"><header><div><p class="kicker">${esc(kicker)}</p><h1>${esc(title)}</h1></div><div class="page-no">${number}/${total}</div></header>${body}<footer>AIOS - Atelier papier doctoral · ${esc(new Date().toLocaleDateString('fr-FR'))} · Trace d'apprentissage, pas preuve scientifique</footer></section>`}

function sentencePoints(course,sections){
  const candidates=[course.summary,...sections.map(item=>item.body)].map(value=>clean(value,900)).filter(Boolean).filter(value=>!/(formulez|décrivez|repérez|cherchez|rédigez|relevez|ajoutez)/i.test(value));
  const unique=[];for(const value of candidates){const point=value.split(/(?<=[.!?])\s+/)[0].trim();if(point.length>24&&!unique.some(item=>item.toLowerCase()===point.toLowerCase()))unique.push(point);if(unique.length===5)break}
  return unique;
}
function buildLessonPages(course,title,source,status,sections){
  const points=sentencePoints(course,sections),definition=sections.find(item=>/définition|formulation|idée centrale|résumé/i.test(item.title||'')),thesis=sections.find(item=>/thèse|articulation|intérêt doctoral|rôle dans/i.test(item.title||'')),method=sections.find(item=>/méthod|indice|terrain|architecture/i.test(item.title||'')),limit=sections.find(item=>/limite|vigilance|réfut|critique|traçabilité/i.test(item.title||''));
  const detailed=sections.slice(0,7).map(item=>`<article class="lesson-block"><h3>${esc(item.title)}</h3><p>${esc(item.body)}</p></article>`).join('');
  const glossary=sections.slice(0,4).map(item=>`<tr><th>${esc(item.title)}</th><td>${esc(clean(item.body,500))}</td></tr>`).join('');
  const questions=[course.exercise?.recall,course.exercise?.application,course.exercise?.contradiction,course.exercise?.self_check].filter(Boolean);
  return[
    page(title,'Fiche-leçon · 1 · Comprendre',`<div class="identity"><div><b>Source ou cadre mobilisé</b><p>${esc(source)}</p></div><span class="status ${statusClass(status)}">${esc(status)}</span></div><div class="lesson-lead"><span>EN UNE PHRASE</span><p>${esc(course.summary)}</p></div><h2>Ce qu'il faut retenir</h2><ul class="takeaways">${(points.length?points:[course.summary]).map(item=>`<li>${esc(item)}</li>`).join('')}</ul><div class="warning"><b>Lecture scientifique :</b> cette leçon explique les informations disponibles dans AIOS. Elle conserve le statut de la source et n'invente ni page, ni citation, ni résultat.</div>`,1,4),
    page('Le cours détaillé','Fiche-leçon · 2 · Approfondir',`${detailed||'<p>Le contenu détaillé doit encore être construit à partir de la source.</p>'}<div class="lesson-note"><b>Définition ou formulation de référence</b><p>${esc(definition?.body||course.summary)}</p></div>`,2,4),
    page('Articulation avec la thèse','Fiche-leçon · 3 · Relier',`<div class="grid two"><article class="lesson-block"><h3>Ce que cela éclaire</h3><p>${esc(thesis?.body||'Le lien précis avec la problématique et les hypothèses reste à construire et à vérifier.')}</p></article><article class="lesson-block"><h3>Dimension méthodologique</h3><p>${esc(method?.body||'Aucun apport méthodologique explicite n’est disponible dans la fiche source.')}</p></article><article class="lesson-block"><h3>Limite ou réfutation</h3><p>${esc(limit?.body||'La portée et les limites doivent être contrôlées dans le document source.')}</p></article><article class="lesson-block"><h3>Statut du lien</h3><p>Tout rapprochement avec une hypothèse, un concept ou une partie du plan reste une interprétation tant qu'un passage précis n'a pas été validé.</p></article></div><h2>Repères de vocabulaire</h2><table class="lesson-table"><tbody>${glossary}</tbody></table>`,3,4),
    page('Mémoriser la leçon','Fiche-leçon · 4 · Consolider',`<h2>Questions de contrôle</h2><ol class="control-questions">${questions.map(item=>`<li>${esc(item)}</li>`).join('')||'<li>Expliquez la notion avec vos mots, donnez un exemple et une limite.</li>'}</ol><div class="grid two"><div class="recall-card"><h2>Les trois idées à restituer</h2><ol><li></li><li></li><li></li></ol></div><div class="recall-card"><h2>Source à retrouver</h2><p>${esc(source)}</p><p>Page ou section : __________________</p></div></div><h2>Mes annotations après lecture</h2>${ruled(5)}<p class="small">Relisez cette fiche dans 3 jours, puis essayez de l'expliquer sans support dans 7 jours.</p>`,4,4)
  ];
}

function buildPages(course,packType,options={}){
  const sections=course.lesson_sections||[],status=clean(course.source_status,60)||'UNVERIFIED',title=clean(options.title,180)||course.title,source=clean(course.source_label,260)||'Source non précisée';
  const total=packType==='session'?2:packType==='active'?3:4;
  const sectionCards=sections.slice(0,6).map(section=>`<article class="source-card"><h3>${esc(section.title)}</h3><p>${esc(section.body)}</p></article>`).join('');
  const linkPrompt=course.kind==='hypothesis'?'Comment cette hypothèse s’enchaîne-t-elle avec H1, H2, H3 et H4 ?':course.kind==='document'?'À quelle hypothèse, quel concept et quelle partie du plan ce document peut-il être relié ?':'À quelles hypothèses, sources et observations cette notion doit-elle être reliée ?';
  const recall=[course.exercise?.recall,course.exercise?.application,course.exercise?.contradiction,course.exercise?.self_check].filter(Boolean);
  if(packType==='lesson')return buildLessonPages(course,title,source,status,sections);
  const pages=[page(title,'1 · Repère',`<div class="identity"><div><b>Source ou cadre</b><p>${esc(source)}</p></div><span class="status ${statusClass(status)}">${esc(status)}</span></div><div class="summary"><h2>Idée centrale proposée</h2><p>${esc(course.summary)}</p></div><div class="warning"><b>Consigne</b> Lisez d'abord sans annoter. À la seconde lecture, surlignez une idée en vert, une limite en orange et une incertitude en rose.</div><div class="grid two"><div><h2>Ce que je crois déjà savoir</h2>${ruled(6)}</div><div><h2>Mes questions avant travail</h2>${ruled(6)}</div></div>`,1,total)];
  if(packType==='session'){
    pages.push(page('Ma séance de travail','2 · Produire',`<div class="grid two"><div><h2>Résultat concret attendu</h2>${ruled(5)}</div><div><h2>Temps prévu / temps réel</h2>${ruled(5)}</div></div>${checkList(['Je commence par reformuler la question','Je travaille avec une source ouverte devant moi','Je note les pages ou passages exacts','Je sépare source, interprétation et hypothèse','Je termine par une prochaine action'])}<h2>Notes de séance</h2>${ruled(10)}<div class="grid two"><div><h2>Ce que j’ai produit</h2>${ruled(4)}</div><div><h2>Prochaine action</h2>${ruled(4)}</div></div>`,2,2));return pages;
  }
  pages.push(page('Comprendre et annoter','2 · Travail sur le contenu',`${sectionCards||'<p>Aucune section pédagogique disponible.</p>'}<h2>Passages ou idées à retenir</h2><table><thead><tr><th>Page / section</th><th>Passage exact ou idée</th><th>Pourquoi je le retiens</th></tr></thead><tbody>${Array.from({length:4},()=>'<tr><td></td><td></td><td></td></tr>').join('')}</tbody></table>`,2,total));
  pages.push(page('Relier à ma thèse','3 · Articulation',`<div class="prompt"><b>Question directrice</b><p>${esc(linkPrompt)}</p></div><div class="grid two"><div><h2>Hypothèse(s)</h2>${ruled(6)}</div><div><h2>Concept(s)</h2>${ruled(6)}</div><div><h2>Problématique</h2>${ruled(6)}</div><div><h2>Méthodologie / terrain</h2>${ruled(6)}</div></div><h2>Ce que cela change dans mon raisonnement</h2>${ruled(6)}<div class="warning"><b>Vigilance :</b> un lien construit ici est une interprétation. Il ne devient pas une preuve sans passage précis et vérification humaine.</div>`,3,total));
  if(packType!=='active')pages.push(page('Mémoriser et vérifier','4 · Rappel actif',`${checkList(recall.length?recall:['Reformuler l’idée centrale sans regarder','Donner un exemple et un contre-exemple','Nommer une limite','Citer la source et retrouver le passage'])}<h2>Ma réponse sans regarder</h2>${ruled(9)}<div class="grid three"><div class="score"><b>Maintenant</b><span>□ 0 □ 1 □ 2 □ 3 □ 4 □ 5</span></div><div class="score"><b>Dans 3 jours</b><span>□ 0 □ 1 □ 2 □ 3 □ 4 □ 5</span></div><div class="score"><b>Dans 7 jours</b><span>□ 0 □ 1 □ 2 □ 3 □ 4 □ 5</span></div></div><h2>Erreur utile / point à revoir</h2>${ruled(4)}<p class="small">0 = je ne peux pas expliquer · 3 = je peux reformuler · 5 = je peux expliquer, relier, critiquer et retrouver la source.</p>`,4,4));
  return pages;
}

function renderHtml(pack){return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(pack.title)} · AIOS</title><link rel="stylesheet" href="/atelier-papier-print.css"><script defer src="/atelier-papier-print.js"></script></head><body><nav class="toolbar"><button id="printSheet" type="button">Imprimer / enregistrer en PDF</button><a href="/atelier-papier">Retour à l'atelier</a></nav>${pack.pages.join('')}</body></html>`}

export function createDoctoralPrintWorkshop({learningProvider,hypothesesProvider,libraryProvider,root=ITEMS_DIR}={}){
  if(!learningProvider||!hypothesesProvider||!libraryProvider)throw new Error('fournisseurs Atelier papier manquants');
  const sources=()=>sourceCatalog({learningProvider,hypothesesProvider,libraryProvider});
  function list(){fs.mkdirSync(root,{recursive:true});return fs.readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>safeRead(path.join(root,entry.name,'metadata.json'))).filter(Boolean).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))}
  function state(){const items=sources(),daily=items.find(item=>item.kind==='concept')||items.find(item=>item.kind==='hypothesis')||items[0]||null;return{generated_at:now(),templates:templates(),sources:items,suggestion:daily?{source_id:daily.id,pack_type:daily.kind==='document'?'reading':'mastery',title:daily.title,reason:daily.kind==='hypothesis'?'Hypothèse à maîtriser et à relier aux preuves.':daily.kind==='document'?'Lecture prioritaire à comprendre et annoter.':'Notion active à reformuler et mémoriser.'}:null,items:list(),policy:{printable_a4:true,source_status_preserved:true,human_annotation_required:true,participant_data_excluded:true,automatic_scientific_validation:false}}}
  function create(input={}){const available=sources(),course=available.find(item=>item.id===clean(input.source_id,200));if(!course)throw new Error('source de fiche introuvable');const packType=PACK_TYPES.has(input.pack_type)?input.pack_type:(course.kind==='document'?'reading':'active');const id=`fiche-${Date.now()}-${crypto.randomUUID().slice(0,8)}`,dir=path.join(root,id),total=packType==='session'?2:packType==='active'?3:4;const metadata={id,title:clean(input.title,180)||course.title,source_id:course.id,source_kind:course.kind,source_label:course.source_label,source_status:course.source_status,pack_type:packType,pages_count:total,created_at:now(),print_url:`/atelier-papier/print?id=${encodeURIComponent(id)}`};const pack={...metadata,pages:buildPages(course,packType,input)};fs.mkdirSync(dir,{recursive:true});writeAtomic(path.join(dir,'metadata.json'),metadata);writeAtomic(path.join(dir,'source.json'),course);writeAtomic(path.join(dir,'fiche.html'),renderHtml(pack));return metadata}
  function resolvePrint(id){const valid=safeId(id);if(!valid)throw new Error('identifiant de fiche invalide');const target=path.resolve(root,valid,'fiche.html'),base=path.resolve(root)+path.sep;if(!target.startsWith(base)||!fs.existsSync(target))throw new Error('fiche introuvable');return target}
  return{state,create,list,resolvePrint};
}
export const __test={buildPages,renderHtml,templates};
