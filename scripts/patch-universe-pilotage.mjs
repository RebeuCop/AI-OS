import fs from 'node:fs';

const file = 'Z:\\AIOS\\06_ASSISTANTS\\07_TOOLS\\aios_gateway\\voice-console\\univers.html';
let html = fs.readFileSync(file, 'utf8');

if (html.includes('class="pilotage-hub"')) {
  console.log('Zone de pilotage déjà présente.');
  process.exit(0);
}

const css = `.pilotage-hub{margin:34px 0 8px;border:1px solid #7756a2;border-radius:20px;background:linear-gradient(125deg,#241338e8,#0a1a2ae8 62%);padding:22px;box-shadow:0 0 42px #7149a525}.pilotage-head{display:flex;justify-content:space-between;gap:18px;align-items:flex-start}.pilotage-head h2{font-size:clamp(1.5rem,3vw,2.35rem);font-weight:500;margin:.2rem 0}.pilotage-head p{color:var(--muted);margin:.4rem 0 0;max-width:760px;line-height:1.5}.pilotage-grid{display:grid;grid-template-columns:repeat(3,1fr) 1.4fr;gap:11px;margin-top:18px}.pilotage-link,.next-actions{border:1px solid #5d4479;border-radius:14px;background:#0b1423c7;padding:15px}.pilotage-link{display:block;color:inherit;text-decoration:none;transition:.2s transform,.2s border-color}.pilotage-link:hover{transform:translateY(-3px);border-color:var(--th)}.pilotage-number{display:block;font-size:2rem;color:#e4ceff;font-variant-numeric:tabular-nums}.pilotage-link small{color:var(--muted)}.pilotage-link strong{display:block;margin:6px 0}.next-actions h3{margin:0 0 8px;font-size:.92rem;font-weight:600;color:#e4ceff}.next-actions ol{margin:0;padding-left:20px;color:var(--muted);font-size:.78rem;line-height:1.55}.next-actions li+li{margin-top:4px}.pilotage-error{color:#ffb5b5}@media(max-width:1100px){.pilotage-grid{grid-template-columns:repeat(3,1fr)}.next-actions{grid-column:1/-1}}@media(max-width:680px){.pilotage-head{display:flex;align-items:flex-start;flex-direction:column}.pilotage-grid{grid-template-columns:1fr}.next-actions{grid-column:auto}}`;

const zone = `  <section class="pilotage-hub" aria-labelledby="pilotageTitle">
    <div class="pilotage-head">
      <div><div class="eyebrow">Doctorat / centre de pilotage</div><h2 id="pilotageTitle">Lectures, actions et rétroplanning</h2><p>Vos consignes de direction, vos lectures méthodologiques et vos prochaines échéances sont rassemblées ici. Les dates proposées restent modifiables et ne sont jamais envoyées automatiquement à Google Agenda.</p></div>
      <a class="cta" href="/bibliotheque#pilotage">Ouvrir tout le pilotage</a>
    </div>
    <div class="pilotage-grid">
      <a class="pilotage-link" href="/bibliotheque#readingList"><span class="pilotage-number" id="readingCount">—</span><strong>Liste de lecture</strong><small>Articles, ouvrages et notes personnelles</small></a>
      <a class="pilotage-link" href="/bibliotheque#taskList"><span class="pilotage-number" id="todoCount">—</span><strong>To-do list</strong><small>Actions ouvertes et priorités</small></a>
      <a class="pilotage-link" href="/bibliotheque#timeline"><span class="pilotage-number" id="nextDeadline">—</span><strong>Rétroplanning</strong><small>Jalons locaux, validation Google obligatoire</small></a>
      <article class="next-actions"><h3>Prochaines actions</h3><ol id="nextActions"><li>Chargement du pilotage…</li></ol></article>
    </div>
  </section>

`;

function replaceOnce(search, replacement, label) {
  const index = html.indexOf(search);
  if (index < 0) throw new Error(`Ancre introuvable : ${label}`);
  if (html.indexOf(search, index + search.length) >= 0) throw new Error(`Ancre non unique : ${label}`);
  html = html.slice(0, index) + replacement + html.slice(index + search.length);
}

replaceOnce('  </style>\n</head>', `  ${css}\n  </style>\n</head>`, 'style');
replaceOnce('  <h3 class="section">Ressources et mémoire</h3>', `${zone}  <h3 class="section">Ressources et mémoire</h3>`, 'zone ressources');
replaceOnce("      const [library,archives]=await Promise.all([\n        fetch('/voice-api/library').then(r=>r.ok?r.json():Promise.reject()),\n        fetch('/voice-api/archives?limit=1').then(r=>r.ok?r.json():Promise.reject())\n      ]);", "      const [library,archives,pilotage]=await Promise.all([\n        fetch('/voice-api/library').then(r=>r.ok?r.json():Promise.reject()),\n        fetch('/voice-api/archives?limit=1').then(r=>r.ok?r.json():Promise.reject()),\n        fetch('/voice-api/pilotage').then(r=>r.ok?r.json():Promise.reject())\n      ]);", 'chargement API');
replaceOnce("      document.getElementById('archivesCount').textContent=String(archives.total??0);", `      document.getElementById('archivesCount').textContent=String(archives.total??0);
      const openTasks=(pilotage.tasks||[]).filter(task=>task.status==='a_faire'||task.status==='en_cours');
      const datedTasks=openTasks.filter(task=>task.due_at).sort((a,b)=>a.due_at.localeCompare(b.due_at));
      document.getElementById('readingCount').textContent=String(pilotage.counts?.a_lire??0);
      document.getElementById('todoCount').textContent=String(pilotage.counts?.tasks_open??openTasks.length);
      document.getElementById('nextDeadline').textContent=datedTasks[0]?.due_at?new Date(datedTasks[0].due_at+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short'}):'—';
      const next=document.getElementById('nextActions');next.replaceChildren();
      datedTasks.slice(0,3).forEach(task=>{const item=document.createElement('li');item.textContent=new Date(task.due_at+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'})+' · '+task.title;next.append(item)});
      if(!next.children.length){const item=document.createElement('li');item.textContent='Aucune échéance ouverte.';next.append(item)}`, 'compteurs pilotage');
replaceOnce("    }catch{ /* L'univers reste utilisable si un compteur est indisponible. */ }", `    }catch{
      const next=document.getElementById('nextActions');
      if(next)next.innerHTML='<li class="pilotage-error">Pilotage momentanément indisponible.</li>';
    }`, 'gestion erreur');

fs.writeFileSync(file, html, 'utf8');
console.log('Zone de pilotage ajoutée à Mon Univers.');
