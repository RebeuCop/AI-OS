const $ = id => document.getElementById(id);
const api = '/voice-api/test-contournement';
let SAMPLES = [], ATTACKS = [];

function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function fmtNum(v, digits = 2) { return (v === null || v === undefined || Number.isNaN(v)) ? '—' : Number(v).toFixed(digits); }

function render(r) {
  $('result').hidden = false;
  $('reportTitle').textContent = r.id;
  const detected = !!r.detected;
  $('verdictPill').textContent = detected ? 'FILIGRANE DÉTECTÉ' : 'NON DÉTECTÉ';
  $('verdictPill').className = 'risk-pill ' + (detected ? 'verdict-detected' : 'verdict-not_detected');
  $('metrics').innerHTML = [
    ['z-score', fmtNum(r.z_score)],
    ['seuil', fmtNum(r.threshold)],
    ['mean-g', fmtNum(r.mean_g, 4)],
    ['tokens mesurés', r.tokens_scored ?? '—'],
  ].map(x => '<div class="metric"><strong>' + esc(x[1]) + '</strong><span>' + esc(x[0]) + '</span></div>').join('');
  $('caveat').textContent = r.caveat || '';
  $('attackedText').value = r.attacked_text || '';
  $('copyStatus').textContent = '';
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function load() {
  const r = await fetch(api), d = await r.json();
  SAMPLES = d.samples || [];
  ATTACKS = d.attacks || [];
  $('sample').innerHTML = SAMPLES.map(s => '<option value="' + esc(s.id) + '">' + esc(s.label) + ' (' + s.characters + ' car.)</option>').join('');
  $('attack').innerHTML = ATTACKS.map(a => '<option value="' + esc(a.id) + '">' + esc(a.label) + '</option>').join('');
  const reports = d.reports || [];
  $('historyCount').textContent = reports.length;
  $('history').innerHTML = reports.map(x => {
    const detected = !!x.detected, cls = detected ? 'verdict-detected' : 'verdict-not_detected';
    return '<article class="history-item"><i class="history-dot ' + cls + '"></i><div><b>' + esc(x.attack) + '</b><div class="history-meta">' + esc(x.source) + ' · z=' + fmtNum(x.z_score) + '<br>' + new Date(x.created_at).toLocaleString('fr-FR') + '</div></div></article>';
  }).join('') || '<p class="empty">Aucune mesure enregistrée.</p>';
}

function updateSourceMode() {
  const mode = $('sourceMode').value;
  $('sampleWrap').hidden = mode !== 'sample';
  $('freeWrap').hidden = mode !== 'free';
}

$('sourceMode').addEventListener('change', updateSourceMode);

$('run').addEventListener('click', async () => {
  if (!$('confirm').checked) { $('status').textContent = "Confirmez d'abord l'usage de recherche."; return; }
  const mode = $('sourceMode').value;
  const body = {
    attack: $('attack').value,
    confirm_research_use: true,
    sample_id: mode === 'sample' ? $('sample').value : undefined,
    text: mode === 'free' ? $('freeText').value : undefined,
  };
  $('run').disabled = true; $('run').textContent = 'Mesure en cours…';
  $('status').textContent = 'Appel du détecteur de démonstration (quelques secondes)…';
  try {
    const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'mesure refusée');
    render(d.report);
    $('status').textContent = 'Mesure terminée et journalisée. Le texte attaqué ci-dessous est un artefact de recherche, pas un texte « prêt à soumettre ».';
    await load();
  } catch (e) {
    $('status').textContent = e.message;
  } finally {
    $('run').disabled = false; $('run').textContent = 'Lancer la mesure';
  }
});

$('copyAttacked').addEventListener('click', async () => {
  const value = $('attackedText').value;
  if (!value) { $('copyStatus').textContent = 'Rien à copier.'; return; }
  try {
    await navigator.clipboard.writeText(value);
    $('copyStatus').textContent = 'Copié. Rappel : usage de recherche/mesure uniquement, pas pour une soumission.';
  } catch {
    $('attackedText').select();
    $('copyStatus').textContent = "Copie automatique indisponible : texte sélectionné, utilisez Ctrl+C.";
  }
});

updateSourceMode();
load().catch(e => { $('history').innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; });
