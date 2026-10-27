(() => {
  'use strict';
  const state = {config:null, library:[], selected:new Set(), activeId:null, timer:null, estimate:null, episodes:[], readingById:new Map(), learningRecording:null, learningVoiceAudio:null, analyticsMode:'concepts', learningDashboard:null, road:{ids:[],index:0}};
  const $ = id => document.getElementById(id);
  const node = (tag, options={}) => {
    const element=document.createElement(tag);
    if(options.className) element.className=options.className;
    if(options.text!==undefined) element.textContent=String(options.text);
    if(options.attrs) Object.entries(options.attrs).forEach(([key,value])=>element.setAttribute(key,String(value)));
    return element;
  };
  const safeHref = value => {
    try {
      const url=new URL(String(value||''),location.origin);
      return ['http:','https:'].includes(url.protocol) ? url.toString() : '';
    } catch { return ''; }
  };
  async function request(url, options={}) {
    const response=await fetch(url,{cache:'no-store',...options,headers:{...(options.body?{'content-type':'application/json'}:{}),...(options.headers||{})}});
    const body=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(body.error||`HTTP ${response.status}`);
    return body;
  }
  function option(select,value,label,disabled=false) {
    const item=node('option',{text:label,attrs:{value}}); item.disabled=disabled; select.append(item); return item;
  }
  function provider() { return state.config?.providers?.find(item=>item.id===$('provider').value); }
  function populateVoices() {
    const root=$('voiceList'); root.replaceChildren();
    const current=provider(); const maximum=Number($('speakers').value||2);
    (current?.voices||[]).forEach((voice,index)=>{
      const label=node('label',{className:'voice-choice'});
      const input=node('input',{attrs:{type:'checkbox',value:voice.id,name:'voices'}});
      input.checked=index<maximum; input.addEventListener('change',()=>{
        const checked=[...root.querySelectorAll('input:checked')];
        if(checked.length>maximum){input.checked=false;$('formMessage').textContent=`Choisissez au maximum ${maximum} voix.`;}
      });
      label.append(input,node('span',{text:voice.label})); root.append(label);
    });
    if(!current?.voices?.length) root.append(node('p',{className:'muted',text:'Aucune voix configurée pour ce fournisseur.'}));
  }
  function updateSourceMode() {
    const mode=$('sourceMode').value;
    $('sourcePicker').classList.toggle('active',mode!=='none');
    $('sourceModeHelp').textContent=mode==='selected'?'Sélection manuelle : seuls les documents cochés seront utilisés.':'Sélection automatique : AIOS recherche dans toute la bibliothèque. Cochez un document pour limiter le podcast à vos choix.';
    scheduleEstimate();
  }
  function configureCarPack() {
    const active=$('format').value==='lecture_integrale';
    $('carPackNote').classList.toggle('hidden',!active);
    if(active){
      $('sourceMode').value='selected';
      if(state.selected.size>1)state.selected=new Set([[...state.selected][0]]);
      $('speakers').value='1';$('speakers').disabled=true;
      $('duration').value='AUTO';$('duration').disabled=true;
      const local=state.config?.providers?.find(item=>item.id==='local'&&item.configured);if(local)$('provider').value='local';$('provider').disabled=true;
      $('speakSourceIds').checked=false;$('speakSourceIds').disabled=true;
      const selected=state.library.find(item=>state.selected.has(item.id));if(!$('topic').value.trim()&&selected)$('topic').value=`Lire intégralement ${selected.name}, puis expliquer son intérêt pour ma thèse.`;
      $('generateButton').textContent='Préparer le Pack voiture';
    }else{
      $('speakers').disabled=false;$('duration').disabled=false;$('provider').disabled=false;$('speakSourceIds').disabled=false;
      $('generateButton').textContent='Préparer le plan et le script';
    }
    updateSourceMode();populateVoices();renderSources();scheduleEstimate();
  }
  function visibleSources() {
    const query=$('sourceSearch').value.trim().toLowerCase();
    const scope=$('sourceScope')?.value||'scientific';
    const selectedIds=state.selected;
    const isScientific=item=>item.document_role==='source'||item.asset_kind==='scientific_source'||item.canonical_source===true;
    const matchesScope=item=>selectedIds.has(item.id)||scope==='all'||(scope==='scientific'&&isScientific(item))||(scope==='with_report'&&isScientific(item)&&(item.report_id||(item.linked_reports||[]).length))||(scope==='with_translation'&&isScientific(item)&&(item.linked_translations||[]).length);
    const matchesQuery=item=>!query||[item.name,(item.authors||[]).join(' '),item.relative_path,item.document_type,item.section_label,(item.linked_concepts||[]).join(' '),(item.linked_hypotheses||[]).join(' ')].join(' ').toLowerCase().includes(query);
    const priorityRank={urgent:4,high:3,medium:2,normal:2,low:1};
    const sort=$('sourceSort')?.value||'usefulness';
    const items=state.library.filter(item=>matchesScope(item)&&matchesQuery(item));
    items.sort((a,b)=>{
      if(sort==='title')return String(a.name||'').localeCompare(String(b.name||''),'fr',{sensitivity:'base'});
      if(sort==='recent')return String(b.deposited_at||b.modified_at||'').localeCompare(String(a.deposited_at||a.modified_at||''));
      if(sort==='priority')return (priorityRank[String(b.priority||'').toLowerCase()]||0)-(priorityRank[String(a.priority||'').toLowerCase()]||0)||(Number(b.usefulness_percent)||-1)-(Number(a.usefulness_percent)||-1);
      return (Number(b.usefulness_percent)||-1)-(Number(a.usefulness_percent)||-1)||(priorityRank[String(b.priority||'').toLowerCase()]||0)-(priorityRank[String(a.priority||'').toLowerCase()]||0)||String(a.name||'').localeCompare(String(b.name||''),'fr',{sensitivity:'base'});
    });
    return items.slice(0,200);
  }
  const priorityLabel=value=>({urgent:'Urgente',high:'Haute',medium:'Moyenne',normal:'Moyenne',low:'Basse'}[String(value||'').toLowerCase()]||'Non classée');
  const typeLabel=value=>String(value||'Document').replaceAll('_',' ').replace(/\b\w/g,letter=>letter.toUpperCase());
  const usefulnessClass=value=>value>=80?'excellent':value>=65?'strong':value>=45?'medium':'weak';
  function renderSources() {
    const root=$('sourceList'); root.replaceChildren();
    const visible=visibleSources();
    const scientificCount=state.library.filter(item=>item.document_role==='source'||item.asset_kind==='scientific_source'||item.canonical_source===true).length;
    $('sourceInventory').textContent=visible.length+' affichée'+(visible.length>1?'s':'')+' · '+scientificCount+' sources scientifiques dans AIOS';
    $('sourceCount').textContent=state.selected.size+' sélectionné'+(state.selected.size>1?'s':'');
    visible.forEach(item=>{
      const label=node('label',{className:'source-item'});
      const input=node('input',{attrs:{type:'checkbox'}});
      input.checked=state.selected.has(item.id);
      input.addEventListener('change',()=>{
        if(input.checked&&$('sourceMode').value!=='selected'){$('sourceMode').value='selected';updateSourceMode();}
        if(input.checked&&$('format').value==='lecture_integrale'){state.selected=new Set([item.id]);renderSources();}
        else input.checked?state.selected.add(item.id):state.selected.delete(item.id);
        $('sourceCount').textContent=`${state.selected.size} sélectionné${state.selected.size>1?'s':''}`; scheduleEstimate();
      });
      const ragLabel=item.rag_index_status==='COMPLETE'?'RAG prêt':item.rag_index_status?`RAG ${item.rag_index_status}`:'RAG en attente';
      const reports=(item.linked_reports||[]).length||Number(Boolean(item.report_id));
      const translations=(item.linked_translations||[]).length;
      const text=node('span',{className:'source-copy'});
      text.append(node('strong',{text:item.name}));
      const primaryMeta=node('small',{text:[typeLabel(item.document_type),item.section_label,(item.authors||[]).join(', ')].filter(Boolean).join(' · ')});
      const chips=node('span',{className:'source-chips'});
      chips.append(node('span',{className:`source-chip priority-${String(item.priority||'none').toLowerCase()}`,text:`Priorité ${priorityLabel(item.priority)}`}),node('span',{className:`source-chip ${item.rag_index_status==='COMPLETE'?'ready':'pending'}`,text:ragLabel}));
      (item.linked_hypotheses||[]).forEach(hypothesis=>chips.append(node('span',{className:'source-chip hypothesis',text:hypothesis})));
      if(reports)chips.append(node('span',{className:'source-chip linked',text:`${reports} rapport${reports>1?'s':''}`}));
      if(translations)chips.append(node('span',{className:'source-chip linked',text:`${translations} traduction${translations>1?'s':''}`}));
      text.append(primaryMeta,chips);
      const rawScore=item.usefulness_percent;
      const score=rawScore!==null&&rawScore!==undefined&&rawScore!==''&&Number.isFinite(Number(rawScore))?Number(rawScore):null;
      const scoreBox=node('span',{className:`source-score ${score===null?'pending':usefulnessClass(score)}`,attrs:{title:score===null?'Score d’utilité en attente d’analyse':'Score d’utilité calculé par l’analyse documentaire AIOS'}});
      scoreBox.append(node('strong',{text:score===null?'—':`${score}%`}),node('small',{text:'utilité thèse'}),node('em',{text:item.source_identity_status||item.status||'UNVERIFIED'}));
      label.append(input,text,scoreBox); root.append(label);
    });
    if(!root.children.length) root.append(node('p',{className:'muted',text:'Aucun document correspondant.'}));
  }
  function formPayload() {
    return {
      topic:$('topic').value.trim(), source_mode:$('sourceMode').value, selected_source_ids:[...state.selected],
      format:$('format').value, duration:$('duration').value, level:$('level').value,
      generation_profile:$('generationProfile').value,
      speakers:Number($('speakers').value), tts_provider:$('provider').value,
      voices:[...document.querySelectorAll('#voiceList input:checked')].map(input=>input.value),
      confirm_cost:$('confirmCost').checked,
      options:{citations:$('citations').checked,chapters:$('chapters').checked,review_questions:$('reviewQuestions').checked,final_summary:$('finalSummary').checked,bibliography:$('bibliography').checked,speak_source_ids:$('speakSourceIds').checked,immersive_listener:$('immersiveListener').checked,pedagogical_reservations:$('pedagogicalReservations').checked,auto_generate_audio_after_audit:$('autoGenerateAudio').checked}
    };
  }
  let estimateTimer;
  function scheduleEstimate(){clearTimeout(estimateTimer);estimateTimer=setTimeout(updateEstimate,350);}
  async function updateEstimate() {
    if(!$('topic').value.trim()) return;
    try {
      const estimate=await request(apiPath('/podcasts/estimate'),{method:'POST',body:JSON.stringify(formPayload())});
      state.estimate=estimate;
      $('estimateDuration').textContent=`${estimate.duration_minutes} min${estimate.duration_mode==='AUTO'?' · AUTO':''}`;
      $('estimateCharacters').textContent=`≈ ${Number(estimate.approximate_characters).toLocaleString('fr-FR')} caractères`;
      $('estimateModel').textContent=`${estimate.generation_profile_label||estimate.generation_profile||'Équilibré'} · ${estimate.llm_model}`;
      const profile=state.config?.generation_profiles?.[estimate.generation_profile];
      $('generationProfileHelp').textContent=`Profil retenu : ${estimate.generation_profile_label||estimate.generation_profile}${profile?.description?` · ${profile.description}`:''}`;
      $('estimateCost').textContent=estimate.tts.amount===0?'0 € · local':estimate.tts.amount===null?'tarif à configurer':`≈ ${estimate.tts.amount.toLocaleString('fr-FR')} €`;
      $('costConfirmation').classList.toggle('hidden',!estimate.requires_confirmation);
    } catch(error) { $('formMessage').textContent=error.message; }
  }
  const apiPath=path=>`${location.hostname.endsWith('.ts.net')?'/voice-api':'/api'}${path}`;
  const fileUrl=(episodeId,kind,download=false)=>apiPath(`/podcasts/file?id=${encodeURIComponent(episodeId)}&kind=${encodeURIComponent(kind)}${download?'&download=1':''}`);
  const stageOrder=['sources','outline','scripting','review','audio','assembly','completed'];
  const runningStatuses=new Set(['queued','analyzing','planning','scripting','auditing','audio','assembling','cancelling']);
  function normalizedStage(value='') {
    if(value.startsWith('chapter-')) return 'scripting';
    if(value.startsWith('audio-')) return 'audio';
    return stageOrder.includes(value)?value:'sources';
  }
  function episodeTitle(episode){return episode?.title||episode?.input?.topic||'Podcast sans titre';}
  function formatDate(value){try{return new Date(value).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'});}catch{return '—';}}
  function formatClock(seconds){const value=Math.max(0,Math.floor(Number(seconds)||0));return `${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`;}
  function openDraftEditor(episode){
    const host=$('currentEpisode');host.querySelector('.draft-editor')?.remove();
    const editor=node('form',{className:'draft-editor'});editor.addEventListener('submit',async event=>{
      event.preventDefault();if(!confirm('Enregistrer cette version ? Les passages et statuts restent verrouillés, puis AIOS relancera l’audit des segments modifiés.'))return;
      const save=editor.querySelector('.draft-save');save.disabled=true;save.textContent='Enregistrement…';
      const chapters=[...editor.querySelectorAll('.draft-chapter')].map(card=>({id:card.dataset.chapterId,title:card.querySelector('.draft-chapter-title').value,summary:card.querySelector('.draft-summary').value,segments:[...card.querySelectorAll('.draft-segment')].map(segment=>({id:segment.dataset.segmentId,text:segment.querySelector('textarea').value}))}));
      try{const data=await request(apiPath('/podcasts/revise'),{method:'POST',body:JSON.stringify({id:episode.id,human_confirmation:true,outline:{title:editor.querySelector('.draft-title').value},chapters})});state.activeId=episode.id;$('formMessage').textContent=data.episode.reaudit_started?'Version sauvegardée. Audit ciblé relancé.':'Version sauvegardée. Contrôles actualisés.';renderProgress(data.episode);if(runningStatuses.has(data.episode.status))startPolling();}
      catch(error){save.disabled=false;save.textContent='Sauvegarder et contrôler';const message=editor.querySelector('.draft-message');message.textContent=error.message;}
    });
    const head=node('div',{className:'draft-editor-head'});head.append(node('div',{}),node('button',{className:'button ghost draft-close',text:'Fermer',attrs:{type:'button'}}));head.firstChild.append(node('p',{className:'eyebrow',text:'Brouillon avant audio'}),node('h3',{text:'Modifier le plan et le transcript'}));head.lastChild.addEventListener('click',()=>editor.remove());editor.append(head,node('p',{className:'privacy-note',text:'Vous pouvez reformuler les titres et le texte oral. Les liens vers les sources et leurs statuts restent verrouillés. Tout segment modifié est réaudité avant l’audio.'}));
    const titleLabel=node('label',{className:'draft-main-title',text:'Titre de l’épisode'});const titleInput=node('input',{className:'draft-title',attrs:{type:'text',maxlength:'180',required:'',value:episode.outline?.title||episodeTitle(episode)}});titleLabel.append(titleInput);editor.append(titleLabel);
    (episode.chapters||[]).forEach((chapter,index)=>{const card=node('fieldset',{className:'draft-chapter'});card.dataset.chapterId=chapter.id;card.append(node('legend',{text:`Chapitre ${index+1} · ${chapter.duration_minutes||'—'} min`}));const chapterTitle=node('input',{className:'draft-chapter-title',attrs:{type:'text',maxlength:'180',required:'',value:chapter.title||''}});const summary=node('textarea',{className:'draft-summary',attrs:{rows:'2',maxlength:'1200','aria-label':`Résumé du chapitre ${index+1}`}});summary.value=chapter.summary||'';card.append(node('label',{text:'Titre du chapitre'}),chapterTitle,node('label',{text:'Résumé'}),summary);
      (chapter.segments||[]).forEach(segment=>{const block=node('article',{className:'draft-segment'});block.dataset.segmentId=segment.id;const sourceText=(segment.source_ids||[]).length?`Sources verrouillées : ${segment.source_ids.join(', ')}`:'Aucune source liée';block.append(node('div',{className:'draft-segment-meta',text:`${segment.speaker} · ${segment.evidence_status} · ${sourceText}`}));const area=node('textarea',{attrs:{rows:'6',maxlength:'7000',required:'','aria-label':`Texte ${segment.id}`}});area.value=segment.text||'';block.append(area);card.append(block);});editor.append(card);});
    const actions=node('div',{className:'draft-actions'});const cancel=node('button',{className:'button ghost',text:'Annuler',attrs:{type:'button'}});cancel.addEventListener('click',()=>editor.remove());actions.append(cancel,node('button',{className:'primary-action draft-save',text:'Sauvegarder et contrôler',attrs:{type:'submit'}}));editor.append(actions,node('p',{className:'form-message draft-message',attrs:{role:'status'}}));host.append(editor);editor.scrollIntoView({behavior:'smooth',block:'start'});
  }
  function renderProgress(episode) {
    if(!episode){$('progressPercent').textContent='0 %';$('progressBar').style.width='0%';$('progressMessage').textContent='Aucune génération en cours.';$('currentEpisode').classList.add('hidden');return;}
    const percent=Math.max(0,Math.min(100,Number(typeof episode.progress==='number'?episode.progress:episode.progress?.percent||0)));
    $('progressPercent').textContent=`${percent} %`;$('progressBar').style.width=`${percent}%`;
    $('progressMessage').textContent=episode.message||episode.progress?.message||episode.status||'Préparation…';
    const stage=normalizedStage(episode.stage||episode.progress?.stage||episode.status);const activeIndex=stageOrder.indexOf(stage);
    document.querySelectorAll('#progressSteps li').forEach((item,index)=>{item.classList.toggle('active',index===activeIndex&&episode.status!=='completed');item.classList.toggle('done',episode.status==='completed'||index<activeIndex);});
    const root=$('currentEpisode');root.replaceChildren();root.classList.remove('hidden');
    root.append(node('h3',{text:episodeTitle(episode)}),node('p',{className:'muted',text:`${episode.input?.format_label||episode.input?.format||'Podcast'} · ${episode.input?.duration_minutes||episode.estimate?.duration_minutes||'—'} min · ${episode.input?.level||'doctoral'} · ${episode.estimate?.generation_profile_label||episode.input?.resolved_generation_profile||'Équilibré'}`}));
    if(episode.outline?.chapters?.length){const list=node('ol');episode.outline.chapters.forEach(chapter=>list.append(node('li',{text:`${chapter.start_label||''} ${chapter.title}`.trim()})));root.append(list);}
    if(episode.quality){
      const quality=episode.quality;const ratio=Math.round(Number(quality.word_ratio||0)*100);const card=node('section',{className:`review-card ${quality.status==='PASSED'?'passed':'blocked'}`});
      card.append(node('p',{className:'eyebrow',text:'Qualité pédagogique'}),node('strong',{text:quality.status==='PASSED'?'Durée utile et progression validées':'Script à approfondir'}),node('p',{className:'muted',text:`${Number(quality.word_count||0).toLocaleString('fr-FR')} mots / cible ${Number(quality.target_words||0).toLocaleString('fr-FR')} · couverture ${ratio} % · ${quality.source_metrics?.page_count||0} page(s) représentée(s)`}));
      if(quality.blocking_issues?.length){const list=node('ul',{className:'audit-blockers'});quality.blocking_issues.slice(0,8).forEach(item=>list.append(node('li',{text:`${item.chapter_id} — ${item.issue}`})));card.append(list);}
      root.append(card);
    }
    if(episode.audit){
      const totals=episode.audit.totals||{};const audit=node('section',{className:`review-card ${episode.audit.status==='PASSED'?'passed':'blocked'}`});
      audit.append(node('p',{className:'eyebrow',text:'Contrôle scientifique'}),node('strong',{text:episode.audit.status==='PASSED'?'Audit réussi':'Audio bloqué'}),node('p',{className:'muted',text:`${Number(totals.supported||0)} soutenu(s) · ${Number(totals.partial||0)} partiel(s) · ${Number(totals.inferences||0)} inférence(s) explicite(s) · ${Number(totals.blocking||0)} blocage(s)`}));
      if(episode.audit.blocking_segments?.length){const list=node('ul',{className:'audit-blockers'});episode.audit.blocking_segments.slice(0,8).forEach(item=>list.append(node('li',{text:`${item.segment_id} — ${item.reason}`})));audit.append(list);}
      root.append(audit);
    }
    if(episode.sources?.length){
      const sources=node('section',{className:'source-review'});sources.append(node('p',{className:'eyebrow',text:`Passages retenus · ${episode.sources.length}`}));
      episode.sources.slice(0,10).forEach(source=>{const detail=node('details');const page=source.locator?.page?` · p. ${source.locator.page}`:'';detail.append(node('summary',{text:`${source.source_id} · ${source.document||source.title}${page} · ${source.status||'UNVERIFIED'}`}),node('p',{text:String(source.passage||'Passage indisponible').slice(0,900)}));const originalUrl=source.original_document_url||source.document_url;if(originalUrl)detail.append(makeLink('Source originale',originalUrl,'source-link'));if(source.translation_document_url)detail.append(makeLink('Traduction française',source.translation_document_url,'source-link'));sources.append(detail);});
      if(episode.sources.length>10)sources.append(node('p',{className:'muted',text:`${episode.sources.length-10} autre(s) passage(s) dans le fichier Sources.`}));root.append(sources);
    }
    if(episode.status==='awaiting_review'){
      const actions=node('div',{className:'review-actions'});actions.append(makeLink('Lire le transcript',fileUrl(episode.id,'transcript'),'button ghost'),makeLink('Guide doctoral',fileUrl(episode.id,'study'),'button ghost'),makeLink('Voir toutes les sources',fileUrl(episode.id,'sources'),'button ghost'),makeLink('Télécharger l’audit',fileUrl(episode.id,'audit'),'button ghost'));
      const edit=node('button',{className:'button ghost',text:'Modifier le plan et le transcript',attrs:{type:'button'}});edit.addEventListener('click',()=>openDraftEditor(episode));actions.append(edit);
      const approve=node('button',{className:'primary-action',text:'Valider et générer l’audio',attrs:{type:'button'}});approve.addEventListener('click',()=>approveEpisode(episode));
      const cancelPreview=node('button',{className:'cancel-audio-action',text:'Annuler et repartir à zéro',attrs:{type:'button',disabled:'',title:'Disponible dès que la génération audio a démarré'}});
      actions.append(approve,cancelPreview,node('p',{className:'muted',text:'Pendant la synthèse, vous pourrez la mettre en pause ou supprimer l’audio incomplet pour repartir à zéro.'}));root.append(actions);
    }
    if(episode.audio_approved&&['queued','analyzing','planning','scripting','auditing','audio','assembling','cancelling'].includes(episode.status)){
      const actions=node('div',{className:'review-actions audio-cancel-actions'});
      const pause=node('button',{className:'button ghost',text:episode.status==='cancelling'?'Arrêt en cours…':'Mettre en pause',attrs:{type:'button'}});
      const discard=node('button',{className:'cancel-audio-action',text:episode.status==='cancelling'?'Arrêt en cours…':'Annuler et repartir à zéro',attrs:{type:'button'}});
      pause.disabled=discard.disabled=episode.status==='cancelling';
      pause.addEventListener('click',()=>cancelEpisodeAudio(episode.id,pause,false));
      discard.addEventListener('click',()=>cancelEpisodeAudio(episode.id,discard,true));
      actions.append(pause,discard,node('p',{className:'muted',text:'Pause conserve les segments. Annuler supprime uniquement l’audio incomplet et conserve le transcript et les sources.'}));root.append(actions);
    }
    if(episode.status==='review_blocked'){
      const actions=node('div',{className:'review-actions'});actions.append(makeLink('Lire le transcript',fileUrl(episode.id,'transcript'),'button ghost'),makeLink('Voir les sources',fileUrl(episode.id,'sources'),'button ghost'),makeLink('Télécharger l’audit',fileUrl(episode.id,'audit'),'button ghost'));
      const edit=node('button',{className:'button ghost',text:'Corriger le plan et le transcript',attrs:{type:'button'}});edit.addEventListener('click',()=>openDraftEditor(episode));actions.append(edit);
      const retry=node('button',{className:'primary-action',text:'Relancer uniquement l’audit',attrs:{type:'button'}});retry.addEventListener('click',()=>retryAudit(episode.id));actions.append(retry);root.append(actions);
      if(episode.authorization_assessment?.eligible){
        const authorization=node('section',{className:'authorization-card'});
        authorization.append(node('strong',{text:'Autoriser l’écoute pédagogique avec réserves'}),node('p',{className:'muted',text:'Disponible uniquement parce que les blocages concernent des questions, transitions ou interprétations explicites. Cette action ne valide scientifiquement aucun contenu.'}));
        const reason=node('textarea',{attrs:{rows:'3',maxlength:'1200','aria-label':'Motif de l’autorisation'}});reason.value='Comprendre et travailler mon propre projet de recherche sous forme de leçon audio.';
        const confirmLabel=node('label',{className:'authorization-confirm'}),confirmBox=node('input',{attrs:{type:'checkbox'}});confirmLabel.append(confirmBox,node('span',{text:'Je comprends que cette autorisation de mise en voix ne transforme ni le document ni le podcast en preuve scientifique.'}));
        const authorize=node('button',{className:'authorization-action',text:'Autoriser avec réserves et générer l’audio',attrs:{type:'button'}});
        authorize.addEventListener('click',()=>approveWithReservations(episode,reason,confirmBox,authorize));authorization.append(reason,confirmLabel,authorize);root.append(authorization);
      }else if(episode.authorization_assessment?.hard_blocking_count){
        root.append(node('p',{className:'hard-block-note',text:'Autorisation impossible : au moins une affirmation, une source citée ou une contradiction doit être corrigée avant l’audio.'}));
      }
    }
    if(episode.status==='quality_blocked'){
      const actions=node('div',{className:'review-actions'});actions.append(makeLink('Lire le transcript',fileUrl(episode.id,'transcript'),'button ghost'),makeLink('Voir le rapport qualité',fileUrl(episode.id,'quality'),'button ghost'),makeLink('Voir les sources',fileUrl(episode.id,'sources'),'button ghost'));
      const retry=node('button',{className:'primary-action',text:'Réécrire les chapitres insuffisants',attrs:{type:'button'}});retry.addEventListener('click',()=>retryScript(episode.id));actions.append(retry);root.append(actions);
    }
    if(episode.status==='completed'){
      root.append(makeLink('Écouter le podcast',fileUrl(episode.id,'audio'),'button ghost'));
      if(episode.input?.options?.speak_source_ids!==false){const cleanAudio=node('button',{className:'button ghost',text:'Recréer l’audio sans repères RAG',attrs:{type:'button'}});cleanAudio.addEventListener('click',()=>regenerateEpisodeAudio(episode.id,false));root.append(cleanAudio);}
    }
    if(episode.status==='failed'){root.append(node('p',{className:'episode-error',text:episode.last_error?.message||'La génération a été interrompue.'}));const retry=node('button',{className:'button ghost',text:'Reprendre au dernier segment',attrs:{type:'button'}});retry.addEventListener('click',()=>resumeEpisode(episode.id));root.append(retry);}
  }
  function makeLink(label,href,className='',download=false){const link=node('a',{className,text:label});const safe=safeHref(href);if(safe)link.href=safe;if(download)link.download='';return link;}
  function addAction(root,label,handler){const button=node('button',{text:label,attrs:{type:'button'}});button.addEventListener('click',handler);root.append(button);}
  async function toggleEpisodeReader(card,summary,audio,trigger){
    const existing=card.querySelector('.episode-reader');if(existing){existing.classList.toggle('hidden');trigger.textContent=existing.classList.contains('hidden')?'Chapitres et sources':'Masquer les chapitres';return;}
    trigger.disabled=true;trigger.textContent='Chargement…';
    try{
      const episode=await request(apiPath(`/podcasts?id=${encodeURIComponent(summary.id)}`));const sources=new Map((episode.sources||[]).map(source=>[source.source_id,source]));const chapters=episode.timeline?.chapters||[];
      const reader=node('section',{className:'episode-reader'});const head=node('div',{className:'reader-head'});head.append(node('strong',{text:'Navigation de l’épisode'}),node('span',{text:episode.timeline?.timings_are_estimates?'Repères temporels estimés':'Repères temporels'}));reader.append(head);
      if(!chapters.length){reader.append(node('p',{className:'muted',text:'Cet ancien épisode ne possède pas encore de chronologie détaillée.'}));}
      chapters.forEach(marker=>{
        const chapter=(episode.chapters||[]).find(item=>item.id===marker.id)||{};const block=node('article',{className:'chapter-marker'});const jump=node('button',{className:'chapter-jump',attrs:{type:'button'}});jump.append(node('span',{text:formatClock(marker.start_seconds)}),node('strong',{text:marker.title||chapter.title||'Chapitre'}));jump.addEventListener('click',()=>{if(!audio)return;audio.currentTime=Math.min(Number(marker.start_seconds)||0,audio.duration||Number(marker.start_seconds)||0);audio.play().catch(()=>{});localStorage.setItem(`aios-podcast-position:${summary.id}`,String(Math.floor(audio.currentTime)));});block.append(jump);
        if(chapter.summary||marker.summary)block.append(node('p',{className:'chapter-summary',text:chapter.summary||marker.summary}));
        const sourceIds=[...new Set(marker.source_ids||[])];if(sourceIds.length){const links=node('div',{className:'chapter-sources'});links.append(node('span',{text:'Sources :'}));sourceIds.forEach(id=>{const source=sources.get(id);if(source?.document_url)links.append(makeLink(`${id}${source.locator?.page?` · p. ${source.locator.page}`:''}`,source.document_url));else links.append(node('span',{className:'source-chip',text:id}));});block.append(links);}
        const transcript=node('details',{className:'chapter-transcript'});transcript.append(node('summary',{text:'Afficher le transcript de ce chapitre'}));(chapter.segments||[]).forEach(segment=>{const row=node('div',{className:'transcript-segment'});row.append(node('strong',{text:`${segment.speaker} · ${segment.evidence_status}`}),node('p',{text:segment.text}));transcript.append(row);});block.append(transcript);reader.append(block);
      });
      card.insertBefore(reader,card.querySelector('.episode-actions'));trigger.textContent='Masquer les chapitres';
    }catch(error){card.append(node('p',{className:'episode-error',text:`Lecteur détaillé indisponible : ${error.message}`}));trigger.textContent='Réessayer les chapitres';}finally{trigger.disabled=false;}
  }
  async function populateLearningMicrophones(select,requestPermission=false){
    if(!navigator.mediaDevices?.enumerateDevices){select.replaceChildren(option(select,'','Microphone indisponible',true));select.disabled=true;return;}
    let permissionStream=null;
    try{
      if(requestPermission)permissionStream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      const devices=(await navigator.mediaDevices.enumerateDevices()).filter(device=>device.kind==='audioinput');select.replaceChildren();option(select,'','Microphone système par défaut');devices.forEach((device,index)=>option(select,device.deviceId,device.label||`Microphone ${index+1}`));
      const saved=localStorage.getItem('aiosPodcastLearningMic')||'';if([...select.options].some(item=>item.value===saved))select.value=saved;select.disabled=false;select.onchange=()=>localStorage.setItem('aiosPodcastLearningMic',select.value);
    }catch(error){select.replaceChildren();option(select,'',`Microphone inaccessible · ${error.message}`,true);select.disabled=true;}finally{permissionStream?.getTracks().forEach(track=>track.stop());}
  }
  async function recordLearningAnswer(answer,micSelect,status,button){
    if(state.learningRecording){state.learningRecording.recorder.stop();return;}
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){status.textContent='Enregistrement audio non pris en charge par ce navigateur.';return;}
    let stream;
    try{
      const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true};if(micSelect?.value)audio.deviceId={exact:micSelect.value};stream=await navigator.mediaDevices.getUserMedia({audio,video:false});
      const chunks=[];let recorder;try{recorder=new MediaRecorder(stream,{audioBitsPerSecond:64000});}catch{recorder=new MediaRecorder(stream);}const stopTimer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},600000);
      state.learningRecording={recorder,stream,button};button.textContent='Arrêter et transcrire';button.classList.add('recording');status.textContent='Écoute en cours · vous pouvez parler jusqu’à 10 minutes.';
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      recorder.onstop=async()=>{clearTimeout(stopTimer);stream.getTracks().forEach(track=>track.stop());state.learningRecording=null;button.disabled=true;button.classList.remove('recording');button.textContent='Répondre au micro';status.textContent='Transcription locale en cours…';try{const blob=new Blob(chunks,{type:recorder.mimeType||'audio/webm'});const response=await fetch(apiPath('/transcribe'),{method:'POST',headers:{'content-type':blob.type,'x-language':'fr'},body:blob});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||`HTTP ${response.status}`);if(!body.text?.trim())throw new Error('aucune parole reconnue');answer.value=body.text.trim();answer.dispatchEvent(new Event('input',{bubbles:true}));status.textContent='Transcription prête · relisez puis lancez l’évaluation.';}catch(error){status.textContent=`Transcription indisponible : ${error.message}`;}finally{button.disabled=false;}};
      recorder.start(250);
    }catch(error){stream?.getTracks().forEach(track=>track.stop());state.learningRecording=null;button.classList.remove('recording');button.textContent='Répondre au micro';status.textContent=`Micro indisponible : ${error.message}`;}
  }
  function stopLearningVoice(){if(state.learningVoiceAudio){state.learningVoiceAudio.pause();state.learningVoiceAudio.src='';state.learningVoiceAudio=null;}}
  async function speakLearningText(textValue,status,onEnded){
    const text=String(textValue||'').replace(/https?:\/\/\S+/g,'').replace(/[`*_#>|]/g,' ').replace(/\s+/g,' ').trim();if(!text)return;stopLearningVoice();status.textContent='Préparation de la voix Remy…';
    try{const response=await fetch(apiPath('/speech'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text,project:'these'})});if(!response.ok){const body=await response.json().catch(()=>({}));throw new Error(body.error||`HTTP ${response.status}`);}const blob=await response.blob();const objectUrl=URL.createObjectURL(blob);const audio=new Audio(objectUrl);state.learningVoiceAudio=audio;status.textContent='Le jury parle…';audio.onended=()=>{URL.revokeObjectURL(objectUrl);state.learningVoiceAudio=null;status.textContent='À vous de répondre.';if(typeof onEnded==='function')onEnded();};audio.onerror=()=>{URL.revokeObjectURL(objectUrl);state.learningVoiceAudio=null;status.textContent='Lecture vocale interrompue.';};await audio.play();}catch(error){state.learningVoiceAudio=null;status.textContent=`Voix indisponible : ${error.message}`;}
  }
  function openOralDefense(lab,episode,micSelect){
    let pane=lab.querySelector('.oral-defense');if(pane){pane.classList.toggle('hidden');if(!pane.classList.contains('hidden'))pane.scrollIntoView({behavior:'smooth',block:'nearest'});return;}
    const first=(episode.learning?.questions||[]).find(question=>question.type==='jury');if(!first){lab.append(node('p',{className:'episode-error',text:'Aucune question de jury disponible pour cet épisode.'}));return;}
    pane=node('section',{className:'oral-defense'});let sessionId=null;let currentQuestion=first.prompt;const title=node('div',{className:'oral-defense-head'});title.append(node('div',{}));title.firstChild.append(node('p',{className:'eyebrow',text:'Simulation persistante'}),node('h3',{text:'Soutenance orale continue'}));const close=node('button',{className:'learning-tab',text:'Fermer',attrs:{type:'button'}});close.addEventListener('click',()=>{stopLearningVoice();pane.classList.add('hidden');});title.append(close);
    const question=node('p',{className:'oral-current-question',text:currentQuestion});const status=node('p',{className:'voice-status',text:'Prêt · démarrez quand vous le souhaitez.'});const history=node('div',{className:'oral-history'});const answer=node('textarea',{attrs:{rows:'5',placeholder:'Répondez à l’oral ou au clavier. Votre session reste attachée à cet épisode.'}});const controls=node('div',{className:'oral-controls'});const listen=node('button',{className:'mic-answer',text:'Répondre au micro',attrs:{type:'button'}});listen.addEventListener('click',()=>recordLearningAnswer(answer,micSelect,status,listen));const read=node('button',{className:'learning-tab',text:'Écouter la question',attrs:{type:'button'}});read.addEventListener('click',()=>speakLearningText(currentQuestion,status));const send=node('button',{className:'learning-submit',text:'Envoyer ma réponse',attrs:{type:'button'}});const handsLabel=node('label',{className:'hands-free-choice'});const hands=node('input',{attrs:{type:'checkbox'}});handsLabel.append(hands,node('span',{text:'Enchaîner l’écoute après chaque relance'}));
    send.addEventListener('click',async()=>{const value=answer.value.trim();if(value.length<20){status.textContent='Développez votre réponse sur au moins quelques phrases.';return;}send.disabled=true;listen.disabled=true;status.textContent='Le jury local analyse votre réponse…';try{const result=await request(apiPath('/podcasts/learning/oral-turn'),{method:'POST',body:JSON.stringify({id:episode.id,question_id:first.id,session_id:sessionId,answer:value})});sessionId=result.session_id;const exchange=node('article',{className:'oral-exchange'});exchange.append(node('strong',{text:`Question ${result.turn_count} · score ${result.turn.feedback.score??'—'}/100`}),node('p',{text:result.turn.question}),node('blockquote',{text:value}),node('p',{text:result.turn.feedback.feedback}));history.prepend(exchange);episode.learning_progress=episode.learning_progress||{version:1,attempts:[]};episode.learning_progress.attempts.push({...result.turn,question_id:first.id});answer.value='';await loadLearningDashboard();if(result.next_question){currentQuestion=result.next_question;question.textContent=currentQuestion;const spoken=`${result.turn.feedback.feedback} Question suivante. ${currentQuestion}`;await speakLearningText(spoken,status,hands.checked?()=>recordLearningAnswer(answer,micSelect,status,listen):null);}else{question.textContent='Session terminée après douze échanges. Vos réponses et vos échéances de révision ont été enregistrées.';status.textContent='Soutenance terminée.';send.disabled=true;read.disabled=true;}}catch(error){status.textContent=error.message;}finally{if(question.textContent.startsWith('Session terminée'))return;send.disabled=false;listen.disabled=false;}});
    controls.append(listen,read,send);pane.append(title,node('p',{className:'privacy-note',text:'Les réponses, scores et relances sont archivés dans l’épisode. La transcription et l’analyse restent locales. Le texte lu par Remy utilise le moteur Microsoft Edge TTS déjà autorisé.'}),question,status,handsLabel,answer,controls,history);lab.append(pane);pane.scrollIntoView({behavior:'smooth',block:'nearest'});speakLearningText(currentQuestion,status,hands.checked?()=>recordLearningAnswer(answer,micSelect,status,listen):null);
  }
  function renderLearningQuestions(root,episode,mode,audio,micSelect,focusId=null){
    root.replaceChildren();const questions=(episode.learning?.questions||[]).filter(question=>mode==='jury'?question.type==='jury':question.type!=='jury');const sources=new Map((episode.sources||[]).map(source=>[source.source_id,source]));const attempts=episode.learning_progress?.attempts||[];
    if(!questions.length){root.append(node('p',{className:'muted',text:'Aucune question disponible dans ce mode. Le pack sera complété lors de la prochaine génération.'}));return;}
    questions.forEach(question=>{
      const card=node('article',{className:'learning-question'});card.append(node('p',{className:'question-type',text:`${question.type==='jury'?'Jury de soutenance':'Entraînement'} · ${question.difficulty||'doctoral'} · ${question.status||'INFERENCE'}`}),node('h4',{text:question.prompt}));
      if(question.source_ids?.length){const refs=node('div',{className:'chapter-sources'});refs.append(node('span',{text:'Passages à mobiliser :'}));question.source_ids.forEach(id=>{const source=sources.get(id);refs.append(source?.document_url?makeLink(`${id}${source.locator?.page?` · p. ${source.locator.page}`:''}`,source.document_url):node('span',{className:'source-chip',text:id}));});card.append(refs);}
      card.dataset.questionId=question.id;if(question.id===focusId)card.classList.add('due-focus');const latest=[...attempts].reverse().find(attempt=>attempt.question_id===question.id);const answer=node('textarea',{attrs:{rows:'5',placeholder:'Construisez votre réponse ici. Elle sera enregistrée uniquement dans AIOS.'}});if(latest?.answer)answer.value=latest.answer;const audioTools=node('div',{className:'learning-audio-tools'});const micButton=node('button',{className:'mic-answer',text:'Répondre au micro',attrs:{type:'button'}});const voiceStatus=node('span',{className:'voice-status',text:'Audio brut supprimé après transcription locale.'});micButton.addEventListener('click',()=>recordLearningAnswer(answer,micSelect,voiceStatus,micButton));audioTools.append(micButton,voiceStatus);const submit=node('button',{className:'learning-submit',text:latest?'Réévaluer ma réponse':'Enregistrer et évaluer',attrs:{type:'button'}});const feedback=node('div',{className:'learning-feedback'});
      const showFeedback=attempt=>{feedback.replaceChildren();if(!attempt?.feedback)return;const result=attempt.feedback;feedback.append(node('strong',{text:result.score===null?'Retour pédagogique':`Score de construction : ${result.score}/100`}),node('p',{text:result.feedback}),node('p',{className:'muted',text:`Prochaine étape : ${result.next_step}`}));const next=(episode.learning?.questions||[]).find(item=>item.id===result.next_question_id);if(next)feedback.append(node('p',{className:'learning-next',text:`Question recommandée : ${next.prompt}`}));const recommendations=node('div',{className:'learning-recommendations'});const marker=(episode.timeline?.chapters||[]).find(item=>item.id===question.chapter_id);if(audio&&marker){const replay=node('button',{text:'Réécouter ce chapitre',attrs:{type:'button'}});replay.addEventListener('click',()=>{audio.currentTime=Number(marker.start_seconds)||0;audio.play().catch(()=>{});});recommendations.append(replay);}if(result.score!==null&&result.score<70){const prepare=node('button',{text:'Préparer un podcast Feynman ciblé',attrs:{type:'button'}});prepare.addEventListener('click',()=>{$('topic').value=`Explique-moi progressivement cette difficulté : ${question.prompt}`;$('format').value='feynman';$('duration').value='10';scheduleEstimate();document.querySelector('.composer')?.scrollIntoView({behavior:'smooth'});$('topic').focus();});recommendations.append(prepare);}feedback.append(recommendations,node('small',{text:'Évaluation du modèle local · INFERENCE · ne constitue pas une preuve scientifique'}));};showFeedback(latest);
      submit.addEventListener('click',async()=>{const value=answer.value.trim();if(value.length<20){feedback.replaceChildren(node('p',{className:'episode-error',text:'Développez votre réponse sur au moins quelques phrases.'}));return;}submit.disabled=true;submit.textContent='Évaluation locale…';try{const result=await request(apiPath('/podcasts/learning/evaluate'),{method:'POST',body:JSON.stringify({id:episode.id,question_id:question.id,answer:value})});episode.learning_progress=episode.learning_progress||{version:1,attempts:[]};episode.learning_progress.attempts.push(result.attempt);showFeedback(result.attempt);await loadLearningDashboard();}catch(error){feedback.replaceChildren(node('p',{className:'episode-error',text:error.message}));}finally{submit.disabled=false;submit.textContent='Réévaluer ma réponse';}});
      card.append(answer,audioTools,submit,feedback);root.append(card);
    });
    if(focusId)setTimeout(()=>root.querySelector(`[data-question-id="${CSS.escape(focusId)}"]`)?.scrollIntoView({behavior:'smooth',block:'center'}),80);
  }
  async function openLearning(card,summary,mode,trigger,audio,focusId=null){
    let lab=card.querySelector('.learning-lab');if(lab?.dataset.ready==='true'){lab.classList.remove('hidden');renderLearningQuestions(lab.querySelector('.learning-questions'),lab.episodeData,mode,audio,lab.querySelector('.learning-mic-select'),focusId);lab.querySelectorAll('.learning-tab').forEach(item=>item.classList.toggle('active',item.dataset.mode===mode));lab.scrollIntoView({behavior:'smooth',block:'nearest'});return;}
    trigger.disabled=true;trigger.textContent='Préparation…';
    try{
      const episode=await request(apiPath(`/podcasts?id=${encodeURIComponent(summary.id)}`));lab=node('section',{className:'learning-lab'});lab.dataset.ready='true';lab.episodeData=episode;const head=node('div',{className:'learning-head'});head.append(node('div',{}));head.firstChild.append(node('p',{className:'eyebrow',text:'Apprentissage interactif'}),node('h3',{text:'Consolider cet épisode'}));head.append(node('p',{className:'muted',text:`${episode.learning_progress?.attempts?.length||0} réponse(s) enregistrée(s) localement`}));const tabs=node('div',{className:'learning-tabs'});const micTools=node('div',{className:'learning-mic-row'});const micSelect=node('select',{className:'learning-mic-select',attrs:{'aria-label':'Microphone pour les réponses'}});const refreshMic=node('button',{className:'learning-tab',text:'Actualiser les micros',attrs:{type:'button'}});refreshMic.addEventListener('click',()=>populateLearningMicrophones(micSelect,true));micTools.append(micSelect,refreshMic);for(const [value,label] of [['revision','Quiz doctoral'],['jury','Simulation de soutenance']]){const tab=node('button',{className:`learning-tab${value===mode?' active':''}`,text:label,attrs:{type:'button'}});tab.dataset.mode=value;tab.addEventListener('click',()=>{tabs.querySelectorAll('.learning-tab').forEach(item=>item.classList.toggle('active',item===tab));renderLearningQuestions(questions,episode,value,audio,micSelect);});tabs.append(tab);}const oral=node('button',{className:'learning-tab oral-launch',text:'Soutenance orale continue',attrs:{type:'button'}});oral.addEventListener('click',()=>openOralDefense(lab,episode,micSelect));tabs.append(oral);const questions=node('div',{className:'learning-questions'});lab.append(head,tabs,micTools,node('p',{className:'privacy-note',text:'Transcription et évaluation par les moteurs locaux AIOS. Seul le texte validé est archivé ; l’audio brut est supprimé après transcription. Aucune API externe n’est utilisée.'}),questions);populateLearningMicrophones(micSelect,false);renderLearningQuestions(questions,episode,mode,audio,micSelect,focusId);card.insertBefore(lab,card.querySelector('.episode-actions'));lab.scrollIntoView({behavior:'smooth',block:'nearest'});
    }catch(error){card.append(node('p',{className:'episode-error',text:`Mode apprentissage indisponible : ${error.message}`}));}finally{trigger.disabled=false;trigger.textContent=mode==='jury'?'Jury de soutenance':'Quiz doctoral';}
  }
  function episodeCard(episode){
    const card=node('article',{className:'episode-card'});card.dataset.episodeId=episode.id;card.append(node('p',{className:'eyebrow',text:(episode.status||'inconnu').toUpperCase()}),node('h3',{text:episodeTitle(episode)}));
    const sourceCount=Number(episode.source_count||episode.sources?.length||0);const targetMinutes=episode.input?.duration_minutes||episode.estimate?.duration_minutes||'—';const actualMinutes=episode.actual_duration_seconds?`${Math.floor(episode.actual_duration_seconds/60)} min ${Math.round(episode.actual_duration_seconds%60)} audio / cible ${targetMinutes}`:`${targetMinutes} min cible`;const meta=node('div',{className:'episode-meta'});[formatDate(episode.created_at),episode.input?.format_label||episode.input?.format,actualMinutes,`${episode.input?.speakers||1} voix`,`${sourceCount} source${sourceCount===1?'':'s'}`].filter(Boolean).forEach(value=>meta.append(node('span',{text:value})));card.append(meta);
    let audio=null;if(episode.status==='completed'){audio=node('audio',{attrs:{controls:'',preload:'metadata',src:fileUrl(episode.id,'audio')}});const saved=Number(localStorage.getItem(`aios-podcast-position:${episode.id}`)||0);if(Number.isFinite(saved)&&saved>0)audio.addEventListener('loadedmetadata',()=>{audio.currentTime=Math.min(saved,audio.duration||saved);},{once:true});audio.addEventListener('timeupdate',()=>{if(Number.isFinite(audio.currentTime))localStorage.setItem(`aios-podcast-position:${episode.id}`,String(Math.floor(audio.currentTime)));});card.append(audio);}
    if(episode.last_error?.message)card.append(node('p',{className:'episode-error',text:episode.last_error.message}));if(episode.duration_note)card.append(node('p',{className:'muted',text:episode.duration_note}));
    const actions=node('div',{className:'episode-actions'});if(episode.status==='completed'){const chapters=node('button',{text:'Chapitres et sources',attrs:{type:'button'}});chapters.addEventListener('click',()=>toggleEpisodeReader(card,episode,audio,chapters));const quiz=node('button',{text:'Quiz doctoral',attrs:{type:'button'}});quiz.dataset.learningMode='revision';quiz.addEventListener('click',()=>openLearning(card,episode,'revision',quiz,audio));const jury=node('button',{text:'Jury de soutenance',attrs:{type:'button'}});jury.dataset.learningMode='jury';jury.addEventListener('click',()=>openLearning(card,episode,'jury',jury,audio));actions.append(chapters,quiz,jury,makeLink('Guide doctoral',fileUrl(episode.id,'study')),makeLink('Transcript',fileUrl(episode.id,'transcript')),makeLink('Sources',fileUrl(episode.id,'sources')),makeLink('Plan',fileUrl(episode.id,'outline')),makeLink('Télécharger MP3',fileUrl(episode.id,'audio',true),'',true));
      const tracking=node('div',{className:'episode-tracking'});const listened=node('button',{className:episode.listened?'tracking-done':'',text:episode.listened?'✓ Podcast écouté':'Marquer comme écouté',attrs:{type:'button'}});listened.addEventListener('click',()=>markPodcastListened(episode,listened));tracking.append(listened);
      const sourceIds=[...new Set(episode.input?.selected_source_ids||[])];if(sourceIds.length){const allRead=sourceIds.every(id=>['READ','ANNOTATED','HUMAN_VALIDATED'].includes(state.readingById.get(id)?.status));const read=node('button',{className:allRead?'tracking-done':'',text:allRead?'✓ Source réellement lue':sourceIds.length===1?'J’ai lu la source':'J’ai lu les sources',attrs:{type:'button'}});read.addEventListener('click',()=>markPodcastSourcesRead(episode,read));tracking.append(read);}tracking.append(node('small',{text:'Écouter un podcast ne valide jamais automatiquement la lecture de sa source.'}));card.append(tracking);
    }if(['awaiting_review','review_blocked','quality_blocked'].includes(episode.status))addAction(actions,'Examiner',async()=>{state.activeId=episode.id;await refreshActive();document.querySelector('.progress-panel')?.scrollIntoView({behavior:'smooth'});});if(episode.status==='review_blocked')addAction(actions,'Relancer l’audit',()=>retryAudit(episode.id));if(episode.status==='quality_blocked')addAction(actions,'Réécrire',()=>retryScript(episode.id));if(['failed','paused'].includes(episode.status))addAction(actions,'Reprendre',()=>resumeEpisode(episode.id));if(!runningStatuses.has(episode.status))addAction(actions,'Supprimer',()=>removeEpisode(episode.id));card.append(actions);return card;
  }
  async function markPodcastListened(episode,button){button.disabled=true;try{await request(apiPath('/podcasts/engagement'),{method:'POST',body:JSON.stringify({id:episode.id,listened:!episode.listened,human_confirmation:true})});await loadEpisodes();}catch(error){button.disabled=false;$('formMessage').textContent=error.message;}}
  async function markPodcastSourcesRead(episode,button){const ids=[...new Set(episode.input?.selected_source_ids||[])];if(!ids.length)return;if(!confirm(`Confirmez-vous avoir réellement lu ${ids.length===1?'le document source':'les documents sources'} ? L’écoute du podcast seule ne suffit pas.`))return;button.disabled=true;try{for(const document_id of ids)await request(apiPath('/reading-center/progress'),{method:'POST',body:JSON.stringify({document_id,status:'READ'})});await loadEpisodes();}catch(error){button.disabled=false;$('formMessage').textContent=error.message;}}
  const roadSeconds=episode=>Math.max(0,Number(episode.actual_duration_seconds||episode.duration_seconds||0));
  const roadClock=seconds=>{const total=Math.max(0,Math.round(Number(seconds)||0)),hours=Math.floor(total/3600),minutes=Math.round((total%3600)/60);return hours?`${hours} h ${String(minutes).padStart(2,'0')}`:`${minutes} min`;};
  function roadEpisodes(){return state.road.ids.map(id=>state.episodes.find(item=>item.id===id)).filter(item=>item?.status==='completed'&&roadSeconds(item)>0);}
  function selectRoadEpisodes(){
    const target=Math.max(30,Number($('roadTarget').value)||240)*60,preferUnlistened=$('roadUnlistened').checked;
    const remaining=state.episodes.filter(item=>item.status==='completed'&&roadSeconds(item)>0).sort((a,b)=>preferUnlistened&&Boolean(a.listened)!==Boolean(b.listened)?(a.listened?1:-1):String(b.created_at||'').localeCompare(String(a.created_at||'')));
    const chosen=[];let total=0;
    while(remaining.length&&total<target){const need=target-total;let best=0,bestScore=Infinity;remaining.forEach((item,index)=>{const seconds=roadSeconds(item),overshoot=Math.max(0,seconds-need),distance=Math.abs(need-seconds),heardPenalty=preferUnlistened&&item.listened?target*.3:0,score=distance+overshoot*.35+heardPenalty;if(score<bestScore){best=index;bestScore=score;}});const [next]=remaining.splice(best,1);chosen.push(next);total+=roadSeconds(next);}
    state.road={ids:chosen.map(item=>item.id),index:0};localStorage.setItem('aios-road-playlist',JSON.stringify(state.road.ids));renderRoadPlaylist();
  }
  function renderRoadPlaylist(){
    const list=$('roadPlaylist'),items=roadEpisodes(),total=items.reduce((sum,item)=>sum+roadSeconds(item),0);list.replaceChildren();$('roadPlaylistDuration').textContent=`${roadClock(total)} préparée${items.length>1?'s':''}`;$('downloadRoadPlaylist').disabled=!items.length;
    items.forEach((episode,index)=>{const row=node('li',{className:index===state.road.index?'active':''});const open=node('button',{className:'road-item-title',text:episodeTitle(episode),attrs:{type:'button'}});open.addEventListener('click',()=>playRoadEpisode(index));row.append(node('span',{className:'road-index',text:String(index+1).padStart(2,'0')}),open,node('span',{className:'road-item-time',text:`${roadClock(roadSeconds(episode))}${episode.listened?' · écouté':''}`}));list.append(row);});
    if(!items.length){list.append(node('li',{className:'muted',text:'Aucun épisode terminé disponible pour composer ce trajet.'}));$('roadNowPlaying').classList.add('hidden');}
    $('roadMessage').textContent=items.length?`${items.length} épisode(s), soit ${roadClock(total)}. La lecture enchaînée marquera chaque épisode réellement terminé comme écouté.`:'';
  }
  function playRoadEpisode(index){const items=roadEpisodes();if(!items.length)return;state.road.index=Math.max(0,Math.min(items.length-1,index));const episode=items[state.road.index],audio=$('roadAudio');$('roadNowPlaying').classList.remove('hidden');$('roadNowTitle').textContent=`${state.road.index+1}/${items.length} · ${episodeTitle(episode)}`;audio.src=fileUrl(episode.id,'audio');audio.play().catch(()=>{$('roadMessage').textContent='Appuyez sur lecture pour autoriser le son dans le navigateur.';});renderRoadPlaylist();}
  async function finishRoadEpisode(){const items=roadEpisodes(),episode=items[state.road.index];if(!episode)return;episode.listened=true;episode.listened_at=new Date().toISOString();try{await request(apiPath('/podcasts/engagement'),{method:'POST',body:JSON.stringify({id:episode.id,listened:true,human_confirmation:true})});}catch(error){$('roadMessage').textContent=`Écoute terminée, mais le suivi n’a pas été enregistré : ${error.message}`;}if(state.road.index<items.length-1)playRoadEpisode(state.road.index+1);else{renderRoadPlaylist();$('roadMessage').textContent='Trajet terminé. Tous les épisodes arrivés à leur fin ont été marqués comme écoutés.';}}
  function downloadRoadEpisodes(){const items=roadEpisodes();if(!items.length)return;if(!confirm(`Télécharger ${items.length} MP3 ? Votre navigateur peut demander l’autorisation pour plusieurs téléchargements.`))return;items.forEach((episode,index)=>setTimeout(()=>{const link=document.createElement('a');link.href=fileUrl(episode.id,'audio',true);link.download=`${String(index+1).padStart(2,'0')} - ${episodeTitle(episode).replace(/[^a-z0-9à-ÿ -]/gi,'').slice(0,90)}.mp3`;document.body.append(link);link.click();link.remove();},index*450));}
  function restoreRoadPlaylist(){if(state.road.ids.length)return;try{const saved=JSON.parse(localStorage.getItem('aios-road-playlist')||'[]');if(Array.isArray(saved))state.road.ids=saved.map(String);}catch{}renderRoadPlaylist();}
  function renderEpisodes(episodes){const root=$('episodeList');root.replaceChildren();episodes.forEach(episode=>root.append(episodeCard(episode)));if(!episodes.length)root.append(node('p',{className:'muted',text:'Aucun épisode généré pour le moment.'}));}
  async function openDashboardQuestion(item){const target=item.examples?.[0]||item;const summary=state.episodes.find(episode=>episode.id===target.episode_id);const card=document.querySelector(`[data-episode-id="${CSS.escape(target.episode_id||'')}"]`);if(!summary||!card)return;const mode=target.question_type==='jury'?'jury':'revision';const trigger=card.querySelector(`[data-learning-mode="${mode}"]`);await openLearning(card,summary,mode,trigger||card.querySelector('.episode-actions button'),card.querySelector('audio'),target.question_id);}
  function knowledgeStatus(item){if(item.weak_count>0)return {label:'À renforcer',className:'weak'};if(item.average_score!==null&&item.average_score>=80)return {label:'Solide',className:'strong'};if(item.attempted_count>0)return {label:'En consolidation',className:'progressing'};return {label:'À découvrir',className:'new'};}
  function renderLearningAnalytics(data){
    state.learningDashboard=data;const coverage=data.knowledge_coverage||{};const summary=$('analyticsSummary');summary.replaceChildren();for(const [value,label,detail] of [[`${data.mastered||0}/${data.total_questions||0}`,'Questions consolidées','seuil pédagogique : 80/100'],[data.total_attempts||0,'Réponses travaillées','écrites et orales'],[coverage.concepts||0,'Concepts reliés','depuis la bibliothèque'],[coverage.hypotheses||0,'Hypothèses reliées','H1 à H4 quand documentées']]){const card=node('article',{className:'analytics-kpi'});card.append(node('strong',{text:value}),node('span',{text:label}),node('small',{text:detail}));summary.append(card);}
    const root=$('knowledgePriorities');root.replaceChildren();const items=data.knowledge?.[state.analyticsMode]||[];items.slice(0,12).forEach(item=>{const status=knowledgeStatus(item);const card=node('article',{className:`knowledge-card ${status.className}`});const head=node('div',{className:'knowledge-head'});head.append(node('h3',{text:item.label}),node('span',{className:'knowledge-status',text:status.label}));const measure=node('div',{className:'knowledge-measure'});const bar=node('span');bar.style.width=`${Math.max(3,Math.min(100,item.average_score??0))}%`;measure.append(bar);const detail=item.average_score===null?`${item.question_count} question(s) à découvrir`:`Moyenne ${item.average_score}/100 · ${item.mastered_count}/${item.question_count} maîtrisée(s)`;const actions=node('div',{className:'knowledge-actions'});if(item.examples?.length){const revise=node('button',{text:'Réviser',attrs:{type:'button'}});revise.addEventListener('click',()=>openDashboardQuestion(item));actions.append(revise);}for(const source of (item.source_links||[]).slice(0,1))actions.append(makeLink('Ouvrir la source',source.url));actions.append(makeLink('Ouvrir le manuscrit',`/manuscrit?topic=${encodeURIComponent(item.label)}`));card.append(head,node('p',{className:'knowledge-detail',text:detail}),measure,actions,node('small',{className:'relation-note',text:`Association apprentissage ↔ ${state.analyticsMode} · ${item.relation_status||'INFERENCE'}`}));root.append(card);});
    if(!root.children.length){const labels={concepts:'concepts',hypotheses:'hypothèses',authors:'auteurs',chapters:'chapitres'};root.append(node('div',{className:'analytics-empty',text:`Aucun lien avec les ${labels[state.analyticsMode]} n’est encore documenté dans les épisodes. Les prochains podcasts fondés sur la bibliothèque enrichiront automatiquement cette vue.`}));}
    const episodes=$('episodeProgress');episodes.replaceChildren();for(const item of data.episode_progress||[]){const card=node('article',{className:'episode-progress-card'});const head=node('div');head.append(node('strong',{text:item.episode_title}),node('span',{text:item.average_score===null?'Non commencé':`${item.average_score}/100`}));const track=node('div',{className:'episode-mastery-track'});const fill=node('span');fill.style.width=`${item.mastery_percent||0}%`;track.append(fill);const meta=node('p',{text:`${item.mastered}/${item.total} consolidées · ${item.due} à revoir${item.weak?` · ${item.weak} fragile(s)`:''}`});const open=node('button',{text:'Ouvrir l’épisode',attrs:{type:'button'}});open.addEventListener('click',()=>document.querySelector(`[data-episode-id="${CSS.escape(item.episode_id)}"]`)?.scrollIntoView({behavior:'smooth',block:'start'}));card.append(head,track,meta,open);episodes.append(card);}if(!episodes.children.length)episodes.append(node('p',{className:'muted',text:'Aucun épisode terminé à analyser.'}));
  }
  function renderLearningDashboard(data){
    $('learningStats').textContent=`${data.due||0} à revoir · ${data.mastered||0}/${data.total_questions||0} consolidées`;
    const root=$('learningQueue');root.replaceChildren();
    (data.daily_queue||[]).forEach(item=>{const card=node('article',{className:`daily-card ${String(item.priority||'').toLowerCase()}`});const priority=item.priority==='HIGH'?'Prioritaire':item.priority==='DUE'?'À revoir':'Nouvelle';card.append(node('p',{className:'question-type',text:`${priority} · ${item.question_type==='jury'?'Soutenance':'Révision'}`}),node('h3',{text:item.episode_title}),node('p',{text:item.question}));const meta=node('p',{className:'muted',text:item.last_score===null?'Pas encore travaillée':`Dernier score : ${item.last_score}/100`});const revise=node('button',{className:'learning-submit',text:'Réviser maintenant',attrs:{type:'button'}});revise.addEventListener('click',()=>openDashboardQuestion(item));card.append(meta,revise);root.append(card);});
    if(!root.children.length)root.append(node('p',{className:'muted',text:'Aucune révision prévue aujourd’hui. Continuez avec un nouvel épisode ou un chapitre à consolider.'}));
    renderLearningAnalytics(data);
  }
  async function loadLearningDashboard(){try{renderLearningDashboard(await request(apiPath('/podcasts/learning/dashboard?limit=8')));}catch(error){$('learningQueue').replaceChildren(node('p',{className:'episode-error',text:`Révisions indisponibles : ${error.message}`}));}}
  async function loadEpisodes(){try{const [data,reading]=await Promise.all([request(apiPath('/podcasts')),request(apiPath('/reading-center')).catch(()=>({documents:[]}))]);state.episodes=data.episodes||[];state.readingById=new Map((reading.documents||[]).map(item=>[item.id,item.reading||{}]));renderEpisodes(state.episodes);restoreRoadPlaylist();renderRoadPlaylist();const requested=new URLSearchParams(location.search).get('episode'),active=state.episodes.find(item=>item.id===requested)||state.episodes.find(item=>runningStatuses.has(item.status)||['awaiting_review','review_blocked','quality_blocked','paused','failed'].includes(item.status));if(active&&!state.activeId){state.activeId=active.id;await refreshActive();if(runningStatuses.has(active.status))startPolling();}}catch(error){$('episodeList').replaceChildren(node('p',{className:'episode-error',text:error.message}));}}
  async function refreshActive(){if(!state.activeId)return;try{const episode=await request(apiPath(`/podcasts?id=${encodeURIComponent(state.activeId)}`));renderProgress(episode);if(!runningStatuses.has(episode.status)){stopPolling();if(['cancelled','failed'].includes(episode.status)){state.activeId=null;renderProgress(null);$('formMessage').textContent=episode.status==='cancelled'?'Épisode annulé et retiré de l’historique. Vous pouvez le recréer à partir du document.':`Épisode en échec retiré de l’historique : ${episode.message||'erreur inconnue'}`;}await loadEpisodes();}}catch(error){stopPolling();state.activeId=null;renderProgress(null);await loadEpisodes();}}
  function stopPolling(){if(state.pollTimer){clearInterval(state.pollTimer);state.pollTimer=null;}}
  function startPolling(){stopPolling();refreshActive();state.pollTimer=setInterval(refreshActive,2000);}
  async function resumeEpisode(id){try{await request(apiPath('/podcasts/resume'),{method:'POST',body:JSON.stringify({id})});state.activeId=id;startPolling();$('formMessage').textContent='Reprise lancée au dernier segment conservé.';}catch(error){$('formMessage').textContent=error.message;}}
  async function retryScript(id){if(!confirm('Réécrire les chapitres avec le nouveau contrôle anti-répétition ? La version actuelle sera sauvegardée.'))return;try{await request(apiPath('/podcasts/retry-script'),{method:'POST',body:JSON.stringify({id})});state.activeId=id;startPolling();$('formMessage').textContent='Réécriture approfondie lancée. Les sources et le plan sont conservés.';}catch(error){$('formMessage').textContent=error.message;}}
  async function regenerateEpisodeAudio(id,speakSourceIds=false){
    if(!confirm(speakSourceIds?'Recréer uniquement l’audio en prononçant les repères RAG ?':'Recréer uniquement l’audio sans prononcer les repères RAG ? L’ancien MP3 sera conservé dans l’historique de l’épisode.'))return;
    try{await request(apiPath('/podcasts/regenerate-audio'),{method:'POST',body:JSON.stringify({id,human_confirmation:true,speak_source_ids:speakSourceIds})});state.activeId=id;$('formMessage').textContent='Nouvelle synthèse lancée. Le transcript, les sources et l’audit sont conservés.';startPolling();}catch(error){$('formMessage').textContent=error.message;}
  }
  async function retryAudit(id){try{await request(apiPath('/podcasts/retry-audit'),{method:'POST',body:JSON.stringify({id})});state.activeId=id;startPolling();$('formMessage').textContent='Nouvel audit lancé segment par segment. Le script et les passages RAG sont conservés.';}catch(error){$('formMessage').textContent=error.message;}}
  async function approveEpisode(episode){
    const amount=episode.estimate?.tts?.amount;const paid=episode.estimate?.tts?.paid;const cost=paid?(amount===null?'coût fournisseur non chiffré':`coût estimé ≈ ${Number(amount).toLocaleString('fr-FR')} €`):'moteur local sans coût API';
    if(!confirm(`Le plan, les passages et l’audit ont été préparés. Confirmer la synthèse audio (${cost}) ?`))return;
    try{await request(apiPath('/podcasts/approve-audio'),{method:'POST',body:JSON.stringify({id:episode.id,human_confirmation:true,confirm_cost:true})});state.activeId=episode.id;startPolling();$('formMessage').textContent='Validation enregistrée. La synthèse audio démarre.';}catch(error){$('formMessage').textContent=error.message;}
  }
  async function cancelEpisodeAudio(id,button,discard=false){
    const question=discard?'Annuler cette synthèse et supprimer tous ses segments audio incomplets ? Le transcript et les sources seront conservés.':'Mettre la synthèse en pause ? Les segments terminés seront conservés pour une reprise.';
    if(!confirm(question))return;
    button.disabled=true;button.textContent='Annulation en cours…';
    try{const data=await request(apiPath('/podcasts/cancel-audio'),{method:'POST',body:JSON.stringify({id,human_confirmation:true,discard_partial_audio:discard})});if(discard&&data.episode.status==='cancelled'){state.activeId=null;stopPolling();renderProgress(null);$('formMessage').textContent='Épisode annulé et retiré de l’historique. Vous pouvez maintenant le recréer.';await loadEpisodes();}else{state.activeId=id;renderProgress(data.episode);$('formMessage').textContent=discard?'Arrêt demandé. L’épisode disparaîtra de l’historique dès l’arrêt effectif.':'Mise en pause demandée. Les segments terminés restent disponibles.';startPolling();}}
    catch(error){button.disabled=false;button.textContent=discard?'Annuler et repartir à zéro':'Mettre en pause';$('formMessage').textContent=error.message;}
  }
  async function approveWithReservations(episode,reason,confirmation,button){
    const value=reason.value.trim();if(!confirmation.checked){$('formMessage').textContent='Confirmez que l’autorisation de mise en voix ne vaut pas validation scientifique.';return;}if(value.length<20){$('formMessage').textContent='Indiquez un motif clair d’au moins 20 caractères.';return;}
    const amount=episode.estimate?.tts?.amount,paid=episode.estimate?.tts?.paid,cost=paid?(amount===null?'coût fournisseur non chiffré':'coût estimé ≈ '+Number(amount).toLocaleString('fr-FR')+' €'):'moteur local sans coût API';
    if(!confirm('Autoriser ce podcast pédagogique malgré les réserves non factuelles ('+cost+') ?'))return;
    button.disabled=true;
    try{await request(apiPath('/podcasts/approve-audio'),{method:'POST',body:JSON.stringify({id:episode.id,human_confirmation:true,confirm_cost:true,authorization_mode:'pedagogical_with_reservations',authorization_reason:value})});state.activeId=episode.id;startPolling();$('formMessage').textContent='Autorisation tracée. L’audio démarre sans modifier le statut scientifique des sources.';}catch(error){$('formMessage').textContent=error.message;button.disabled=false;}
  }
  async function removeEpisode(id){if(!confirm('Supprimer cet épisode, son transcript et ses fichiers audio ?'))return;try{await request(apiPath(`/podcasts?id=${encodeURIComponent(id)}`),{method:'DELETE'});if(state.activeId===id){state.activeId=null;renderProgress(null);}await loadEpisodes();}catch(error){$('formMessage').textContent=error.message;}}
  async function loadConfig(){
    const data=await request(apiPath('/podcasts/config'));state.config=data;
    Object.entries(data.formats||{}).forEach(([value,item])=>option($('format'),value,typeof item==='string'?item:item.label));
    (data.durations||[]).forEach(value=>option($('duration'),String(value),value==='AUTO'?'AUTO · durée pertinente':`${value} minutes`));
    (data.levels||[]).forEach(value=>option($('level'),value,value.charAt(0).toUpperCase()+value.slice(1)));
    option($('generationProfile'),'auto','AUTO · recommandé');
    Object.entries(data.generation_profiles||{}).forEach(([value,item])=>option($('generationProfile'),value,`${item.label} · ${item.generation_model}`));
    (data.providers||[]).forEach(item=>option($('provider'),item.id,`${item.label}${item.configured?'':' · non configuré'}`,!item.configured));
    $('level').value='doctoral';$('duration').value='AUTO';$('generationProfile').value=data.defaults?.generation_profile||'auto';if(data.formats?.comprendre)$('format').value='comprendre';
    const local=data.providers?.find(item=>item.id==='local'&&item.configured);if(local)$('provider').value='local';populateVoices();
    $('engineStatus').textContent=`${data.llm_model||'LLM local'} · ${data.providers?.filter(item=>item.configured).length||0} moteur(s) vocal(aux)`;
  }
  async function loadLibrary(){const data=await request(location.hostname.endsWith('.ts.net')?'/voice-api/library':'/voice-api/library');state.library=data.files||[];renderSources();}
  function applyMissionHandoff(){try{const raw=localStorage.getItem('aios-doctoral-mission-handoff');if(!raw)return;const mission=JSON.parse(raw);if(mission.mode!=='podcast')return;$('topic').value=mission.objective+(mission.notes?'\n\nContraintes : '+mission.notes:'');state.selected=new Set(mission.document_ids||[]);$('sourceMode').value=state.selected.size?'selected':'library';renderSources();localStorage.removeItem('aios-doctoral-mission-handoff');$('formMessage').textContent='Mission chargée. Vérifiez le format, la durée et les voix avant génération.'}catch{}}
  async function createEpisode(event){
    event.preventDefault();$('formMessage').textContent='';const payload=formPayload();
    if(!payload.topic){$('formMessage').textContent='Indiquez le sujet du podcast.';return;}
    if(payload.source_mode==='selected'&&!payload.selected_source_ids.length){$('formMessage').textContent='Sélectionnez au moins un document.';return;}
    if(payload.format==='lecture_integrale'&&payload.selected_source_ids.length!==1){$('formMessage').textContent='Le Pack voiture exige exactement un article sélectionné.';return;}
    if(payload.voices.length<payload.speakers){$('formMessage').textContent=`Choisissez ${payload.speakers} voix.`;return;}
    if(state.estimate?.requires_confirmation&&!payload.confirm_cost){$('formMessage').textContent='Confirmez le coût estimé avant de lancer ce moteur payant.';return;}
    $('generateButton').disabled=true;$('formMessage').textContent='Création de l’épisode…';
    try{const data=await request(apiPath('/podcasts'),{method:'POST',body:JSON.stringify(payload)});state.activeId=data.episode.id;renderProgress(data.episode);startPolling();await loadEpisodes();$('formMessage').textContent='Préparation lancée. L’audio attendra votre validation après l’audit scientifique.';}
    catch(error){$('formMessage').textContent=error.message;}
    finally{$('generateButton').disabled=false;}
  }
  async function loadRagStatus(){try{const status=await request(apiPath('/library/rag-status'));const skipped=status.skipped?` · ${status.skipped} format(s) non indexable(s)`:'';$('ragStatus').textContent=`RAG local · ${status.complete||0} document(s) · ${status.pending||0} en attente${skipped}`;}catch{$('ragStatus').textContent='RAG local · état indisponible';}}
  async function refreshLibraryAndLearning(){await loadEpisodes();await loadLearningDashboard();}
  async function init(){
    const requestedTopic=new URLSearchParams(location.search).get('topic');if(requestedTopic)$('topic').value=requestedTopic.slice(0,5000);try{await loadConfig();await loadLibrary();applyMissionHandoff();await loadRagStatus();await loadEpisodes();await loadLearningDashboard();updateSourceMode();await updateEstimate();}catch(error){$('engineStatus').textContent='Indisponible';$('formMessage').textContent=error.message;}}
  $('podcastForm').addEventListener('submit',createEpisode);
  $('topic').addEventListener('input',scheduleEstimate);$('sourceMode').addEventListener('change',updateSourceMode);$('sourceSearch').addEventListener('input',renderSources);$('sourceScope').addEventListener('change',renderSources);$('sourceSort').addEventListener('change',renderSources);
  $('format').addEventListener('change',configureCarPack);['duration','level','generationProfile'].forEach(id=>$(id).addEventListener('change',scheduleEstimate));
  $('speakers').addEventListener('change',()=>{populateVoices();scheduleEstimate();});$('provider').addEventListener('change',()=>{populateVoices();scheduleEstimate();});$('refreshButton').addEventListener('click',refreshLibraryAndLearning);
  $('buildRoadPlaylist').addEventListener('click',selectRoadEpisodes);$('downloadRoadPlaylist').addEventListener('click',downloadRoadEpisodes);$('roadPrevious').addEventListener('click',()=>playRoadEpisode(state.road.index-1));$('roadNext').addEventListener('click',()=>playRoadEpisode(state.road.index+1));$('roadAudio').addEventListener('ended',finishRoadEpisode);
  document.querySelectorAll('[data-analytics-mode]').forEach(button=>button.addEventListener('click',()=>{state.analyticsMode=button.dataset.analyticsMode;document.querySelectorAll('[data-analytics-mode]').forEach(item=>{const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-selected',String(active));});if(state.learningDashboard)renderLearningAnalytics(state.learningDashboard);}));
  window.addEventListener('beforeunload',()=>{stopPolling();if(state.learningRecording?.recorder?.state==='recording')state.learningRecording.recorder.stop();});init();
})();
