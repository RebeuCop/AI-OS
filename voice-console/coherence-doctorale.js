(()=>{
'use strict';
const $=id=>document.getElementById(id),el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(className)node.className=className;return node};
function metric(value,label){const box=el('div',undefined,'metric');box.append(el('strong',value),el('small',label));return box}
function tags(values){const root=el('div',undefined,'tags');for(const value of values||[])root.append(el('span',value,'tag'));if(!root.children.length)root.append(el('span','Aucun','tag'));return root}
function card(item){
  const root=el('article',undefined,'hypothesis'),head=el('div',undefined,'card-head'),title=el('div'),status=el('span',item.readiness,'badge '+(item.workflow_score>=75?'good':'warn'));
  title.append(el('div',item.hypothesis_status,'eyebrow'),el('h2',item.label));head.append(title,status);root.append(head);
  const bar=el('div',undefined,'bar'),fill=el('span');fill.style.width=item.workflow_score+'%';bar.append(fill);root.append(bar);
  const measures=el('div',undefined,'metrics'),c=item.counts;measures.append(metric(c.claims,'affirmations'),metric(c.evidence,'preuves'),metric(c.verified_evidence,'VERIFIED'),metric(c.counter_evidence,'contre-preuves'),metric(c.chapters,'chapitres'));root.append(measures);
  const columns=el('div',undefined,'columns'),concepts=el('div',undefined,'column'),claims=el('div',undefined,'column');concepts.append(el('h3','Concepts reliés'),tags(item.concepts),el('h3','Chapitres'),tags(item.chapters));claims.append(el('h3','Affirmations'));
  const claimList=el('div',undefined,'claims');for(const claim of item.claims||[]){const line=el('div',claim.statement,'claim');line.title=claim.status+' · '+claim.evidence_count+' preuve(s)';claimList.append(line)}if(!claimList.children.length)claimList.append(el('div','Aucune affirmation structurée.','muted'));claims.append(claimList);columns.append(concepts,claims);root.append(columns);
  if(item.warnings?.length){const warnings=el('ul',undefined,'warnings');for(const warning of item.warnings)warnings.append(el('li',warning));root.append(warnings)}
  const action=el('a',item.next_action.label+' →','button action');action.href=item.next_action.url;root.append(action);return root
}
async function load(){
  $('error').textContent='';
  try{
    const response=await fetch('/voice-api/doctoral-coherence',{cache:'no-store'}),state=await response.json().catch(()=>({}));if(!response.ok)throw new Error(state.error||'Matrice indisponible');
    $('score').textContent=state.workflow_score;
    const c=state.counts;$('metrics').replaceChildren(metric(c.claims,'affirmations'),metric(c.evidence,'preuves retenues'),metric(c.verified_evidence,'passages VERIFIED'),metric(c.concepts,'concepts'),metric(c.chapters_with_links,'chapitres reliés'),metric(c.unused_evidence,'preuves inutilisées'));
    $('actions').replaceChildren(...((state.next_actions||[]).length?(state.next_actions||[]).map(item=>{const link=el('a',(item.hypothesis?item.hypothesis+' · ':'')+item.label+(item.count?' ('+item.count+')':''));link.href=item.url;return link}):[el('div','Aucune alerte prioritaire. Continuez la lecture et la rédaction.','empty')]));
    $('hypotheses').replaceChildren(...(state.hypotheses||[]).map(card));
  }catch(error){$('error').textContent=error.message;$('hypotheses').replaceChildren(el('div','Impossible de construire la matrice.','empty'))}
}
$('refresh').addEventListener('click',load);load();
})();
