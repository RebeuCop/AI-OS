// Diaporamas — génération locale de pages HTML interactives ("diaporama progressif",
// révélation au clic, grande police façon vidéoprojecteur) à partir des mêmes cours
// doctoraux AIOS que Capsules pixel (voir pixel-capsules.mjs : concepts, hypothèses,
// bibliothèque documentaire). Aucun appel réseau, aucune génération d'image : juste du
// HTML/CSS/JS statique écrit sur disque, donc aucune dépendance GPU ni service externe —
// ce module ne peut pas échouer pour une raison de ressources.
//
// Complémentaire à Capsules pixel plutôt que redondant : la vidéo capsule se regarde en
// passif (narration audio) ; le diaporama se parcourt activement devant un écran, clic
// par clic, pour réviser ou projeter en vidéoprojecteur (cf. le format que tu utilises
// pour tes supports CM1/CM2).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildCourseCatalog, customCourseFromPrompt, courseFromSelectedDocuments } from './pixel-capsules.mjs';

export const DIAPORAMA_ROOT = process.env.AIOS_DIAPORAMA_ROOT || 'Z:\\AIOS\\07_MEMOIRE\\DIAPORAMAS';
const ITEMS_DIR = path.join(DIAPORAMA_ROOT, 'items');

const clean = (value, max = 12000) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const slug = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const KIND_LABELS = { concept: 'Concept', hypothesis: 'Hypothèse', document: 'Document', custom: 'À la demande' };

// --- Moteur HTML : même CSS/JS que le format "diaporama progressif" déjà validé avec
//     Elyès sur ses hypothèses de thèse (révélation au clic, onglets, grande police). ---
const CSS = `
:root{
  --bg:#F1F4F2; --fg:#13211D; --muted:#46594F; --accent:#16695A; --accent-soft:#D3E8E1;
  --warn:#8F5300; --warn-soft:#F5E6C8; --line:#AFC0B9; --card:#FFFFFF;
  --display:"Bricolage Grotesque","Trebuchet MS",system-ui,sans-serif;
  --body:"Source Sans 3","Segoe UI",system-ui,sans-serif;
  --u:clamp(16px,1.45vw,28px);
}
@media (prefers-color-scheme: dark){
  :root:not([data-theme="light"]){
    --bg:#0F1915; --fg:#EAF1EE; --muted:#A3B8AF; --accent:#5ED0B4; --accent-soft:#16312A;
    --warn:#F0BE5B; --warn-soft:#3A2E12; --line:#2F4741; --card:#15231E; color-scheme:dark;
  }
}
:root[data-palette="night"]{--bg:#07101F;--fg:#F2F7FF;--muted:#9FB3CC;--accent:#63E8FF;--accent-soft:#102942;--warn:#FFD55E;--warn-soft:#3B3214;--line:#27536B;--card:#0E1C2D;color-scheme:dark}
+:root[data-palette="warm"]{--bg:#FFF7E8;--fg:#2B2118;--muted:#715D4D;--accent:#A84E2B;--accent-soft:#F6D8BF;--warn:#775100;--warn-soft:#F1DFAD;--line:#C8A887;--card:#FFFCF6}
+:root[data-theme="dark"]{
  --bg:#0F1915; --fg:#EAF1EE; --muted:#A3B8AF; --accent:#5ED0B4; --accent-soft:#16312A;
  --warn:#F0BE5B; --warn-soft:#3A2E12; --line:#2F4741; --card:#15231E; color-scheme:dark;
}
*{box-sizing:border-box}
body{
  background:var(--bg); color:var(--fg); font-family:var(--body); font-size:calc(var(--u)*1.15); line-height:1.4;
  padding-left:max(16px,env(safe-area-inset-left,0px)); padding-right:max(16px,env(safe-area-inset-right,0px));
  padding-block:0;
}
main{min-height:calc(100dvh - 5.5rem); padding-block:2.2rem 6.5rem; max-width:120rem; margin:0 auto; cursor:pointer}
h1,h2,h3,p,ul{margin:0}
ul{padding:0; list-style:none}
.slide{display:flex; flex-direction:column; gap:2rem; position:relative; overflow:hidden; min-height:calc(100dvh - 9rem); isolation:isolate}
.slide::before{content:"";position:absolute;width:34rem;height:34rem;border-radius:50%;right:-12rem;top:-15rem;background:radial-gradient(circle,var(--accent-soft),transparent 68%);z-index:-1;animation:ambientFloat 9s ease-in-out infinite alternate}
.slide:not([hidden]){animation:slideIn .55s cubic-bezier(.2,.8,.2,1) both}
.kicker{font-family:var(--display); font-weight:700; letter-spacing:.12em; text-transform:uppercase; font-size:.7em; color:var(--muted)}
h1{font-family:var(--display); font-weight:800; font-size:calc(var(--u)*3.4); line-height:1.05; text-wrap:balance; max-width:28ch}
h2{font-family:var(--display); font-weight:800; font-size:calc(var(--u)*2.3); line-height:1.1; text-wrap:balance}
.sub{font-size:calc(var(--u)*1.5); color:var(--muted); max-width:38ch; text-wrap:balance}
.r{opacity:0; visibility:hidden; transform:translateY(16px); transition:opacity .5s ease, transform .5s ease, visibility 0s .5s}
.r.on{opacity:1; visibility:visible; transform:none; transition:opacity .5s ease, transform .5s ease}
.chips{display:flex; flex-wrap:wrap; gap:1rem}
.chip{background:var(--card); border:2px solid var(--line); border-radius:.6rem; padding:.9rem 1.3rem; font-weight:600; font-size:1.05em}
.lead{font-size:calc(var(--u)*1.3); max-width:44ch}
.note{font-size:calc(var(--u)*1.15); color:var(--muted)}
.blk{border-left:6px solid var(--accent); padding:.2rem 0 .2rem 1.2rem}
.blk .lab{font-family:var(--display); font-weight:700; letter-spacing:.1em; text-transform:uppercase; font-size:.68em; color:var(--accent); margin-bottom:.4rem}
.blk p{font-size:calc(var(--u)*1.3); max-width:62ch}
.blk.ref{border-color:var(--warn)}
.blk.ref .lab{color:var(--warn)}
.blk.ref b{color:var(--warn)}
.exlist{display:grid; gap:1rem}
.exitem{border-left:6px solid var(--accent); padding:.2rem 0 .2rem 1.2rem}
.exitem .lab{font-family:var(--display); font-weight:700; letter-spacing:.08em; text-transform:uppercase; font-size:.62em; color:var(--muted); margin-bottom:.3rem}
.exitem p{font-size:calc(var(--u)*1.15)}
nav{position:fixed; left:0; right:0; bottom:0; background:var(--card); border-top:2px solid var(--line); z-index:5;
  display:flex; align-items:center; gap:.8rem; padding:.7rem max(16px,env(safe-area-inset-right,0px)) calc(.7rem + env(safe-area-inset-bottom,0px)) max(16px,env(safe-area-inset-left,0px))}
nav button{font:inherit; font-family:var(--display); font-weight:700; border:2px solid var(--accent); background:transparent; color:var(--accent); border-radius:.5rem; padding:.5rem 1.1rem; cursor:pointer; font-size:.95em}
nav button.primary{background:var(--accent); color:var(--bg)}
nav button:disabled{opacity:.35; cursor:default}
nav button:focus-visible{outline:3px solid var(--fg); outline-offset:2px}
.tabs{display:flex; gap:.4rem; overflow-x:auto; flex:1; min-width:0; justify-content:center}
.tabs button{border-color:var(--line); color:var(--muted); padding:.35rem .7rem; font-size:.85em}
.tabs button[aria-current="true"]{border-color:var(--accent); color:var(--accent); background:var(--accent-soft)}
.count{font-size:.85em; color:var(--muted); min-width:3.2em; text-align:right; font-variant-numeric:tabular-nums}
@media (max-width:900px){
  h1{font-size:calc(var(--u)*2.4)} h2{font-size:calc(var(--u)*1.8)}
  nav{flex-wrap:wrap} .tabs{order:3; flex-basis:100%; justify-content:flex-start}
}
.visual-map{position:relative;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:1.2rem;min-height:13rem;padding:1.5rem;border:2px solid var(--line);border-radius:1.2rem;background:linear-gradient(135deg,color-mix(in srgb,var(--card) 88%,transparent),color-mix(in srgb,var(--accent-soft) 62%,transparent));overflow:hidden}
.visual-map::after{content:"";position:absolute;inset:auto -15% 12% -15%;height:2px;background:linear-gradient(90deg,transparent,var(--accent),transparent);animation:scan 4s linear infinite}
.visual-node{position:relative;z-index:2;padding:1rem 1.2rem;border:2px solid var(--line);border-radius:1rem;background:var(--card);box-shadow:0 .8rem 2rem color-mix(in srgb,var(--fg) 12%,transparent);font-family:var(--display);font-weight:750;text-align:center;animation:nodePulse 3.2s ease-in-out infinite}
.visual-node.accent{border-color:var(--accent);color:var(--accent)}
.visual-node small{display:block;margin-top:.4rem;color:var(--muted);font:500 .62em var(--body)}
.visual-link{position:relative;width:clamp(4rem,10vw,10rem);height:.35rem;border-radius:99px;background:var(--line);overflow:visible}
.visual-link::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,var(--accent),var(--warn));transform-origin:left;animation:growLine 1.4s .25s both}
.visual-link::after{content:"➜";position:absolute;right:-.5rem;top:50%;transform:translateY(-54%);color:var(--accent);font-size:1.3rem;animation:arrowTravel 2.2s ease-in-out infinite}
@keyframes slideIn{from{opacity:0;transform:translateX(3rem) scale(.985)}to{opacity:1;transform:none}}
@keyframes ambientFloat{to{transform:translate(-5rem,4rem) scale(1.12)}}
@keyframes growLine{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes arrowTravel{0%,100%{translate:-.3rem 0}50%{translate:.5rem 0}}
@keyframes nodePulse{0%,100%{transform:translateY(0)}50%{transform:translateY(-.35rem)}}
@keyframes scan{from{transform:translateX(-30%)}to{transform:translateX(30%)}}
@media(max-width:760px){.visual-map{grid-template-columns:1fr;min-height:auto}.visual-link{width:.35rem;height:3.2rem;justify-self:center}.visual-link::before{transform-origin:top;animation-name:growLineVertical}.visual-link::after{content:"↓";right:auto;left:50%;top:auto;bottom:-1rem;transform:translateX(-50%)}}
@keyframes growLineVertical{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@media (prefers-reduced-motion:reduce){ .r{transition:none; transform:none}.slide:not([hidden]),.slide::before,.visual-node,.visual-link::before,.visual-link::after,.visual-map::after{animation:none!important} }
`;

const JS = `
(function(){
  var autoSeconds=Number('__AUTO_SECONDS__')||0;
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var stage = document.getElementById('stage');
  var tabs = document.getElementById('tabs');
  var count = document.getElementById('count');
  var prevB = document.getElementById('prev');
  var nextB = document.getElementById('next');
  var max = slides.map(function(s){
    var m = 0;
    s.querySelectorAll('[data-s]').forEach(function(e){ m = Math.max(m, +e.getAttribute('data-s')); });
    return m;
  });
  var lv = slides.map(function(){ return 0; });
  var si = 0;
  var tabBtns = slides.map(function(s, i){
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = s.getAttribute('data-label');
    b.addEventListener('click', function(e){ e.stopPropagation(); si = i; render(true); });
    tabs.appendChild(b);
    return b;
  });
  function render(scroll){
    slides.forEach(function(s, i){
      s.hidden = (i !== si);
      if (i === si){
        s.querySelectorAll('[data-s]').forEach(function(e){
          e.classList.toggle('on', +e.getAttribute('data-s') <= lv[si]);
        });
      }
    });
    tabBtns.forEach(function(b, i){
      if (i === si) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    count.textContent = lv[si] + '/' + max[si];
    prevB.disabled = (si === 0 && lv[si] === 0);
    nextB.disabled = (si === slides.length - 1 && lv[si] === max[si]);
    if (scroll) window.scrollTo(0, 0);
  }
  function next(){
    if (lv[si] < max[si]) { lv[si]++; render(false); }
    else if (si < slides.length - 1) { si++; lv[si] = 0; render(true); }
  }
  function prev(){
    if (lv[si] > 0) { lv[si]--; render(false); }
    else if (si > 0) { si--; lv[si] = max[si]; render(true); }
  }
  nextB.addEventListener('click', function(e){ e.stopPropagation(); next(); });
  prevB.addEventListener('click', function(e){ e.stopPropagation(); prev(); });
  stage.addEventListener('click', function(e){
    if (e.target.closest('a,button')) return;
    var sel = window.getSelection && window.getSelection().toString();
    if (sel) return;
    next();
  });
  document.addEventListener('keydown', function(e){
    if (e.target && e.target.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ' || e.key === 'Enter'){ e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || e.key === 'Backspace'){ e.preventDefault(); prev(); }
    else if (e.key === 'Home'){ si = 0; lv[0] = 0; render(true); }
  });
  var full=document.getElementById('fullscreen');
  if(full)full.addEventListener('click',function(e){e.stopPropagation();if(!document.fullscreenElement)document.documentElement.requestFullscreen?.();else document.exitFullscreen?.();});
  var autoTimer=null;
  function restartAuto(){if(autoTimer)clearInterval(autoTimer);if(autoSeconds>0)autoTimer=setInterval(next,autoSeconds*1000);}
  ['click','keydown','pointerdown'].forEach(function(name){document.addEventListener(name,restartAuto,{passive:true});});
  render(false); restartAuto();
})();
`;

function isRefutationSection(title) {
  return /r[ée]futer|r[ée]futation|vigilance|tra[çc]abilit[ée]|discussion critique/i.test(String(title || ''));
}

function renderOpening(course) {
  const kindLabel = KIND_LABELS[course.kind] || 'Cours';
  const chips = (course.lesson_sections || []).slice(0, 4).map(s => `<span class="chip">${esc(s.title)}</span>`).join('\n    ');
  return `
<section class="slide" data-label="Ouverture">
  <p class="kicker">${esc(kindLabel)} · AIOS${course.source_label ? ` · ${esc(course.source_label)}` : ''}</p>
  <h1>${esc(course.title)}</h1>
  <p class="sub">Statut : ${esc(course.source_status || 'UNVERIFIED')}</p>
  <p class="lead r" data-s="1">${esc(course.summary)}</p>
  <div class="chips r" data-s="2">
    ${chips}
  </div>
</section>`;
}

function renderVisual(section, index, course) {
  const status = clean(course.source_status || 'UNVERIFIED', 30);
  const subject = clean(String(course.title || '').replace(/^Comprendre\s*·\s*/i, ''), 54);
  const intellectualMove = clean(section.title, 54);
  return '<div class="visual-map r" data-s="2" aria-label="Articulation animée du contenu">' +
    '<div class="visual-node accent">' + esc(subject) + '<small>Sujet étudié</small></div>' +
    '<span class="visual-link" aria-hidden="true"></span>' +
    '<div class="visual-node">' + esc(intellectualMove) + '<small>Étape ' + (index + 1) + ' · statut ' + esc(status) + '</small></div>' +
    '</div>';
}

function renderSection(section, index, course) {
  const refutation = isRefutationSection(section.title);
  return `
<section class="slide" data-label="${esc(clean(section.title, 28))}">
  <h2>${esc(section.title)}</h2>
  <div class="blk${refutation ? ' ref' : ''} r" data-s="1">
    <div class="lab">${refutation ? 'Point de vigilance' : 'Développement'}</div>
    <p>${esc(section.body)}</p>
  </div>
  ${renderVisual(section, index, course)}
</section>`;
}

function renderExercise(course) {
  const exercise = course.exercise || {};
  const items = [
    ['Rappel', exercise.recall],
    ['Application', exercise.application],
    ['Contradiction', exercise.contradiction],
    ['Auto-vérification', exercise.self_check]
  ].filter(([, body]) => body);
  const rendered = items.map(([label, body], i) => `
    <div class="exitem r" data-s="${i + 1}">
      <div class="lab">${esc(label)}</div>
      <p>${esc(body)}</p>
    </div>`).join('\n');
  return `
<section class="slide" data-label="Exercice">
  <h2>À vous de jouer</h2>
  <div class="exlist">
    ${rendered}
  </div>
</section>`;
}

export function buildCourseDiaporamaHtml(course, options = {}) {
  const sections = [renderOpening(course), ...(course.lesson_sections || []).map((section, index) => renderSection(section, index, course)), renderExercise(course)];
  const palette=['academic','night','warm'].includes(String(options.palette))?String(options.palette):'academic';
  const autoSeconds=Math.max(0,Math.min(60,Number(options.autoAdvanceSeconds)||0));
  return `<!doctype html><html data-palette="${palette}"><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html{scroll-padding-top:env(safe-area-inset-top,0px)}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>
<title>${esc(course.title)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700;800&family=Source+Sans+3:wght@400;600&display=swap">
<style>
${CSS}
</style>

<main id="stage">
${sections.join('\n')}
</main>

<nav aria-label="Navigation du diaporama">
  <button id="prev" type="button">← Retour</button>
  <button id="fullscreen" type="button" title="Plein écran">⛶</button>
  <div class="tabs" id="tabs"></div>
  <span class="count" id="count"></span>
  <button id="next" type="button" class="primary">Suite →</button>
</nav>

<script>
${JS.replace('__AUTO_SECONDS__', String(autoSeconds))}
</script>

</body></html>`;
}

export function createDiaporamaManager({ learningProvider, hypothesesProvider, libraryProvider, root = ITEMS_DIR } = {}) {
  fs.mkdirSync(root, { recursive: true });
  const dirOf = id => path.join(root, id);
  const metaFile = id => path.join(dirOf(id), 'metadata.json');
  const readMeta = id => JSON.parse(fs.readFileSync(metaFile(id), 'utf8'));
  const writeMeta = meta => fs.writeFileSync(metaFile(meta.id), JSON.stringify(meta, null, 2), 'utf8');

  function catalog() {
    return buildCourseCatalog({ learningState: learningProvider(), hypothesesState: hypothesesProvider(), libraryState: libraryProvider() });
  }
  function list() {
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root)
      .map(name => { try { return readMeta(name); } catch { return null; } })
      .filter(Boolean)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }
  function get(id) {
    const safe = clean(id, 160);
    if (!safe || !fs.existsSync(metaFile(safe))) throw new Error('diaporama introuvable');
    return readMeta(safe);
  }
  function render(courseId, options = {}) {
    const selected = Array.isArray(options.documentIds) && options.documentIds.length ? courseFromSelectedDocuments(options.documentIds, libraryProvider(), options.instruction) : null;
    const custom = options.prompt ? customCourseFromPrompt(options.prompt) : null;
    const baseCourse = catalog().items.find(item => item.id === courseId) || selected || custom;
    if (!baseCourse) throw new Error('cours introuvable dans le catalogue AIOS');
    const instruction=clean(options.instruction,2400);
    const course=instruction&&!selected?{...baseCourse,lesson_sections:[{title:'Consigne personnalisée d’Elyès',body:instruction},...(baseCourse.lesson_sections||[])]}:baseCourse;
    const id = `diaporama-${slug(course.id)}-${Date.now().toString(36)}`;
    const dir = dirOf(id);
    fs.mkdirSync(dir, { recursive: true });
    const html = buildCourseDiaporamaHtml(course, options);
    const file = path.join(dir, 'index.html');
    fs.writeFileSync(file, html, 'utf8');
    const meta = {
      id, course_id: course.id, title: course.title, kind: course.kind, status: 'READY',
      created_at: new Date().toISOString(), file: 'index.html', bytes: Buffer.byteLength(html, 'utf8'),
      slides: 2 + (course.lesson_sections || []).length, palette:options.palette||'academic', auto_advance_seconds:Number(options.autoAdvanceSeconds)||0, selected_document_ids:course.selected_library_ids||[]
    };
    writeMeta(meta);
    return meta;
  }
  function resolveFile(id) {
    const meta = get(id);
    const file = path.join(dirOf(meta.id), meta.file || 'index.html');
    if (!fs.existsSync(file)) throw new Error('fichier HTML manquant');
    return { file, size: fs.statSync(file).size, type: 'text/html; charset=utf-8', disposition: 'inline', name: `${meta.title || 'diaporama'}.html`.replace(/[\\/:*?"<>|]/g, '-') };
  }
  function remove(id) {
    const safe = clean(id, 160);
    const dir = dirOf(safe);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    return { success: true };
  }
  return { catalog, list, get, render, resolveFile, remove };
}
