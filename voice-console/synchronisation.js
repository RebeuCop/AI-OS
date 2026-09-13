(()=>{
'use strict';
const $=id=>document.getElementById(id);
const element=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(className)node.className=className;return node};
let catalog=[],selected=new Set();
async function api(path,options={}){const response=await fetch(path,{cache:'no-store',...options}),body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'AIOS indisponible');return body}
function key(item){return item.kind+':'+item.id}
function size(bytes){const value=Number(bytes||0);return value>=1048576?(value/1048576).toFixed(1)+' Mo':Math.ceil(value/1024)+' Ko'}
function visible(item){const query=$('search').value.trim().toLocaleLowerCase('fr'),kind=$('kind').value,hay=(item.title+' '+item.section+' '+item.status).toLocaleLowerCase('fr');return(!query||hay.includes(query))&&(!kind||item.kind===kind)}
function render(){
  const items=catalog.filter(visible);
  $('catalog').replaceChildren(...(items.length?items.map(item=>{
    const chosen=selected.has(key(item)),card=element('article',undefined,'card'+(chosen?' selected':'')),meta=element('div',undefined,'meta');
    meta.append(element('span',item.kind==='podcast'?'Podcast':'Document','badge'),element('span',item.status||'UNVERIFIED','badge'),element('span',size(item.size),'badge'));
    const title=element('h3',item.title),detail=element('p',item.section||'AIOS','muted'),button=element('button',chosen?'Retirer':'Emporter',chosen?'':'primary');
    button.type='button';button.addEventListener('click',()=>toggle(item,chosen));card.append(meta,title,detail,button);return card;
  }):[element('div','Aucun élément avec ces filtres.','empty')]));
}
async function toggle(item,chosen){
  $('status').textContent='Mise à jour…';
  try{
    const state=await api('/voice-api/mobile-sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:chosen?'remove':'add',kind:item.kind,id:item.id,human_confirmation:true})});
    selected=new Set((state.items||[]).map(key));summary(state);render();$('status').textContent=chosen?'Élément retiré.':'Élément prêt à synchroniser.';
  }catch(error){$('status').textContent=error.message}
}
function summary(state){$('summary').textContent=`${state.counts?.total||0} élément(s) sélectionné(s) · ${state.counts?.documents||0} document(s) · ${state.counts?.podcasts||0} podcast(s). Ouvrez ensuite l’application AIOS sur l’appareil à préparer.`}
async function load(){
  try{
    const [state,available]=await Promise.all([api('/voice-api/mobile-sync'),api('/voice-api/mobile-sync/catalog')]);
    selected=new Set((state.items||[]).map(key));catalog=available.items||[];summary(state);render();$('status').textContent='';
  }catch(error){$('catalog').replaceChildren(element('div',error.message,'empty'))}
}
$('search').addEventListener('input',render);$('kind').addEventListener('change',render);$('refresh').addEventListener('click',load);load();
})();
