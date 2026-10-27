(function(){
  const $ = id => document.getElementById(id);
  const select = $('courseSelect'), durationSelect = $('durationSelect'), summary = $('courseSummary'), generateButton = $('generateButton');
  const requestMode = $('requestMode'), courseFields = $('courseFields'), customFields = $('customFields'), customPrompt = $('customPrompt');
  const styleSelect = $('styleSelect'), orientationSelect = $('orientationSelect'), subtitlesToggle = $('subtitlesToggle'), styleHint = $('styleHint');
  const renderStatus = $('renderStatus'), renderStatusText = $('renderStatusText');
  const libraryList = $('libraryList'), libraryCount = $('libraryCount'), catalogStatus = $('catalogStatus');
  let catalog = [], pollTimer = null;

  function statusLabel(status){
    return {RENDERING:'en cours', READY:'prête', FAILED:'échouée'}[status] || status;
  }
  function statusClass(status){
    return {RENDERING:'rendering', READY:'ready', FAILED:'failed'}[status] || '';
  }
  function formatBytes(bytes){
    if (!bytes) return '';
    const mb = bytes / (1024*1024);
    return mb >= 1 ? `${mb.toFixed(1)} Mo` : `${Math.round(bytes/1024)} Ko`;
  }
  function formatDate(iso){
    try { return new Date(iso).toLocaleString('fr-FR', {dateStyle:'medium', timeStyle:'short'}); }
    catch { return iso || ''; }
  }

  async function loadAll(){
    catalogStatus.textContent = 'Chargement…';
    try {
      const response = await fetch('/api/capsules-pixel', {cache:'no-store'});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      catalog = data.catalog?.items || [];
      renderCourseSelect();
      renderLibrary(data.items || []);
      catalogStatus.textContent = `${catalog.length} cours`;
    } catch (error) {
      catalogStatus.textContent = 'indisponible';
      summary.textContent = `Catalogue injoignable (${error.message}). Vérifiez que la passerelle AIOS tourne sur ce PC.`;
    }
  }

  function renderCourseSelect(){
    select.innerHTML = '';
    if (!catalog.length) {
      const option = document.createElement('option');
      option.textContent = 'Aucun cours disponible pour le moment';
      select.append(option);
      generateButton.disabled = true;
      return;
    }
    for (const course of catalog) {
      const option = document.createElement('option');
      option.value = course.id;
      option.textContent = course.title;
      select.append(option);
    }
    generateButton.disabled = false;
    updateSummary();
  }
  function updateSummary(){
    const course = catalog.find(item => item.id === select.value);
    summary.textContent = course ? course.summary : '';
  }
  select.addEventListener('change', updateSummary);
  const styleHints = {
    whiteboard:'Explication animée V2 : dessin progressif, schémas sémantiques et vraie composition portrait ou paysage.',
    pixel:'Prototype pixel : conservé pour expérimentation, sans promesse de qualité BitWonder.',
    cartoon:'Dessin animé éditorial : personnages expressifs, situations concrètes et narration vivante.',
    documentary:'Illustration documentaire : composition sobre, schémas visuels et ambiance universitaire.',
    motion:'Motion scientifique V2 : mécanismes, cartes conceptuelles, chiffres sourcés et chronologies animées.',
    watercolor:'Aquarelle : carnet de recherche sensible, textures papier et atmosphère réflexive.'
  };
  function updateComposer(){
    const custom = requestMode.value === 'custom';
    courseFields.hidden = custom;
    customFields.hidden = !custom;
    generateButton.disabled = custom ? customPrompt.value.trim().length < 12 : !select.value;
  }
  requestMode.addEventListener('change', updateComposer);
  customPrompt.addEventListener('input', updateComposer);
  styleSelect.addEventListener('change', ()=>{ styleHint.textContent = styleHints[styleSelect.value] || ''; });

  async function generate(){
    const isCustom = requestMode.value === 'custom';
    const courseId = isCustom ? '' : select.value;
    const prompt = isCustom ? customPrompt.value.trim() : '';
    if ((!isCustom && !courseId) || (isCustom && prompt.length < 12)) return;
    generateButton.disabled = true;
    renderStatus.hidden = false;
    renderStatusText.textContent = 'Génération en cours (voix puis montage) — comptez une à quelques minutes selon le nombre d’étapes.';
    try {
      const response = await fetch('/api/capsules-pixel', {
        method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({
          course_id: courseId, prompt, duration:durationSelect.value, style:styleSelect.value,
          orientation:orientationSelect.value, subtitles:subtitlesToggle.checked
        })
      });
      const meta = await response.json();
      if (!response.ok) throw new Error(meta.error || `HTTP ${response.status}`);
      pollStatus(meta.id);
    } catch (error) {
      renderStatusText.textContent = `Échec du lancement (${error.message}).`;
      generateButton.disabled = false;
    }
  }
  generateButton.addEventListener('click', generate);

  function pollStatus(id){
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      try {
        const response = await fetch(`/api/capsules-pixel/status?id=${encodeURIComponent(id)}`, {cache:'no-store'});
        const meta = await response.json();
        if (!response.ok) throw new Error(meta.error || `HTTP ${response.status}`);
        if (meta.status === 'READY') {
          clearInterval(pollTimer); pollTimer = null;
          renderStatus.hidden = true; generateButton.disabled = false;
          loadAll();
        } else if (meta.status === 'FAILED') {
          clearInterval(pollTimer); pollTimer = null;
          renderStatusText.textContent = `Échec de la génération (${meta.error || 'raison inconnue'}).`;
          generateButton.disabled = false;
        } else {
          const pct = Number(meta.progress_percent || 0);
          const phase = meta.phase === 'ASSEMBLY' ? 'assemblage final' : meta.phase === 'VIDEO_RENDER' ? `rendu ${meta.completed_steps || 0}/${meta.total_steps || '?'}` : 'préparation du TD';
          renderStatusText.textContent = `Génération en cours · ${phase}${pct ? ` · ${pct} %` : ''}.`;
        }
      } catch (error) {
        renderStatusText.textContent = `Suivi interrompu (${error.message}).`;
      }
    }, 2500);
  }

  function renderLibrary(items){
    libraryCount.textContent = String(items.length);
    libraryList.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Aucune capsule générée pour l’instant. Choisissez un cours à gauche pour commencer.';
      libraryList.append(empty);
      return;
    }
    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'capsule-card';
      const badge = `<span class="status-badge ${statusClass(item.status)}">${statusLabel(item.status)}</span>`;
      const meta = [formatDate(item.created_at), item.target_duration_minutes ? `${item.target_duration_minutes} min cible` : '', item.actual_duration_minutes ? `${item.actual_duration_minutes} min réelles` : '', item.style_label || item.style, item.orientation === 'horizontal' ? '16:9' : '9:16', item.subtitles ? 'sous-titrée' : '', item.bytes ? formatBytes(item.bytes) : '', item.steps ? `${item.steps} séquences` : '', item.ai_mode ? `${item.ai_used_steps || 0} visuels IA` : 'rendu local'].filter(Boolean).join(' · ');
      card.innerHTML = `
        <h3>${escapeHtml(item.title || item.course_id)} ${badge}</h3>
        <p class="meta">${escapeHtml(meta)}</p>
        ${item.status === 'READY' ? `<video controls preload="none" src="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=video"></video>` : ''}
        <div class="actions">
          ${item.status === 'READY' ? `<a class="button ghost" href="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=video&download=1">⭳ Télécharger le .mp4</a>` : ''}
          ${item.status === 'READY' ? `<a class="button ghost" href="/api/capsules-pixel/file?id=${encodeURIComponent(item.id)}&kind=fiche&download=1">▤ Télécharger la fiche TD</a>` : ''}
          <button class="button danger" type="button" data-remove="${escapeHtml(item.id)}">Supprimer</button>
        </div>`;
      libraryList.append(card);
    }
    libraryList.querySelectorAll('[data-remove]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Supprimer cette capsule ?')) return;
        await fetch(`/api/capsules-pixel?id=${encodeURIComponent(button.dataset.remove)}`, {method:'DELETE'});
        loadAll();
      });
    });
  }
  function escapeHtml(value){
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }

  updateComposer();
  loadAll();
})();


