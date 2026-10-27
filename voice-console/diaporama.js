(function(){
  const $ = id => document.getElementById(id);
  const select = $('courseSelect'), summary = $('courseSummary'), generateButton = $('generateButton');
  const renderStatus = $('renderStatus'), renderStatusText = $('renderStatusText');
  const libraryList = $('libraryList'), libraryCount = $('libraryCount'), catalogStatus = $('catalogStatus');
  let catalog = [];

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
      const response = await fetch('/api/diaporama', {cache:'no-store'});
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

  async function generate(){
    const courseId = select.value;
    if (!courseId) return;
    generateButton.disabled = true;
    renderStatus.hidden = false;
    renderStatusText.textContent = 'Génération en cours…';
    try {
      const response = await fetch('/api/diaporama', {
        method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ course_id: courseId })
      });
      const meta = await response.json();
      if (!response.ok) throw new Error(meta.error || `HTTP ${response.status}`);
      renderStatus.hidden = true;
      generateButton.disabled = false;
      loadAll();
    } catch (error) {
      renderStatusText.textContent = `Échec de la génération (${error.message}).`;
      generateButton.disabled = false;
    }
  }
  generateButton.addEventListener('click', generate);

  function renderLibrary(items){
    libraryCount.textContent = String(items.length);
    libraryList.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Aucun diaporama généré pour l’instant. Choisissez un cours à gauche pour commencer.';
      libraryList.append(empty);
      return;
    }
    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'capsule-card';
      const badge = `<span class="status-badge ready">prêt</span>`;
      const meta = [formatDate(item.created_at), item.slides ? `${item.slides} écrans` : '', item.bytes ? formatBytes(item.bytes) : ''].filter(Boolean).join(' · ');
      card.innerHTML = `
        <h3>${escapeHtml(item.title || item.course_id)} ${badge}</h3>
        <p class="meta">${escapeHtml(meta)}</p>
        <div class="actions">
          <a class="button ghost" target="_blank" rel="noopener" href="/api/diaporama/file?id=${encodeURIComponent(item.id)}">⧉ Ouvrir</a>
          <a class="button ghost" href="/api/diaporama/file?id=${encodeURIComponent(item.id)}&download=1">⭳ Télécharger le .html</a>
          <button class="button danger" type="button" data-remove="${escapeHtml(item.id)}">Supprimer</button>
        </div>`;
      libraryList.append(card);
    }
    libraryList.querySelectorAll('[data-remove]').forEach(button => {
      button.addEventListener('click', async () => {
        if (!confirm('Supprimer ce diaporama ?')) return;
        await fetch(`/api/diaporama?id=${encodeURIComponent(button.dataset.remove)}`, {method:'DELETE'});
        loadAll();
      });
    });
  }
  function escapeHtml(value){
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }

  loadAll();
})();
