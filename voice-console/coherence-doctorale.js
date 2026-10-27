(()=>{
'use strict';
const $=id=>document.getElementById(id),el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(className)node.className=className;return node};
function metric(value,label){const box=el('div',undefined,'metric');box.append(el('strong',value),el('small',label));return box}
function tags(values){const root=el('div',undefined,'tags');for(const value of values||[])root.append(el('span',value,'tag'));if(!root.children.length)root.append(el('span','Aucun','tag'));return root}
function card(item){
  const root=el('article',undefined,'hypothesis'),head=el('div',undefined,'card-head'),title=el('div'),status=el('span',item.readiness,'badge '+(item.workflow_score>=75?'good':'warn'));
  title.append(el('div',item.hypothesis_status,'eyebrow'),el('h2',item.label));head.append(title,status);root.append(head);
  const bar=el('div',undefined,'bar'),fill=el('span');const width=Math.max(0,Math.min(100,Math.round(Number(item.workflow_score||0)/5)*5));fill.className='width-'+width;bar.append(fill);root.append(bar);
  const measures=el('div',undefined,'metrics'),c=item.counts;measures.append(metric(c.claims,'affirmations'),metric(c.evidence,'preuves'),metric(c.verified_evidence,'VERIFIED'),metric(c.counter_evidence,'contre-preuves'),metric(c.chapters,'chapitres'));root.append(measures);
  const columns=el('div',undefined,'columns'),concepts=el('div',undefined,'column'),claims=el('div',undefined,'column');concepts.append(el('h3','Concepts reliés'),tags(item.concepts),el('h3','Chapitres'),tags(item.chapters));claims.append(el('h3','Affirmations'));
  const claimList=el('div',undefined,'claims');for(const claim of item.claims||[]){const line=el('div',claim.statement,'claim');line.title=claim.status+' · '+claim.evidence_count+' preuve(s)';claimList.append(line)}if(!claimList.children.length)claimList.append(el('div','Aucune affirmation structurée.','muted'));claims.append(claimList);columns.append(concepts,claims);root.append(columns);
  if(item.warnings?.length){const warnings=el('ul',undefined,'warnings');for(const warning of item.warnings)warnings.append(el('li',warning));root.append(warnings)}
  const action=el('a',item.next_action.label+' →','button action');action.href=item.next_action.url;root.append(action);return root
}
function renderLongitudinal(data){
  const state=data||{counts:{},chapters:[],issues:[],concept_lexicon:[]},c=state.counts||{};
  $('longMetrics').replaceChildren(metric(c.high||0,'priorités fortes'),metric(c.medium||0,'à surveiller'),metric(c.low||0,'informations'),metric(c.concepts||0,'concepts repérés'),metric(c.missing_bibliography||0,'citations manquantes'),metric(c.unused_bibliography||0,'références inutilisées'));
  $('chapterMap').replaceChildren(...((state.chapters||[]).map(item=>{const a=el('a',undefined,'chapter-node');a.href=item.url;a.append(el('strong',item.title),el('small',`${item.words} mots · ${item.citations} citation(s)`));return a})));
  if(!$('chapterMap').children.length)$('chapterMap').append(el('div','Aucun chapitre lisible.','empty'));
  $('longIssues').replaceChildren(...((state.issues||[]).slice(0,30).map(item=>{const a=el('a',undefined,'issue');a.href=item.url;const dot=el('span',undefined,'severity '+item.severity.toLowerCase()),body=el('span');body.append(el('strong',item.title),el('small',item.detail));a.append(dot,body);return a})));
  if(!$('longIssues').children.length)$('longIssues').append(el('div','Aucune anomalie déterministe détectée.','empty'));
  $('conceptRegistry').replaceChildren(...((state.concept_lexicon||[]).slice(0,30).map(item=>{const box=el('div',undefined,'concept');box.append(el('strong',item.label),el('small',`${item.occurrence_count} occurrence(s) · ${item.definition_count} définition(s)`));if(item.first_definition){const a=el('a','Ouvrir la première définition');a.href=item.first_definition.url;box.append(a)}return box})));
  if(!$('conceptRegistry').children.length)$('conceptRegistry').append(el('div','Les concepts apparaîtront dès qu’ils seront explicitement présents dans le manuscrit.','empty'));
  $('v4Status').textContent=state.v4_alignment?.note||'';
}
async function load(){
  $('error').textContent='';
  try{
    const response=await fetch('/voice-api/doctoral-coherence',{cache:'no-store'}),state=await response.json().catch(()=>({}));if(!response.ok)throw new Error(state.error||'Matrice indisponible');
    $('score').textContent=state.workflow_score;
    const c=state.counts;$('metrics').replaceChildren(metric(c.claims,'affirmations'),metric(c.evidence,'preuves retenues'),metric(c.verified_evidence,'passages VERIFIED'),metric(c.concepts,'concepts'),metric(c.chapters_with_links,'chapitres reliés'),metric(c.unused_evidence,'preuves inutilisées'));
    $('actions').replaceChildren(...((state.next_actions||[]).length?(state.next_actions||[]).map(item=>{const link=el('a',(item.hypothesis?item.hypothesis+' · ':'')+item.label+(item.count?' ('+item.count+')':''));link.href=item.url;return link}):[el('div','Aucune alerte prioritaire. Continuez la lecture et la rédaction.','empty')]));
    $('hypotheses').replaceChildren(...(state.hypotheses||[]).map(card));
    renderLongitudinal(state.longitudinal);
  }catch(error){$('error').textContent=error.message;$('hypotheses').replaceChildren(el('div','Impossible de construire la matrice.','empty'))}
}
$('refresh').addEventListener('click',load);load();
})();
