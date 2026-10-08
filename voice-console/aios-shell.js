(() => {
  'use strict';

  const brainDefinitions = [
    {id:'these', label:'Doctorat', shape:'diamond', href:'/aios-live?project=these'},
    {id:'enseignement', label:'École', shape:'hexagon', href:'/aios-live?project=enseignement'},
    {id:'personnel', label:'Personnel', shape:'circle', href:'/aios-live?project=personnel'},
    {id:'anglais', label:'Anglais', shape:'ring', href:'/aios-live?project=anglais'}
  ];
  const workspaces = [
    {label:'Centre de contrôle', href:'/controle'},
    {label:'Aujourd’hui et semaine', href:'/planning-hebdomadaire'},
    {label:'Pilotage doctoral', href:'/pilotage'},
    {label:'Bibliothèque et rapports', href:'/bibliotheque'},
    {label:'AIOS Drive', href:'https://rebeucop-pc.taila12652.ts.net:8443/'},
    {label:'Atelier de preuves', href:'/atelier-preuves'},
    {label:'Réseau cognitif vivant', href:'/aios-3d'},
    {label:'Apprentissage doctoral', href:'/apprentissage'},
    {label:'Thesis Podcast', href:'/podcasts'},
    {label:'Manuscrit de thèse', href:'/manuscrit'},
    {label:'Plan de thèse', href:'/plan-these'},
    {label:'Mémoire et archives', href:'/archives'}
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
    if (quickGrid && !quickGrid.querySelector('a[href="/podcasts"]')) {
      const podcastLink = node('a', {className:'quick-link', attrs:{href:'/podcasts'}});
      podcastLink.append(
        node('b', {text:'◖', attrs:{'aria-hidden':'true'}}),
        node('strong', {text:'Thesis Podcast'}),
        node('span', {text:'Créer et écouter'})
      );
      const directorLink = quickGrid.querySelector('a[href^="/aios-live"]');
      if (directorLink) directorLink.after(podcastLink);
      else quickGrid.prepend(podcastLink);
    }

    const skip = node('a', {className:'aios-skip-link', text:'Aller au contenu', attrs:{href:'#aios-main-content'}});
    document.body.prepend(skip);

    const dock = node('nav', {className:'aios-system-dock', attrs:{'aria-label':'Navigation principale AIOS'}});
    const home = createLink({label:'AIOS', href:'/univers', symbol:'✦'}, 'aios-dock-home');
    dock.append(home);
    [
      {label:'Aujourd’hui', href:'/planning-hebdomadaire', symbol:'▦'},
      {label:'Sources', href:'/bibliotheque', symbol:'▥'},
      {label:'Podcast', href:'/podcasts', symbol:'◖'},
      {label:'Relier', href:'/liaisons', symbol:'⌁'},
      {label:'Écrire', href:'/manuscrit', symbol:'✎'},
      {label:'Parler', href:`/aios-live?project=${conversationContext}`, symbol:'◈'}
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
    workSection.append(node('strong', {text:'Espaces de travail'}));
    const workspaceList = node('div', {className:'aios-workspace-list'});
    workspaces.forEach(item => workspaceList.append(node('a', {className:'aios-workspace-link', text:item.label, attrs:{href:item.href}})));
    workSection.append(workspaceList);
    drawer.append(workSection);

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

    const openMenu = () => {
      document.body.classList.add('aios-menu-open');
      menuButton.setAttribute('aria-expanded', 'true');
      drawer.setAttribute('aria-hidden', 'false');
      backdrop.setAttribute('aria-hidden', 'false');
      close.focus();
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

  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', install, {once:true}) : install();
})();
