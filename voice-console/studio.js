(function(){
  const $=id=>document.getElementById(id);
  const select=$('courseSelect'),summary=$('courseSummary'),generateButton=$('generateButton');
  const requestMode=$('requestMode'),courseFields=$('courseFields'),documentFields=$('documentFields'),customFields=$('customFields');
  const customPrompt=$('customPrompt'),documentSearch=$('documentSearch'),documentList=$('documentList'),selectedDocumentCount=$('selectedDocumentCount');
  const instructionSelect=$('instructionSelect'),instructionExtra=$('instructionExtra');
  const durationSelect=$('durationSelect'),styleSelect=$('styleSelect'),orientationSelect=$('orientationSelect'),subtitlesToggle=$('subtitlesToggle'),styleHint=$('styleHint');
  const paletteSelect=$('paletteSelect'),autoAdvanceSelect=$('autoAdvanceSelect'),videoFields=$('videoFields'),diaporamaFields=$('diaporamaFields');
  const renderStatus=$('renderStatus'),renderStatusText=$('renderStatusText'),libraryList=$('libraryList'),libraryCount=$('libraryCount'),catalogStatus=$('catalogStatus');
  const formatTabs=[...document.querySelectorAll('.format-tab')],filterTabs=[...document.querySelectorAll('.filter-tab')];
  let catalog=[],documents=[],libraryItems=[],format='video',filter='all',pollTimer=null; const selectedDocuments=new Set();
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=iso=>{try{return new Date(iso).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'})}catch{return iso||''}};
  const bytes=n=>!n?'':n>1048576?`${(n/1048576).toFixed(1)} Mo`:`${Math.round(n/1024)} Ko`;
  const styleHints={wan:'Animation IA Wan 2.2 : choisissez 5B pour tester ou A14B Cinéma pour les plans finaux. A14B mobilise les deux experts High/Low Noise et monopolise temporairement le GPU.',whiteboard:'Recommandé : storyboard français, dessin progressif et composition réellement adaptée au 9:16 ou au 16:9.',motion:'Motion scientifique V2 : mécanismes, cartes conceptuelles, chiffres sourcés et chronologies animées.',pixel:'Pixel V2 narratif : décor sémantique local, personnages, caméra, parallaxe et scènes adaptées au contenu. Plus lent.',cartoon:'Mise en scène éditoriale vivante.',documentary:'Composition universitaire sobre et animée.',watercolor:'Carnet de recherche sensible et progressif.'};
  const instructions={explain:'Explique en détail, étape par étape, en définissant les notions et en donnant des exemples fondés.',vulgarize:'Vulgarise sans appauvrir : langage accessible, analogies prudentes, puis retour au niveau doctoral.',thesis:'Explique d’abord intégralement le contenu, puis montre séparément ce qui peut être mobilisé dans ma thèse, avec réserves et limites.',compare:'Compare les sources : questions, concepts, méthodes, résultats, convergences, divergences et angles morts.',critical:'Analyse de manière critique : présupposés, solidité des arguments, limites méthodologiques et interprétations concurrentes.'};

  function scientificFiles(files){return (files||[]).filter(doc=>{const hay=`${doc.section||''} ${doc.document_role||''} ${doc.name||''}`.toLowerCase();return doc.id&&!/(entretien|questionnaire|terrain|consent|transcription|analysis_report|rapport d'analyse|translation|traduction|document de travail)/i.test(hay)&&!['reports','translations','work'].includes(String(doc.section||'').toLowerCase())}).sort((a,b)=>Number(b.usefulness_percent||0)-Number(a.usefulness_percent||0)||String(a.name||'').localeCompare(String(b.name||''),'fr'))}
  function setFormat(next){format=next;formatTabs.forEach(b=>{const on=b.dataset.format===format;b.classList.toggle('active',on);b.setAttribute('aria-selected',String(on))});videoFields.hidden=format!=='video';diaporamaFields.hidden=format!=='diaporama';updateComposer()}
  function updateComposer(){const mode=requestMode.value;courseFields.hidden=mode!=='course';documentFields.hidden=mode!=='documents';customFields.hidden=mode!=='custom';const ready=mode==='course'?Boolean(select.value):mode==='documents'?selectedDocuments.size>0:customPrompt.value.trim().length>=12;generateButton.disabled=!ready;generateButton.textContent=format==='video'?'▶ Générer la vidéo':'▥ Générer le diaporama'}
  function instruction(){return [instructions[instructionSelect.value]||'',instructionExtra.value.trim()].filter(Boolean).join(' ')}
  formatTabs.forEach(b=>b.addEventListener('click',()=>setFormat(b.dataset.format)));requestMode.addEventListener('change',updateComposer);customPrompt.addEventListener('input',updateComposer);instructionSelect.addEventListener('change',updateComposer);styleSelect.addEventListener('change',()=>{styleHint.textContent=styleHints[styleSelect.value]||'';wanQualityFields.hidden=styleSelect.value!=='wan'});
  const requested=new URLSearchParams(location.search).get('format');setFormat(requested==='diaporama'?'diaporama':'video');

  async function jsonResponse(response,fallback,label){
    if(!response.ok){if(fallback!==undefined)return fallback;throw new Error(`${label} : HTTP ${response.status}`)}
    const type=String(response.headers.get('content-type')||'').toLowerCase();
    if(!type.includes('application/json')){if(fallback!==undefined)return fallback;throw new Error(`${label} : réponse non JSON`)}
    try{return await response.json()}catch(error){if(fallback!==undefined)return fallback;throw new Error(`${label} : JSON invalide`)}
  }
  async function loadAll(){
    catalogStatus.textContent='Chargement…';
    try{
      const [v,d,l]=await Promise.all([fetch('/api/capsules-pixel',{cache:'no-store'}),fetch('/api/diaporama',{cache:'no-store'}),fetch('/api/library',{cache:'no-store'})]);
      const vd=await jsonResponse(v,undefined,'Catalogue des cours'),dd=await jsonResponse(d,{items:[]},'Diaporamas'),ld=await jsonResponse(l,{files:[]},'Bibliothèque');
      catalog=vd.catalog?.items||[];documents=scientificFiles(ld.files);libraryItems=[...(vd.items||[]).map(x=>({...x,_type:'video'})),...(dd.items||[]).map(x=>({...x,_type:'diaporama'}))].sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
      renderCourses();renderDocuments();renderLibrary();catalogStatus.textContent=`${catalog.length} cours · ${documents.length} sources`
    }catch(e){catalogStatus.textContent='indisponible';summary.textContent=`Studio injoignable (${e.message}).`}
  }
  function renderCourses(){
    select.innerHTML='';
    const groups=[
      {label:'Concepts à comprendre',items:catalog.filter(c=>c.kind==='concept')},
      {label:'Hypothèses de la thèse',items:catalog.filter(c=>c.kind==='hypothesis')},
      {label:'Autres cours',items:catalog.filter(c=>!['concept','hypothesis','document'].includes(c.kind))}
    ];
    groups.filter(group=>group.items.length).forEach(group=>{
      const optgroup=document.createElement('optgroup');
      optgroup.label=`${group.label} (${group.items.length})`;
      group.items.forEach(c=>{const o=document.createElement('option');o.value=c.id;o.textContent=c.title;optgroup.append(o)});
      select.append(optgroup)
    });
    updateSummary();updateComposer()
  }
  function updateSummary(){summary.textContent=catalog.find(c=>c.id===select.value)?.summary||''}select.addEventListener('change',updateSummary);
  function documentTitle(doc){return doc.name||doc.title||doc.bibliographic_title||doc.display_title||'Document sans titre'}
  function usefulness(doc){const score=Number(doc.usefulness_percent);return doc.usefulness_percent!==null&&doc.usefulness_percent!==undefined&&doc.usefulness_percent!==''&&Number.isFinite(score)?Math.max(0,Math.min(100,score)):null}
  function renderDocuments(){
    const q=documentSearch.value.trim().toLowerCase();
    const visible=documents.filter(d=>!q||`${documentTitle(d)} ${d.public_summary||''} ${d.thesis_interest||''}`.toLowerCase().includes(q)).slice(0,120);
    documentList.innerHTML='';
    if(!visible.length){documentList.innerHTML='<p class="empty">Aucun document correspondant.</p>';return}
    visible.forEach(doc=>{
      const label=document.createElement('label');label.className='document-option';
      const checked=selectedDocuments.has(doc.id),score=usefulness(doc);
      const scoreText=score===null?'utilité non évaluée':`utilité ${score} %`;
      const scoreClass=score===null?'unknown':score>=75?'high':score>=45?'medium':'low';
      label.innerHTML=`<input type="checkbox" ${checked?'checked':''}><span class="document-copy"><strong>${esc(documentTitle(doc))}</strong><small>${esc(doc.status||doc.evidence_status||'UNVERIFIED')}</small></span><span class="document-score ${scoreClass}">${esc(scoreText)}</span>`;
      label.querySelector('input').addEventListener('change',e=>{if(e.target.checked&&selectedDocuments.size>=8){e.target.checked=false;alert('Vous pouvez sélectionner jusqu’à 8 documents.');return}e.target.checked?selectedDocuments.add(doc.id):selectedDocuments.delete(doc.id);selectedDocumentCount.textContent=`${selectedDocuments.size} sélectionné${selectedDocuments.size>1?'s':''}`;updateComposer()});
      documentList.append(label)
    })
  }
  documentSearch.addEventListener('input',renderDocuments);

  async function generate(){if(generateButton.disabled)return;generateButton.disabled=true;renderStatus.hidden=false;renderStatusText.textContent='Préparation des sources et génération…';const mode=requestMode.value;const payload={course_id:mode==='course'?select.value:'',document_ids:mode==='documents'?[...selectedDocuments]:[],prompt:mode==='custom'?customPrompt.value.trim():'',instruction:instruction()};try{if(format==='diaporama'){Object.assign(payload,{palette:paletteSelect.value,auto_advance_seconds:Number(autoAdvanceSelect.value)});const r=await fetch('/api/diaporama',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}),meta=await r.json();if(!r.ok)throw new Error(meta.error||`HTTP ${r.status}`);renderStatus.hidden=true;generateButton.disabled=false;await loadAll();return}Object.assign(payload,{duration:durationSelect.value,style:styleSelect.value,orientation:orientationSelect.value,subtitles:subtitlesToggle.checked,wan_quality:wanQualitySelect.value});const r=await fetch('/api/capsules-pixel',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}),meta=await r.json();if(!r.ok)throw new Error(meta.error||`HTTP ${r.status}`);poll(meta.id)}catch(e){renderStatusText.textContent=`Échec (${e.message}).`;generateButton.disabled=false}}
  generateButton.addEventListener('click',generate);
  function poll(id){clearInterval(pollTimer);pollTimer=setInterval(async()=>{try{const r=await fetch(`/api/capsules-pixel/status?id=${encodeURIComponent(id)}`,{cache:'no-store'}),m=await r.json();if(!r.ok)throw new Error(m.error||`HTTP ${r.status}`);if(m.status==='READY'){clearInterval(pollTimer);renderStatus.hidden=true;generateButton.disabled=false;loadAll()}else if(m.status==='FAILED'){clearInterval(pollTimer);renderStatusText.textContent=`Échec (${m.error||'raison inconnue'}).`;generateButton.disabled=false}else renderStatusText.textContent=`Génération · ${m.phase||'préparation'} · ${Number(m.progress_percent||0)} %`}catch(e){renderStatusText.textContent=`Suivi interrompu (${e.message}).`}},2500)}

  filterTabs.forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;filterTabs.forEach(x=>x.classList.toggle('active',x===b));renderLibrary()}));
  function renderLibrary(){const items=filter==='all'?libraryItems:libraryItems.filter(x=>x._type===filter);libraryCount.textContent=items.length;libraryList.innerHTML='';if(!items.length){libraryList.innerHTML='<p class="empty">Aucun support généré.</p>';return}items.forEach(item=>{const card=document.createElement('article');card.className='capsule-card';if(item._type==='video'){const ready=item.status==='READY';card.innerHTML=`<h3>${esc(item.title||item.course_id)} <span class="type-badge video">vidéo</span><span class="status-badge ${String(item.status||'').toLowerCase()}">${esc(item.status||'')}</span></h3><p class="meta">${esc([date(item.created_at),item.actual_duration_minutes?`${item.actual_duration_minutes} min`:'',item.bytes?bytes(item.bytes):''].filter(Boolean).join(' · '))}</p>${ready?`<video controls preload="none" src="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=video"></video>`:''}<div class="actions">${ready?`<a class="button ghost" href="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=video&download=1">⭳ MP4</a><a class="button ghost" href="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=fiche&download=1">▤ Fiche</a>`:''}<button class="button danger" data-remove="video:${esc(item.id)}">Supprimer</button></div>`}else{card.innerHTML=`<h3>${esc(item.title||item.course_id)} <span class="type-badge diaporama">diaporama</span></h3><p class="meta">${esc([date(item.created_at),item.slides?`${item.slides} écrans`:'',item.palette||''].filter(Boolean).join(' · '))}</p><div class="actions"><a class="button ghost" target="_blank" href="/api/diaporama/file?id=${encodeURIComponent(item.id)}">⧉ Ouvrir</a><a class="button ghost" href="/api/diaporama/file?id=${encodeURIComponent(item.id)}&download=1">⭳ HTML</a><button class="button danger" data-remove="diaporama:${esc(item.id)}">Supprimer</button></div>`}libraryList.append(card)});libraryList.querySelectorAll('[data-remove]').forEach(b=>b.addEventListener('click',async()=>{if(!confirm('Supprimer ce support ?'))return;const [type,id]=b.dataset.remove.split(':');await fetch(`${type==='video'?'/api/capsules-pixel':'/api/diaporama'}?id=${encodeURIComponent(id)}`,{method:'DELETE'});loadAll()}))}
  styleHint.textContent=styleHints[styleSelect.value];wanQualityFields.hidden=styleSelect.value!=='wan';loadAll();
})();



