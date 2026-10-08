const $ = id => document.getElementById(id);
const api = '/voice-api/test-contournement';
let SAMPLES = [], ATTACKS = [], VARIANTS = [], CURRENT = null;

function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function fmtNum(v, digits = 2) { return (v === null || v === undefined || Number.isNaN(v)) ? '—' : Number(v).toFixed(digits); }

function fmtPct(v) { return (v === null || v === undefined) ? '—' : (Math.round(Number(v) * 100) / 100) + ' %'; }

function attackMeta(id) { return ATTACKS.find(a => a.id === id) || null; }

// Avertit avant de lancer : une attaque qui exige une caracteristique absente
// du texte produira une variante identique a l'original.
function renderAttackHelp() {
  const meta = attackMeta($('attack').value);
  if (!meta) { $('attackHelp').textContent = ''; return; }
  const bits = [];
  if (meta.requires) bits.push('Ne modifie le texte que s’il contient ' + meta.requires + '. Sinon la variante attaquée sera identique à l’original.');
  if (meta.language === 'en') bits.push('Attaque lexicale anglophone : sur un texte français elle est quasi inopérante — n’en concluez pas que le détecteur est robuste.');
  bits.push(meta.survives_normalization
    ? 'Survit à la normalisation défensive : un détecteur qui normalise son entrée verra tout de même un texte modifié.'
    : 'Neutralisée par la normalisation défensive : tout détecteur qui normalise son entrée y est immunisé.');
  $('attackHelp').textContent = bits.join(' ');
}

function renderVariants(r) {
  $('variants').innerHTML = (r.variants || []).map(v => {
    const metrics = [
      ['caractères', v.characters ?? '—'],
      ['taux d’édition', v.edit_rate_vs_original === null || v.edit_rate_vs_original === undefined ? '—' : (Number(v.edit_rate_vs_original) * 100).toFixed(2) + ' %'],
      ['z-score (clé démo)', fmtNum(v.z_score)],
    ].map(x => '<div class="metric"><strong>' + esc(x[1]) + '</strong><span>' + esc(x[0]) + '</span></div>').join('');
    return '<article class="variant"><header><h3>' + esc(v.label) + '</h3><button class="button copy-btn" type="button" data-variant="' + esc(v.id) + '">Copier</button></header>'
      + '<div class="metrics">' + metrics + '</div>'
      + '<textarea readonly rows="6" id="text-' + esc(v.id) + '">' + esc(v.text) + '</textarea></article>';
  }).join('');
  $('variants').querySelectorAll('.copy-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const field = $('text-' + btn.dataset.variant);
      if (!field) return;
      try {
        await navigator.clipboard.writeText(field.value);
        btn.textContent = 'Copié';
        setTimeout(() => { btn.textContent = 'Copier'; }, 1800);
      } catch {
        field.select();
        btn.textContent = 'Ctrl+C';
      }
    });
  });
}

function renderMeasurements(r) {
  const rows = r.external_measurements || [];
  if (!rows.length) { $('measurements').innerHTML = '<p class="empty">Aucune mesure externe consignée pour cet essai.</p>'; return; }
  const labels = Object.fromEntries(VARIANTS.map(v => [v.id, v.label]));
  $('measurements').innerHTML = '<table class="measure-table"><thead><tr><th>Variante</th><th>Détecteur</th><th>% IA</th><th>Relevé le</th><th>Note</th></tr></thead><tbody>'
    + rows.map(m => '<tr><td>' + esc(labels[m.variant] || m.variant) + '</td><td>' + esc(m.detector) + '</td><td>' + esc(fmtPct(m.ai_percent)) + '</td><td>'
      + esc(new Date(m.measured_at).toLocaleString('fr-FR')) + '</td><td>' + esc(m.note || '') + '</td></tr>').join('')
    + '</tbody></table>';
}

function render(r) {
  CURRENT = r;
  $('result').hidden = false;
  $('reportTitle').textContent = (r.label ? r.label + ' · ' : '') + r.id;
  const defeated = r.defeated_by_normalization === true;
  $('normPill').textContent = defeated ? 'ATTAQUE NEUTRALISÉE' : 'SURVIT À LA NORMALISATION';
  $('normPill').className = 'risk-pill ' + (defeated ? 'verdict-not_detected' : 'verdict-detected');
  $('caveat').textContent = [r.caveat, r.note].filter(Boolean).join(' ');
  renderVariants(r);
  renderMeasurements(r);
  $('measureStatus').textContent = '';
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function load() {
  const r = await fetch(api), d = await r.json();
  SAMPLES = d.samples || [];
  ATTACKS = d.attacks || [];
  VARIANTS = d.variants || [];
  $('methodCaveat').textContent = d.methodological_caveat || '';
  $('sample').innerHTML = SAMPLES.map(s => '<option value="' + esc(s.id) + '">' + esc(s.label) + ' (' + s.characters + ' car.)</option>').join('');
  const groups = [...new Set(ATTACKS.map(a => a.group))];
  $('attack').innerHTML = groups.map(g => '<optgroup label="' + esc(g) + '">'
    + ATTACKS.filter(a => a.group === g).map(a => '<option value="' + esc(a.id) + '">' + esc(a.label) + '</option>').join('')
    + '</optgroup>').join('');
  $('mVariant').innerHTML = VARIANTS.map(v => '<option value="' + esc(v.id) + '">' + esc(v.label) + '</option>').join('');
  renderAttackHelp();

  const reports = d.reports || [];
  $('historyCount').textContent = reports.length;
  $('history').innerHTML = reports.map(x => {
    const defeated = x.defeated_by_normalization === true;
    const cls = defeated ? 'verdict-not_detected' : 'verdict-detected';
    const measures = (x.external_measurements || []).length;
    return '<article class="history-item"><i class="history-dot ' + cls + '"></i><div><b>' + esc(x.label || x.attack) + '</b><div class="history-meta">'
      + esc(x.attack) + ' · ' + measures + ' mesure' + (measures === 1 ? '' : 's') + ' externe' + (measures === 1 ? '' : 's')
      + '<br>' + esc(new Date(x.created_at).toLocaleString('fr-FR')) + '</div></div></article>';
  }).join('') || '<p class="empty">Aucun essai enregistré.</p>';
}

function updateSourceMode() {
  const mode = $('sourceMode').value;
  $('sampleWrap').hidden = mode !== 'sample';
  $('freeWrap').hidden = mode !== 'free';
}

$('sourceMode').addEventListener('change', updateSourceMode);
$('attack').addEventListener('change', renderAttackHelp);

$('run').addEventListener('click', async () => {
  if (!$('confirm').checked) { $('status').textContent = "Confirmez d'abord l'usage de recherche."; return; }
  const mode = $('sourceMode').value;
  const body = {
    attack: $('attack').value,
    confirm_research_use: true,
    label: $('label').value || undefined,
    sample_id: mode === 'sample' ? $('sample').value : undefined,
    text: mode === 'free' ? $('freeText').value : undefined,
  };
  $('run').disabled = true; $('run').textContent = 'Essai en cours…';
  $('status').textContent = 'Application de l’attaque et mesure des trois variantes (quelques secondes)…';
  try {
    const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'essai refusé');
    render(d.report);
    $('status').textContent = 'Essai terminé et journalisé. Copiez chaque variante vers votre détecteur, puis consignez les pourcentages ci-dessous.';
    await load();
  } catch (e) {
    $('status').textContent = e.message;
  } finally {
    $('run').disabled = false; $('run').textContent = 'Lancer l’essai';
  }
});

$('recordBtn').addEventListener('click', async () => {
  if (!CURRENT) { $('measureStatus').textContent = 'Lancez d’abord un essai.'; return; }
  const body = {
    report_id: CURRENT.id,
    variant: $('mVariant').value,
    detector: $('mDetector').value,
    ai_percent: $('mPercent').value,
    note: $('mNote').value || undefined,
  };
  $('recordBtn').disabled = true;
  try {
    const r = await fetch(api + '/measure', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'mesure refusée');
    CURRENT.external_measurements = [...(CURRENT.external_measurements || []), d.measurement];
    renderMeasurements(CURRENT);
    $('mPercent').value = ''; $('mNote').value = '';
    $('measureStatus').textContent = 'Mesure consignée (' + d.measurement_count + ' pour cet essai).';
    await load();
  } catch (e) {
    $('measureStatus').textContent = e.message;
  } finally {
    $('recordBtn').disabled = false;
  }
});

updateSourceMode();
load().catch(e => { $('history').innerHTML = '<p class="empty">' + esc(e.message) + '</p>'; });
