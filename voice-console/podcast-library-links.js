(()=>{
  'use strict';
  const API='/voice-api';
  const genericTitle=/^Podcast doctoral(?:\s*·\s*analyse guidée)?$/i;
  const $=(selector,root=document)=>root.querySelector(selector);
  const $$=(selector,root=document)=>[...root.querySelectorAll(selector)];
  const fetchJson=async url=>{const response=await fetch(url,{cache:'no-store'});const body=await response.json();if(!response.ok)throw new Error(body.error||`HTTP ${response.status}`);return body};
  const cleanTitle=value=>String(value||'Document').replace(/\.(pdf|docx?|epub|md|txt)$/i,'').replace(/-[a-f0-9]{10}$/i,'').replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim();
  const identityKey=value=>cleanTitle(value).toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').replace(/\b[a-f0-9]{10}\b$/,'').trim();
  const normalizedUrl=value=>{try{const url=new URL(String(value||''),location.origin);url.hash='';return url.href.replace(/\/$/,'').toLowerCase()}catch{return ''}};
  const short=(value,limit=76)=>{const text=String(value||'Podcast');return text.length>limit?text.slice(0,limit-1).trim()+'…':text};
  const sourceIds=episode=>[...new Set(episode?.input?.selected_source_ids||[])];
  const episodeLabel=(episode,files)=>{
    if(episode?.title&&!genericTitle.test(episode.title))return episode.title;
    const source=files.get(sourceIds(episode)[0]);
    return source?`Podcast · ${cleanTitle(source.name)}`:(episode?.input?.topic||'Podcast doctoral');
  };
  async function enhancePodcastPage(){
    const [library,podcasts]=await Promise.all([fetchJson(`${API}/library`),fetchJson(`${API}/podcasts`)]);
    const files=new Map((library.files||[]).map(file=>[file.id,file]));
    const episodes=new Map((podcasts.episodes||[]).map(episode=>[episode.id,episode]));
    const render=()=>{
      $$('.episode-card').forEach(card=>{
        const episode=episodes.get(card.dataset.episodeId);if(!episode)return;
        const heading=$('h3',card);if(heading&&genericTitle.test(heading.textContent||''))heading.textContent=episodeLabel(episode,files);
        let line=$('.podcast-source-line',card);if(line)return;
        const linked=sourceIds(episode).map(id=>files.get(id)).filter(Boolean);if(!linked.length)return;
        line=document.createElement('p');line.className='podcast-source-line';line.append(document.createTextNode(linked.length>1?'Articles sources : ':'Article source : '));
        linked.forEach((file,index)=>{if(index)line.append(document.createTextNode(' · '));const link=document.createElement('a');link.href=`/bibliotheque?view=sources&source=${encodeURIComponent(file.id)}`;link.textContent=cleanTitle(file.name);line.append(link)});
        const meta=$('.episode-meta',card);(meta||heading)?.insertAdjacentElement('afterend',line);
      });
    };
    render();new MutationObserver(render).observe($('#episodeList')||document.body,{childList:true,subtree:true});
    const requested=new URLSearchParams(location.search).get('source');if(!requested)return;
    const file=files.get(requested);if(!file)return;
    const selectSource=()=>{
      const search=$('#sourceSearch'),mode=$('#sourceMode'),topic=$('#topic');if(!search||!mode)return false;
      search.value=file.name;search.dispatchEvent(new Event('input',{bubbles:true}));
      const label=$$('.source-item').find(item=>$('strong',item)?.textContent===file.name);const checkbox=label&&$('input[type="checkbox"]',label);if(!checkbox)return false;
      mode.value='selected';mode.dispatchEvent(new Event('change',{bubbles:true}));if(!checkbox.checked)checkbox.click();
      if(topic&&!topic.value.trim())topic.value=`Explique intégralement « ${cleanTitle(file.name)} » comme si je ne l’avais pas encore lu. Première partie : comprendre le document, ses concepts, sa méthode, ses résultats, ses exemples et ses limites. Deuxième partie : montrer précisément comment le mobiliser dans ma thèse, avec les hypothèses, les concepts, la méthodologie, les contradictions et les passages à relire.`;
      topic?.dispatchEvent(new Event('input',{bubbles:true}));$('.composer')?.scrollIntoView({behavior:'smooth',block:'start'});return true;
    };
    let attempts=0;const timer=setInterval(()=>{if(selectSource()||++attempts>20)clearInterval(timer)},250);
  }
  async function enhanceLibraryPage(){
    const [library,podcasts,readingNotes,pilotage,capsules,diaporamas,printWorkshop]=await Promise.all([
      fetchJson(`${API}/library`),
      fetchJson(`${API}/podcasts`),
      fetchJson(`${API}/zotero/reading-notes`).catch(()=>({notes:[]})),
      fetchJson(`${API}/pilotage`).catch(()=>({articles:[]})),
      fetchJson(`${API}/capsules-pixel`).catch(()=>({items:[]})),
      fetchJson(`${API}/diaporama`).catch(()=>({items:[]})),
      fetchJson(`${API}/print-workshop`).catch(()=>({sources:[],items:[]}))
    ]);
    const files=library.files||[],byName=new Map(files.map(file=>[file.name,file])),byId=new Map(files.map(file=>[file.id,file]));
    const byIdentity=new Map(files.map(file=>[identityKey(file.name),file]).filter(([key])=>key));
    const linked=new Map();for(const episode of podcasts.episodes||[])for(const id of sourceIds(episode)){if(!linked.has(id))linked.set(id,[]);linked.get(id).push(episode)}
    const capsulesByDocument=new Map();for(const capsule of capsules.items||[]){if(capsule.status!=='READY')continue;for(const id of capsule.selected_document_ids||[]){if(!capsulesByDocument.has(id))capsulesByDocument.set(id,[]);capsulesByDocument.get(id).push(capsule)}}
    const slidesByDocument=new Map();for(const slide of diaporamas.items||[]){if(!['READY','COMPLETE'].includes(slide.status))continue;for(const id of slide.selected_document_ids||[]){if(!slidesByDocument.has(id))slidesByDocument.set(id,[]);slidesByDocument.get(id).push(slide)}}
    const courseSources=new Map((printWorkshop.sources||[]).filter(item=>item.library_id).map(item=>[item.id,item.library_id]));
    const sheetsByDocument=new Map();for(const sheet of printWorkshop.items||[]){const id=courseSources.get(sheet.source_id);if(!id)continue;if(!sheetsByDocument.has(id))sheetsByDocument.set(id,[]);sheetsByDocument.get(id).push(sheet)}
    const readings=pilotage.articles||[];
    const readingFor=file=>readings.find(article=>
      (file.reference_id&&article.id&&String(file.reference_id).replace(/^reference-/,'').startsWith(String(article.id).replace(/^article-/,'').slice(0,12)))||
      (file.doi&&article.doi&&String(file.doi).toLowerCase()===String(article.doi).toLowerCase())||
      (file.external_url&&article.url&&normalizedUrl(file.external_url)===normalizedUrl(article.url))||
      identityKey(file.name)===identityKey(article.title)
    )||null;
    const notesByTitle=new Map();for(const note of readingNotes.notes||[]){const key=cleanTitle(note.source?.parent_title||'').toLocaleLowerCase('fr');if(!key)continue;if(!notesByTitle.has(key))notesByTitle.set(key,[]);notesByTitle.get(key).push(note)}
    const addBadge=(root,label,kind,title='')=>{if(!root)return;const item=document.createElement('span');item.className=`badge ${kind||''}`;item.textContent=label;if(title)item.title=title;root.append(item)};
    const addLink=(root,label,href,kind='podcast-link')=>{const link=document.createElement('a');link.className=kind;link.href=href;link.textContent=label;root.append(link)};
    const render=()=>{
      $$('.doc').forEach(card=>{
        const heading=$('h2',card)?.textContent||'',file=byName.get(heading)||byIdentity.get(identityKey(heading));if(!file)return;card.dataset.libraryId=file.id;
        const episodes=linked.get(file.id)||[],listened=episodes.filter(episode=>episode.listened),reading=readingFor(file),notes=notesByTitle.get(cleanTitle(file.name).toLocaleLowerCase('fr'))||[];
        const linkedCapsules=capsulesByDocument.get(file.id)||[],linkedSlides=slidesByDocument.get(file.id)||[],linkedSheets=sheetsByDocument.get(file.id)||[];
        const badges=$('.badges',card),actions=$('.actions',card);if(!actions||actions.dataset.podcastLinks==='ready')return;
        actions.dataset.podcastLinks='ready';
        if(episodes.length){
          addBadge(badges,`🎧 Podcast disponible${episodes.length>1?` · ${episodes.length}`:''}`,'podcast-linked');
          if(listened.length===episodes.length)addBadge(badges,'✓ Podcast écouté','human');
          else if(listened.length)addBadge(badges,`◐ Podcasts écoutés · ${listened.length}/${episodes.length}`,'partial');
          else addBadge(badges,'○ Podcast non écouté','unverified');
        }
        if(linkedCapsules.length)addBadge(badges,`🎬 Capsule disponible${linkedCapsules.length>1?` · ${linkedCapsules.length}`:''}`,'capsule-linked');
        const capsuleSheets=linkedCapsules.filter(item=>item.td_sheet);
        if(capsuleSheets.length||linkedSheets.length)addBadge(badges,'📝 Fiche exercices','sheet-linked');
        if(linkedSlides.length)addBadge(badges,`▣ Diaporama disponible${linkedSlides.length>1?` · ${linkedSlides.length}`:''}`,'slide-linked');
        if(reading?.reading_status==='lu'||reading?.reading_status==='retenu')addBadge(badges,'✓ Article lu','human');
        else if(reading?.reading_status==='en_cours')addBadge(badges,'◐ Lecture en cours','partial');
        else if(reading?.reading_status==='a_lire')addBadge(badges,'○ Article non lu','inference');
        if((file.linked_reports||[]).length)addBadge(badges,`▤ Rapport disponible${file.linked_reports.length>1?` · ${file.linked_reports.length}`:''}`,'robot');
        if((file.linked_translations||[]).length)addBadge(badges,`文 Traduction disponible${file.linked_translations.length>1?` · ${file.linked_translations.length}`:''}`,'partial');
        if(notes.length)addBadge(badges,`🗒 Fiche de lecture${notes.length>1?` · ${notes.length}`:''}`,'note-linked');
        episodes.slice(0,4).forEach((episode,index)=>addLink(actions,`${episode.listened?'✓':'🎧'} ${index+1}. ${short(episodeLabel(episode,byId),62)}`,`/podcasts?episode=${encodeURIComponent(episode.id)}`));
        linkedCapsules.slice(0,2).forEach(capsule=>{addLink(actions,'🎬 Ouvrir la capsule',`${API}/capsules-pixel/file?id=${encodeURIComponent(capsule.id)}&kind=video`,'capsule-link');if(capsule.td_sheet)addLink(actions,'📝 Télécharger la fiche exercices',`${API}/capsules-pixel/file?id=${encodeURIComponent(capsule.id)}&kind=fiche`,'sheet-link')});
        linkedSlides.slice(0,2).forEach(slide=>addLink(actions,'▣ Ouvrir le diaporama',`${API}/diaporama/file?id=${encodeURIComponent(slide.id)}`,'slide-link'));
        linkedSheets.slice(0,2).forEach(sheet=>addLink(actions,'📝 Ouvrir la fiche imprimable',sheet.print_url,'sheet-link'));
        if(episodes.length&&!listened.length){const markListened=document.createElement('button');markListened.type='button';markListened.className='podcast-create';markListened.textContent='✓ Marquer le podcast écouté';markListened.onclick=async()=>{if(!confirm('Confirmer que vous avez écouté ce podcast ?'))return;markListened.disabled=true;try{const response=await fetch(`${API}/podcasts/engagement`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:episodes[0].id,listened:true,human_confirmation:true})}),body=await response.json();if(!response.ok)throw new Error(body.error||`HTTP ${response.status}`);location.reload()}catch(error){markListened.disabled=false;alert(error.message)}};actions.append(markListened)}
        if(reading&&!['lu','retenu'].includes(reading.reading_status)){const markRead=document.createElement('button');markRead.type='button';markRead.className='podcast-create';markRead.textContent='✓ Marquer l’article comme lu';markRead.onclick=async()=>{if(!confirm('Confirmer que vous avez lu ce document ?'))return;markRead.disabled=true;try{const response=await fetch(`${API}/pilotage/article`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({id:reading.id,reading_status:'lu',personal_notes:reading.personal_notes||''})}),body=await response.json();if(!response.ok)throw new Error(body.error||`HTTP ${response.status}`);location.reload()}catch(error){markRead.disabled=false;alert(error.message)}};actions.append(markRead)}
        if(notes.length)addLink(actions,`🗒 Ouvrir ${notes.length} fiche${notes.length>1?'s':''} de lecture`,'/zotero');
        const create=document.createElement('a');create.className='podcast-create';create.href=`/podcasts?source=${encodeURIComponent(file.id)}`;create.textContent=episodes.length?'＋ Autre podcast':'＋ Créer un podcast';actions.append(create);
      });
    };
    render();new MutationObserver(render).observe($('#libraryGrid')||$('.grid')||document.body,{childList:true,subtree:true});
    const requested=new URLSearchParams(location.search).get('source');if(!requested)return;const file=byId.get(requested);if(!file)return;
    const search=$('#search');if(search){search.value=file.name;search.dispatchEvent(new Event('input',{bubbles:true}));setTimeout(()=>document.querySelector(`[data-library-id="${CSS.escape(file.id)}"]`)?.scrollIntoView({behavior:'smooth',block:'center'}),300)}
  }  if(location.pathname.startsWith('/podcasts'))enhancePodcastPage().catch(console.error);
  if(location.pathname.startsWith('/bibliotheque'))enhanceLibraryPage().catch(console.error);
})();
