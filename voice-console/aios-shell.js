(() => {
  'use strict';

  const brainDefinitions = [
    {id:'these', label:'Doctorat', shape:'diamond', href:'/aios-live?project=these'},
    {id:'enseignement', label:'École', shape:'hexagon', href:'/aios-live?project=enseignement'},
    {id:'personnel', label:'Personnel', shape:'circle', href:'/aios-live?project=personnel'},
    {id:'anglais', label:'Anglais', shape:'ring', href:'/aios-live?project=anglais'}
  ];
  const workspaceGroups = [
    {id:'start', label:'Commencer maintenant', symbol:'⚡'},
    {id:'sources', label:'Lire et comprendre', symbol:'▥'},
    {id:'analyse', label:'Analyser et relier', symbol:'◆'},
    {id:'write', label:'Écrire la thèse', symbol:'✎'},
    {id:'organise', label:'Suivre et organiser', symbol:'✓'},
    {id:'system', label:'Système et stockage', symbol:'◫'}
  ];
  const workspaces = [
    {group:'start',label:'Bureau doctoral',description:'Priorités, séance et temps de travail',href:'/bureau-doctoral',symbol:'☀',tone:'orange'},
    {group:'start',label:'Travail doctoral guidé',description:'Objectif, sources et étapes',href:'/travail-doctoral',symbol:'▶',tone:'violet'},
    {group:'start',label:'Nouvelle mission',description:'Choisir une tâche doctorale',href:'/mission-doctorale',symbol:'✦',tone:'rose'},
    {group:'start',label:'AIOS Agora',description:'Discussion vocale par cerveau',href:'/aios-live?project=these',symbol:'◈',tone:'blue'},
    {group:'sources',label:'Bibliothèque scientifique',description:'Documents, rapports et traductions',href:'/bibliotheque',symbol:'▥',tone:'blue'},
    {group:'sources',label:'Centre de lecture',description:'Lire, annoter et écouter',href:'/centre-lecture',symbol:'◉',tone:'green'},
    {group:'sources',label:'Réception scientifique',description:'Trier les nouvelles entrées',href:'/reception-scientifique',symbol:'⌑',tone:'cyan'},
    {group:'sources',label:'Thesis Podcast',description:'Comprendre les sources à l’oral',href:'/podcasts',symbol:'◖',tone:'orange'},
    {group:'sources',label:'Apprentissage doctoral',description:'Notions, mémorisation et révision',href:'/apprentissage',symbol:'◎',tone:'yellow'},
    {group:'sources',label:'Carte de maîtrise',description:'Glossaire, hypothèses et connexions expliquées',href:'/maitrise-doctorale',symbol:'⌘',tone:'cyan'},
    {group:'sources',label:'Studio doctoral',description:'Vidéos capsules et diaporamas HTML, pour réviser ou projeter',href:'/studio',symbol:'▮',tone:'pink'},
    {group:'analyse',label:'Atelier de preuves',description:'Vérifier et classer les passages',href:'/atelier-preuves',symbol:'◆',tone:'orange'},
    {group:'analyse',label:'Matrice argumentative',description:'Arguments, objections et hypothèses',href:'/matrice-argumentative',symbol:'⌘',tone:'violet'},
    {group:'analyse',label:'Réseau cognitif vivant',description:'Voir les relations du corpus',href:'/aios-3d',symbol:'⌁',tone:'cyan'},
    {group:'write',label:'Manuscrit de thèse',description:'Construire le document final',href:'/manuscrit',symbol:'✎',tone:'violet'},
    {group:'write',label:'Plan de thèse',description:'Structure interactive du manuscrit',href:'/plan-these',symbol:'≡',tone:'blue'},
    {group:'organise',label:'Aujourd’hui et semaine',description:'Agenda et séances prévues',href:'/planning-hebdomadaire',symbol:'▦',tone:'yellow'},
    {group:'organise',label:'Campagne doctorale',description:'Objectifs et rythme de travail',href:'/campagne-doctorale',symbol:'◴',tone:'rose'},
    {group:'organise',label:'Pilotage doctoral',description:'Tâches, échéances et décisions',href:'/pilotage',symbol:'✓',tone:'green'},
    {group:'organise',label:'Progression doctorale',description:'Historique et avancement',href:'/progression-doctorale',symbol:'↗',tone:'cyan'},
    {group:'system',label:'Centre de contrôle',description:'État des services et ressources',href:'/controle',symbol:'◫',tone:'green'},
    {group:'system',label:'AIOS Drive',description:'Récupérer et synchroniser les fichiers',href:'https://rebeucop-pc.taila12652.ts.net:8443/',symbol:'☁',tone:'cyan'},
    {group:'system',label:'Mémoire et archives',description:'Conversations et productions',href:'/archives',symbol:'▣',tone:'green'}
  ];

  function node(tag, options = {}) {
    const element = document.createElement(tag);
    if (options.className) element.className = options.className;
    if (options.text) element.textContent = options.text;
    if (options.attrs) Object.entries(options.attrs).forEach(([key, value]) => element.setAttribute(key, value));
    return element;
  }

  function detectContext() {
    const params = new URLSearchParams(location.search);
    const requested = params.get('project');
    if (brainDefinitions.some(item => item.id === requested)) return requested;
    const path = location.pathname.toLowerCase();
    if (['/univers', '/aios-3d', '/acces'].includes(path.replace(/\/$/, ''))) return 'global';
    if (path.includes('enseignement')) return 'enseignement';
    if (path.includes('personnel')) return 'personnel';
    if (path.includes('anglais') || path.includes('english')) return 'anglais';
    return 'these';
  }

  function viewMode() {
    try { return localStorage.getItem('aios-view-mode') === 'focus' ? 'focus' : 'immersive'; }
    catch { return 'immersive'; }
  }

  function saveViewMode(value) {
    try { localStorage.setItem('aios-view-mode', value); } catch {}
  }

  function shape(kind) {
    return node('span', {className:`aios-shape aios-shape--${kind}`, attrs:{'aria-hidden':'true'}});
  }

  function createLink(definition, className) {
    const link = node('a', {className, attrs:{href:definition.href, title:definition.label, 'aria-label':definition.label}});
    if (definition.tone) link.dataset.tone=definition.tone;
    if (definition.symbol) link.append(node('span', {className:'aios-dock-symbol', text:definition.symbol, attrs:{'aria-hidden':'true'}}));
    link.append(node('span', {text:definition.label}));
    return link;
  }

  function markActiveLinks(root) {
    const current = location.pathname.replace(/\/$/, '') || '/';
    root.querySelectorAll('a[href]').forEach(link => {
      const target = new URL(link.href, location.origin).pathname.replace(/\/$/, '') || '/';
      if (target === current) link.setAttribute('aria-current', 'page');
    });
  }

  function install() {
    if (!document.body || document.querySelector('.aios-system-dock')) return;
    const context = detectContext();
    const brain = brainDefinitions.find(item => item.id === context) || {id:'global', label:'globale'};
    const conversationContext = context === 'global' ? 'these' : context;
    document.documentElement.dataset.aiosContext = context;
    document.documentElement.dataset.aiosView = viewMode();
    document.body.classList.add('aios-shell-ready');
    if (!document.querySelector('main')?.id) {
      const main = document.querySelector('main');
      if (main) main.id = 'aios-main-content';
    }

    const quickGrid = document.querySelector('.quick-grid');
    if (quickGrid) {const tones=['violet','orange','cyan','green','blue','rose','yellow'];quickGrid.querySelectorAll('.quick-link').forEach((link,index)=>{if(!link.dataset.tone)link.dataset.tone=tones[index%tones.length]})}
    if (quickGrid && !quickGrid.querySelector('a[href="/travail-doctoral"]')) {
      const workLink = node('a', {className:'quick-link', attrs:{href:'/travail-doctoral','data-tone':'violet'}});
      workLink.append(
        node('b', {text:'▶', attrs:{'aria-hidden':'true'}}),
        node('strong', {text:'Mode Travail doctoral'}),
        node('span', {text:'Objectif, sources et séance guidée'})
      );
      quickGrid.prepend(workLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/campagne-doctorale"]')) {
      const campaignLink = node('a', {className:'quick-link', attrs:{href:'/campagne-doctorale','data-tone':'rose'}});
      campaignLink.append(node('b', {text:'◴', attrs:{'aria-hidden':'true'}}),node('strong', {text:'Campagne doctorale'}),node('span', {text:'Objectifs, rythme et progression'}));
      const workLink = quickGrid.querySelector('a[href="/travail-doctoral"]');
      if (workLink) workLink.after(campaignLink); else quickGrid.prepend(campaignLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/mission-doctorale"]')) {
      const missionLink = node('a', {className:'quick-link', attrs:{href:'/mission-doctorale','data-tone':'rose'}});
      missionLink.append(
        node('b', {text:'✦', attrs:{'aria-hidden':'true'}}),
        node('strong', {text:'Nouvelle mission'}),
        node('span', {text:'Choisir un travail doctoral'})
      );
      const directorLink = quickGrid.querySelector('a[href^="/aios-live"]');
      if (directorLink) directorLink.after(missionLink);
      else quickGrid.prepend(missionLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/bureau-doctoral"]')) {
      const deskLink = node('a', {className:'quick-link', attrs:{href:'/bureau-doctoral','data-tone':'orange'}});
      deskLink.append(node('b', {text:'☀', attrs:{'aria-hidden':'true'}}),node('strong', {text:'Bureau du jour'}),node('span', {text:'Mes 3 priorités doctorales'}));
      quickGrid.prepend(deskLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/reception-scientifique"]')) {
      const inboxLink = node('a', {className:'quick-link', attrs:{href:'/reception-scientifique','data-tone':'cyan'}});
      inboxLink.append(node('b', {text:'⌑', attrs:{'aria-hidden':'true'}}),node('strong', {text:'Réception scientifique'}),node('span', {text:'Trier les nouvelles entrées'}));
      const deskLink = quickGrid.querySelector('a[href="/bureau-doctoral"]');
      if (deskLink) deskLink.after(inboxLink); else quickGrid.prepend(inboxLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/podcasts"]')) {
      const podcastLink = node('a', {className:'quick-link', attrs:{href:'/podcasts','data-tone':'orange'}});
      podcastLink.append(
        node('b', {text:'◖', attrs:{'aria-hidden':'true'}}),
        node('strong', {text:'Thesis Podcast'}),
        node('span', {text:'Créer et écouter'})
      );
      const directorLink = quickGrid.querySelector('a[href^="/aios-live"]');
      if (directorLink) directorLink.after(podcastLink);
      else quickGrid.prepend(podcastLink);
    }
    if (quickGrid && !quickGrid.querySelector('a[href="/centre-lecture"]')) {
      const readingLink = node('a', {className:'quick-link', attrs:{href:'/centre-lecture','data-tone':'green'}});
      readingLink.append(
        node('b', {text:'▶', attrs:{'aria-hidden':'true'}}),
        node('strong', {text:'Centre de lecture'}),
        node('span', {text:'Lire, écouter, annoter'})
      );
      const podcastLink = quickGrid.querySelector('a[href="/podcasts"]');
      if (podcastLink) podcastLink.after(readingLink);
      else quickGrid.prepend(readingLink);
    }

    const skip = node('a', {className:'aios-skip-link', text:'Aller au contenu', attrs:{href:'#aios-main-content'}});
    document.body.prepend(skip);

    const dock = node('nav', {className:'aios-system-dock', attrs:{'aria-label':'Navigation principale AIOS'}});
    const home = createLink({label:'AIOS', href:'/univers', symbol:'✦'}, 'aios-dock-home');
    dock.append(home);
    [
      {label:'Aujourd’hui', href:'/planning-hebdomadaire', symbol:'▦', tone:'yellow'},
      {label:'Bureau', href:'/bureau-doctoral', symbol:'☀', tone:'orange'},
      {label:'Travailler', href:'/travail-doctoral', symbol:'▶', tone:'violet'},
      {label:'Campagne', href:'/campagne-doctorale', symbol:'◴', tone:'rose'},
      {label:'Réception', href:'/reception-scientifique', symbol:'⌑', tone:'cyan'},
      {label:'Mission', href:'/mission-doctorale', symbol:'✦', tone:'rose'},
      {label:'Bibliothèque scientifique', href:'/bibliotheque', symbol:'📚', tone:'blue'},
      {label:'Lire', href:'/centre-lecture', symbol:'◉', tone:'green'},
      {label:'Podcast', href:'/podcasts', symbol:'◖', tone:'orange'},
      {label:'Relier', href:'/liaisons', symbol:'⌁', tone:'cyan'},
      {label:'Écrire', href:'/manuscrit', symbol:'✎', tone:'violet'},
      {label:'Parler', href:`/aios-live?project=${conversationContext}`, symbol:'◈', tone:'blue'}
    ].forEach(item => dock.append(createLink(item, 'aios-dock-link')));
    const menuButton = node('button', {className:'aios-dock-menu', attrs:{type:'button',title:'Tous les espaces','aria-expanded':'false','aria-controls':'aios-command-drawer','aria-label':'Ouvrir tous les espaces AIOS'}});
    menuButton.append(node('span', {className:'aios-dock-symbol', text:'☰', attrs:{'aria-hidden':'true'}}), node('span', {text:'Menu'}));
    dock.append(menuButton);

    const backdrop = node('div', {className:'aios-command-backdrop', attrs:{'aria-hidden':'true'}});
    const drawer = node('aside', {className:'aios-command-drawer', attrs:{id:'aios-command-drawer','aria-hidden':'true','aria-label':'Tous les espaces AIOS'}});
    const head = node('div', {className:'aios-drawer-head'});
    const heading = node('div');
    heading.append(node('div', {className:'aios-drawer-kicker', text:'Mon univers AIOS'}), node('h2', {text:context === 'global' ? 'Vue globale' : `Cerveau ${brain.label}`}));
    const close = node('button', {className:'aios-close', text:'×', attrs:{type:'button','aria-label':'Fermer le menu'}});
    head.append(heading, close);
    drawer.append(head);

    const brainsSection = node('section', {className:'aios-drawer-section'});
    brainsSection.append(node('strong', {text:'Changer de cerveau'}));
    const brainList = node('div', {className:'aios-brain-list'});
    brainDefinitions.forEach(item => {
      const link = node('a', {className:`aios-brain-link${item.id === context ? ' active' : ''}`, attrs:{href:item.href,'data-brain':item.id}});
      link.append(shape(item.shape), node('span', {text:item.label}));
      brainList.append(link);
    });
    brainsSection.append(brainList);
    drawer.append(brainsSection);

    const workSection = node('section', {className:'aios-drawer-section'});
    workSection.append(node('strong', {text:'Boîte à outils'}));
    const workspaceSearch=node('input',{className:'aios-workspace-search',attrs:{type:'search',placeholder:'Rechercher un outil…','aria-label':'Rechercher dans la boîte à outils'}});
    workSection.append(workspaceSearch);
    const workspaceList = node('div', {className:'aios-workspace-list'});
    workspaceGroups.forEach(group=>{const groupElement=node('div',{className:'aios-workspace-group',attrs:{'data-workspace-group':group.id}}),title=node('h3',{className:'aios-workspace-group-title',text:`${group.symbol} ${group.label}`}),grid=node('div',{className:'aios-workspace-group-grid'});workspaces.filter(item=>item.group===group.id).forEach(item=>{const link=node('a',{className:'aios-workspace-link',attrs:{href:item.href,'data-tone':item.tone,'data-search':`${item.label} ${item.description}`.toLowerCase()}}),text=node('span',{className:'aios-workspace-text'});text.append(node('b',{text:item.label}),node('small',{text:item.description}));link.append(node('span',{className:'aios-workspace-icon',text:item.symbol,attrs:{'aria-hidden':'true'}}),text);grid.append(link)});groupElement.append(title,grid);workspaceList.append(groupElement)});
    workspaceSearch.addEventListener('input',()=>{const query=workspaceSearch.value.trim().toLowerCase();workspaceList.querySelectorAll('.aios-workspace-link').forEach(link=>{link.hidden=Boolean(query)&&!link.dataset.search.includes(query)});workspaceList.querySelectorAll('.aios-workspace-group').forEach(group=>{group.hidden=!group.querySelector('.aios-workspace-link:not([hidden])')})});
    workSection.append(workspaceList);
    drawer.append(workSection);


    const utilitySection=node('section',{className:'aios-drawer-section aios-utility-section',attrs:{id:'aios-utility-section'}});
    utilitySection.append(node('strong',{text:'Rythme et ressources'}));
    const performance=node('div',{className:'aios-performance-card',attrs:{'aria-live':'polite'}});
    const performanceHead=node('div',{className:'aios-performance-head'});
    performanceHead.append(node('span',{text:'Moniteur du PC'}),node('small',{text:'actualisation 10 s'}));
    const performanceGrid=node('div',{className:'aios-performance-grid'});
    const performanceDefinitions=[['cpu','CPU','◫'],['ram','RAM','▤'],['gpu','GPU','◈'],['disk','Disque Z:','▥']];
    const performanceValues={};
    performanceDefinitions.forEach(([id,label,symbol])=>{const item=node('div',{className:'aios-performance-item',attrs:{'data-kind':id}}),top=node('div',{className:'aios-performance-label'}),value=node('b',{text:'—'}),track=node('div',{className:'aios-performance-track'}),fill=node('span');top.append(node('span',{text:`${symbol} ${label}`}),value);track.append(fill);item.append(top,track);performanceGrid.append(item);performanceValues[id]={value,fill,item}});
    performance.append(performanceHead,performanceGrid);
    utilitySection.append(performance);

    const resourceCard=node('div',{className:'aios-resource-profile-card',attrs:{'aria-live':'polite'}}),resourceHead=node('div',{className:'aios-resource-profile-head'}),resourceStatus=node('small',{text:'lecture du profil…'}),resourceGrid=node('div',{className:'aios-resource-profile-grid'});
    resourceHead.append(node('span',{text:'Puissance AIOS'}),resourceStatus);resourceCard.append(resourceHead,resourceGrid);
    const resourceProfiles=[['PERFORMANCE','⚡','Performance'],['HYBRID','◈','Hybride'],['ECO','🍃','Éco'],['GAME','🎮','Jeu']],resourceButtons={};
    resourceProfiles.forEach(([id,symbol,label])=>{const button=node('button',{className:'aios-resource-profile-button',text:`${symbol} ${label}`,attrs:{type:'button','data-profile':id,'aria-pressed':'false'}});button.onclick=()=>activateResourceProfile(id);resourceGrid.append(button);resourceButtons[id]=button});
    function renderResourceProfile(state){const active=String(state?.profile||(state?.gaming_enabled?'GAME':'HYBRID')).toUpperCase(),labels={PERFORMANCE:'Puissance maximale encadrée',HYBRID:'Équilibre quotidien',ECO:'Consommation réduite',GAME:'AIOS lourd suspendu'};Object.entries(resourceButtons).forEach(([id,button])=>{const selected=id===active;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',selected?'true':'false');button.disabled=false});resourceCard.dataset.profile=active;resourceStatus.textContent=labels[active]||active}
    async function loadResourceProfile(){try{const response=await fetch('/voice-api/resource-governor',{cache:'no-store'}),state=await response.json();if(response.ok)renderResourceProfile(state)}catch{resourceStatus.textContent='profil indisponible'}}
    async function activateResourceProfile(profile){Object.values(resourceButtons).forEach(button=>button.disabled=true);resourceStatus.textContent='changement en cours…';try{const response=await fetch('/voice-api/resource-governor/profile',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({profile,source:'menu_global'})}),body=await response.json();if(!response.ok)throw new Error(body.error||'commande refusée');renderResourceProfile(body.state);resourceStatus.textContent=body.summary||'Profil actualisé'}catch(error){resourceStatus.textContent=error.message;await loadResourceProfile()}}
    utilitySection.append(resourceCard);loadResourceProfile();

    const analysisCard=node('div',{className:'aios-analysis-activity',attrs:{'aria-live':'polite'}}),analysisHead=node('div',{className:'aios-analysis-activity-head'}),analysisTitle=node('span',{text:'Robot documentaire'}),analysisState=node('small',{text:'vérification…'}),analysisDocument=node('b',{text:'Lecture de la file…'}),analysisDetail=node('small',{text:''}),analysisTrack=node('div',{className:'aios-analysis-track'}),analysisFill=node('span'),analysisAction=node('button',{text:'▶ Lancer les analyses en attente',attrs:{type:'button'}});
    analysisHead.append(analysisTitle,analysisState);analysisTrack.append(analysisFill);analysisCard.append(analysisHead,analysisDocument,analysisDetail,analysisTrack,analysisAction);utilitySection.append(analysisCard);
    async function loadDocumentActivity(){try{const response=await fetch('/voice-api/document-analysis/status',{cache:'no-store'}),data=await response.json();if(!response.ok)throw new Error(data.error||'indisponible');const current=data.current,percent=current?Number(current.percent||0):Number(data.overall_percent||0);analysisCard.dataset.status=data.status;analysisState.textContent=data.status==='RUNNING'?`en cours · ${percent} %`:data.pending?`${data.pending} en attente`:'à jour';analysisDocument.textContent=current?current.document_name:(data.pending?'Aucun traitement actif':'Corpus analysé');analysisDetail.textContent=current?current.stage_label:`${data.complete} / ${data.total} rapports terminés${data.cooldown_seconds?` · reprise dans ${data.cooldown_seconds} s`:''}`;analysisFill.style.width=`${Math.max(0,Math.min(100,percent))}%`;analysisCard.dataset.progressStage=percent>=100?'complete':percent>=90?'stellar':percent>=70?'gold':'normal';analysisCard.style.setProperty('--analysis-progress',String(Math.max(0,Math.min(100,percent))));analysisAction.hidden=data.status==='RUNNING'||!data.pending;analysisAction.disabled=false}catch(error){analysisState.textContent='indisponible';analysisDetail.textContent=error.message}}
    analysisAction.onclick=async()=>{analysisAction.disabled=true;analysisState.textContent='lancement…';try{const response=await fetch('/voice-api/quality-center/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'queue_reports'})}),body=await response.json();if(!response.ok)throw new Error(body.error||'relance refusée');setTimeout(loadDocumentActivity,900)}catch(error){analysisDetail.textContent=error.message;analysisAction.disabled=false}};
    loadDocumentActivity();setInterval(()=>{if(!document.hidden)loadDocumentActivity()},5000);

    const TIMER_STORAGE='aios-focus-timer-v2';
    const defaultTimer=()=>({mode:'countdown',duration:7200,elapsed:0,running:false,started_at:null,objective:''});
    const readTimer=()=>{try{return {...defaultTimer(),...JSON.parse(localStorage.getItem(TIMER_STORAGE)||'{}')}}catch{return defaultTimer()}};
    let timerState=readTimer(),timerInterval=null,completionPlayed=false;
    const currentElapsed=()=>Math.max(0,Number(timerState.elapsed)||0)+(timerState.running&&timerState.started_at?Math.max(0,(Date.now()-Number(timerState.started_at))/1000):0);
    const saveTimer=()=>{try{localStorage.setItem(TIMER_STORAGE,JSON.stringify(timerState))}catch{}};
    const formatClock=value=>{const seconds=Math.max(0,Math.round(value)),hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),rest=seconds%60;return hours?`${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(rest).padStart(2,'0')}`:`${String(minutes).padStart(2,'0')}:${String(rest).padStart(2,'0')}`};
    const timerCard=node('div',{className:'aios-focus-card'}),timerHead=node('div',{className:'aios-focus-head'}),modeButtons=node('div',{className:'aios-focus-modes'}),countdownMode=node('button',{text:'Minuteur',attrs:{type:'button'}}),stopwatchMode=node('button',{text:'Chrono',attrs:{type:'button'}});
    modeButtons.append(countdownMode,stopwatchMode);timerHead.append(node('span',{text:'Séance de travail'}),modeButtons);
    const objective=node('input',{className:'aios-focus-objective',attrs:{type:'text',placeholder:'Objectif : ex. lire et annoter deux articles','aria-label':'Objectif de la séance'}});objective.value=timerState.objective||'';
    const durationSelect=node('select',{className:'aios-focus-duration',attrs:{'aria-label':'Durée du minuteur'}});[[1500,'25 min'],[3000,'50 min'],[5400,'1 h 30'],[7200,'2 h'],[10800,'3 h']].forEach(([value,label])=>{const option=node('option',{text:label,attrs:{value:String(value)}});durationSelect.append(option)});durationSelect.value=String(timerState.duration||7200);
    const clock=node('div',{className:'aios-focus-clock',text:'02:00:00'}),progress=node('div',{className:'aios-focus-progress'}),progressFill=node('span');progress.append(progressFill);
    const timerControls=node('div',{className:'aios-focus-controls'}),startButton=node('button',{text:'▶ Démarrer',attrs:{type:'button'}}),pauseButton=node('button',{text:'Ⅱ Pause',attrs:{type:'button'}}),resetButton=node('button',{text:'↺ Remettre à zéro',attrs:{type:'button'}});timerControls.append(startButton,pauseButton,resetButton);
    const timerNote=node('small',{className:'aios-focus-note',text:'Préréglage recommandé demain : 2 h. Le minuteur continue lorsque vous changez de page.'});
    timerCard.append(timerHead,objective,durationSelect,clock,progress,timerControls,timerNote);utilitySection.append(timerCard);drawer.append(utilitySection);
    const sessionPill=node('button',{className:'aios-session-pill',attrs:{type:'button','aria-label':'Ouvrir le minuteur de travail'}});document.body.append(sessionPill);
    function commitElapsed(){timerState.elapsed=currentElapsed();timerState.started_at=null;timerState.running=false;saveTimer()}
    function notifyFinished(){if(completionPlayed)return;completionPlayed=true;timerState.celebrated=true;saveTimer();timerNote.textContent='Objectif atteint — chaque minute supplémentaire apparaît maintenant en or.';try{const context=new AudioContext(),osc=context.createOscillator(),gain=context.createGain();osc.frequency.value=660;gain.gain.value=.045;osc.connect(gain);gain.connect(context.destination);osc.start();osc.stop(context.currentTime+.28)}catch{}}
    function renderTimer(){const elapsed=currentElapsed(),duration=Math.max(1,Number(timerState.duration)||7200),ratio=elapsed/duration,overtime=Math.max(0,elapsed-duration),remaining=Math.max(0,duration-elapsed),display=timerState.mode==='countdown'?(overtime>0?overtime:remaining):elapsed,stage=ratio>=1?'gold':ratio>=.7?'green':ratio>=.3?'orange':'red';if(timerState.mode==='countdown'&&ratio>=1&&!timerState.celebrated)notifyFinished();timerCard.dataset.stage=stage;sessionPill.dataset.stage=stage;clock.textContent=(timerState.mode==='countdown'&&overtime>0?'+':'')+formatClock(display);progressFill.style.width=`${Math.round(Math.min(1,ratio)*100)}%`;startButton.disabled=timerState.running;pauseButton.disabled=!timerState.running;durationSelect.disabled=timerState.running||timerState.mode==='stopwatch';countdownMode.classList.toggle('active',timerState.mode==='countdown');stopwatchMode.classList.toggle('active',timerState.mode==='stopwatch');sessionPill.textContent=`◷ ${(timerState.mode==='countdown'&&overtime>0?'+':'')+formatClock(display)}`;sessionPill.classList.toggle('visible',timerState.running||elapsed>0);sessionPill.classList.toggle('running',timerState.running);sessionPill.classList.toggle('finished',stage==='gold');if(timerState.mode==='countdown'){timerNote.textContent=stage==='red'?'Démarrage : installez votre rythme sans vous disperser.':stage==='orange'?'Élan installé : poursuivez la tâche prioritaire.':stage==='green'?'Objectif proche : terminez proprement ce qui est engagé.':'Objectif atteint : le dépassement est compté en or.'}}

    function setMode(mode){commitElapsed();timerState.mode=mode;timerState.elapsed=0;timerState.celebrated=false;completionPlayed=false;saveTimer();renderTimer()}
    countdownMode.onclick=()=>setMode('countdown');stopwatchMode.onclick=()=>setMode('stopwatch');
    durationSelect.onchange=()=>{timerState.duration=Number(durationSelect.value)||7200;timerState.elapsed=0;timerState.celebrated=false;completionPlayed=false;saveTimer();renderTimer()};
    objective.oninput=()=>{timerState.objective=objective.value.slice(0,180);saveTimer()};
    startButton.onclick=()=>{timerState.running=true;timerState.started_at=Date.now();completionPlayed=Boolean(timerState.celebrated);saveTimer();renderTimer()};
    pauseButton.onclick=()=>{commitElapsed();renderTimer()};
    resetButton.onclick=()=>{timerState={...defaultTimer(),mode:timerState.mode,duration:Number(durationSelect.value)||7200,objective:objective.value.slice(0,180),celebrated:false};completionPlayed=false;saveTimer();renderTimer()};
    sessionPill.onclick=()=>{openMenu();setTimeout(()=>utilitySection.scrollIntoView({behavior:'smooth',block:'start'}),80)};
    timerInterval=setInterval(renderTimer,1000);renderTimer();
    async function loadPerformance(){try{const response=await fetch('/voice-api/system-metrics',{cache:'no-store'}),data=await response.json();if(!response.ok)throw new Error(data.error||'indisponible');const disk=data.disks?.aios||{},items={cpu:[data.cpu?.used_percent,`${data.cpu?.used_percent??0} %`],ram:[data.memory?.used_percent,`${data.memory?.used_percent??0} %`],gpu:[data.gpu?.used_percent,`${data.gpu?.used_percent??0} %`],disk:[disk.used_percent,`${disk.used_percent??0} %`]};Object.entries(items).forEach(([id,[percent,label]])=>{const safe=Math.max(0,Math.min(100,Number(percent)||0));performanceValues[id].value.textContent=label;performanceValues[id].fill.style.width=`${safe}%`;performanceValues[id].item.dataset.level=safe>=90?'critical':safe>=75?'warning':'normal'});performanceValues.gpu.item.title=data.gpu?.available?`${data.gpu.memory_used_mb} / ${data.gpu.memory_total_mb} Mo VRAM · ${data.gpu.temperature_c} °C · ${data.gpu.power_draw_w} W`:'GPU indisponible';performanceValues.ram.item.title=`${data.memory?.used_label||'—'} / ${data.memory?.total_label||'—'}`;performanceValues.disk.item.title=`${disk.used_label||'—'} / ${disk.total_label||'—'}`}catch{performanceHead.querySelector('small').textContent='données indisponibles'}}
    loadPerformance();setInterval(()=>{if(!document.hidden)loadPerformance()},10000);

    const modeSection = node('section', {className:'aios-drawer-section'});
    modeSection.append(node('strong', {text:'Affichage'}));
    const mode = node('button', {className:'aios-mode-button', attrs:{type:'button'}});
    const updateModeLabel = () => {
      const focus = document.documentElement.dataset.aiosView === 'focus';
      mode.replaceChildren(node('span', {text:focus ? 'Mode focus' : 'Mode immersif'}), node('small', {text:focus ? 'Animations réduites' : 'Univers animé'}));
    };
    updateModeLabel();
    mode.addEventListener('click', () => {
      const next = document.documentElement.dataset.aiosView === 'focus' ? 'immersive' : 'focus';
      document.documentElement.dataset.aiosView = next;
      saveViewMode(next);
      updateModeLabel();
    });
    modeSection.append(mode);
    drawer.append(modeSection, node('p', {className:'aios-drawer-note', text:'La couleur indique le cerveau actif. Les formes permettent de les distinguer même sans couleur. Le mode focus réduit les effets pour la lecture et les appareils moins puissants.'}));
    const drawerScroll=node('button',{className:'aios-drawer-scroll',text:'↓ Descendre',attrs:{type:'button','aria-label':'Descendre dans la boîte à outils'}});drawer.append(drawerScroll);
    const updateDrawerScroll=()=>{const nearBottom=drawer.scrollTop+drawer.clientHeight>=drawer.scrollHeight-36;drawerScroll.textContent=nearBottom?'↑ Remonter':'↓ Descendre';drawerScroll.setAttribute('aria-label',nearBottom?'Remonter en haut de la boîte à outils':'Descendre dans la boîte à outils');drawerScroll.dataset.direction=nearBottom?'up':'down';drawerScroll.classList.toggle('visible',drawer.scrollHeight>drawer.clientHeight+20)};
    drawerScroll.onclick=()=>{const up=drawerScroll.dataset.direction==='up';drawer.scrollTo({top:up?0:Math.min(drawer.scrollHeight,drawer.scrollTop+drawer.clientHeight*.72),behavior:'smooth'})};drawer.addEventListener('scroll',updateDrawerScroll,{passive:true});

    const openMenu = () => {
      document.body.classList.add('aios-menu-open');
      menuButton.setAttribute('aria-expanded', 'true');
      drawer.setAttribute('aria-hidden', 'false');
      backdrop.setAttribute('aria-hidden', 'false');
      close.focus();
      setTimeout(updateDrawerScroll,40);
    };
    const closeMenu = () => {
      document.body.classList.remove('aios-menu-open');
      menuButton.setAttribute('aria-expanded', 'false');
      drawer.setAttribute('aria-hidden', 'true');
      backdrop.setAttribute('aria-hidden', 'true');
    };
    menuButton.addEventListener('click', openMenu);
    close.addEventListener('click', closeMenu);
    backdrop.addEventListener('click', closeMenu);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && document.body.classList.contains('aios-menu-open')) closeMenu();
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        document.body.classList.contains('aios-menu-open') ? closeMenu() : openMenu();
      }
    });

    document.body.append(backdrop, drawer, dock);
    markActiveLinks(dock);
    markActiveLinks(drawer);
  }

  if (location.pathname === '/maitrise-doctorale' || location.pathname === '/maitrise-doctorale.html') {
    const curriculum = document.createElement('script');
    curriculum.src = '/maitrise-curriculum.js?v=20261024';
    curriculum.defer = true;
    document.head.append(curriculum);
  }

  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', install, {once:true}) : install();
})();
