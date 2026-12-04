/* UI independiente de Lunr. No modifica la consulta ni #results. */
const panel = document.getElementById('ai-overview');
const input = panel?.closest('.search-content__inner-wrap')?.querySelector('input#search');
if (panel && input) init(panel, input);

function init(panel, input) {
  const pick = name => panel.querySelector(`.ai-overview__${name}`);
  const ui = Object.fromEntries(['status','progress','start','stop','layout','answer','sources','source-list','expand','note'].map(n => [n, pick(n)]));
  const title = panel.querySelector('h2');
  const minLength = Math.max(4, Number(panel.dataset.minLength) || 4);
  const debounce = Math.max(300, Number(panel.dataset.debounce) || 1200);
  const maxSources = Math.min(5, Math.max(1, Number(panel.dataset.maxSources) || 3));
  const limited = () => navigator.connection?.saveData || /(^|-)2g$|^3g$/.test(navigator.connection?.effectiveType || '') || (navigator.deviceMemory && navigator.deviceMemory <= 4) || matchMedia('(pointer: coarse)').matches;
  let permitted = panel.dataset.autoDownload === 'true' && !limited();
  let worker, timer, watchdog, revision = 0, active = 0, lastQuery = '', stopped = false, composing = false, visible = true;
  const cache = new Map();
  const overlay = panel.closest('.search-content');
  const isOpen = () => !overlay || overlay.classList.contains('is--visible');
  const normalNote = 'IA local · Sin enviar tu consulta a una API de IA. Verifica la respuesta en las fuentes.';
  const query = () => input.value.trim().replace(/\s+/g, ' ').slice(0, 400);
  const valid = q => (q.match(/[\p{L}\p{N}]/gu) || []).length >= minLength;

  function clearAnswer() {
    ui.layout.hidden = true; ui.sources.hidden = true;
    ui.layout.classList.remove('has-sources');
    ui.answer.textContent = ''; ui['source-list'].replaceChildren();
    ui.expand.hidden = true; ui.answer.classList.remove('is-collapsed');
    ui.expand.setAttribute('aria-expanded', 'false'); ui.expand.querySelector('span').textContent = 'Mostrar más';
  }
  function busy(on) {
    panel.classList.toggle('is-busy', on);
    ui.stop.hidden = !on;
    if (!on) ui.progress.hidden = true;
  }
  function cancel(terminate = false) {
    clearTimeout(timer); clearTimeout(watchdog); revision++; active = 0;
    if (worker) {
      if (terminate) { worker.terminate(); worker = undefined; }
      else worker.postMessage({ type: 'cancel', id: revision });
    }
    busy(false);
  }
  function state(message, showStart = false) {
    ui.status.textContent = message; ui.start.hidden = !showStart;
  }
  function reset() {
    clearAnswer(); panel.hidden = true; state('');
    title.textContent = 'Visión general creada por IA'; ui.note.textContent = normalNote;
  }
  function safeUrl(url) {
    try { const u = new URL(url, location.href); return u.origin === location.origin && /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
  }
  function render(data) {
    busy(false); clearAnswer(); state('');
    if (data.kind === 'none') {
      title.textContent = 'Visión general creada por IA';
      state('No encontré información suficientemente relacionada en las publicaciones del blog.');
      return;
    }
    title.textContent = data.kind === 'generated' ? 'Visión general creada por IA' : 'Fragmentos relacionados del blog';
    if (data.kind !== 'generated') state(data.message || 'No se pudo generar una respuesta. Se muestran fragmentos originales.');
    ui.note.textContent = data.kind === 'generated' ? normalNote : 'Fragmentos del contenido original; no constituyen una respuesta generada.';
    ui.answer.textContent = data.answer;
    for (const [i, source] of (data.sources || []).entries()) {
      const url = safeUrl(source.url); if (!url) continue;
      const link = document.createElement('a'); link.href = url; link.className = 'ai-overview__source';
      for (const [cls, text] of [['domain', `[${i+1}] ${location.hostname}`], ['title', source.title], ['excerpt', source.excerpt.length > 165 ? source.excerpt.slice(0, 162).trimEnd() + '…' : source.excerpt]]) {
        const span = document.createElement('span'); span.className = `ai-overview__source-${cls}`; span.textContent = text; link.append(span);
      }
      ui['source-list'].append(link);
    }
    ui.sources.hidden = !ui['source-list'].children.length;
    ui.layout.classList.toggle('has-sources', !ui.sources.hidden);
    ui.layout.hidden = false;
    requestAnimationFrame(updateExpand);
  }
  function updateExpand() {
    if (ui.layout.hidden || panel.hidden || !isOpen()) return;
    if (ui.expand.getAttribute('aria-expanded') === 'true') return;
    ui.answer.classList.add('is-collapsed');
    const overflow = ui.answer.scrollHeight > ui.answer.clientHeight + 2;
    ui.expand.hidden = !overflow;
    if (!overflow) ui.answer.classList.remove('is-collapsed');
  }
  function fail(message) {
    cancel(true); clearAnswer(); state(message, true);
  }
  function ensureWorker() {
    if (worker) return;
    worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({data}) => {
      if (data.id !== active || !active || !isOpen()) return;
      if (data.type === 'status') {
        state(data.message);
        ui.progress.hidden = !data.download;
        if (data.download) {
          if (Number.isFinite(data.progress)) ui.progress.value = Math.max(0, Math.min(100, data.progress));
          else ui.progress.removeAttribute('value');
        }
      } else if (data.type === 'result') {
        clearTimeout(watchdog); active = 0;
        if (data.kind === 'generated' || data.kind === 'none') {
          cache.set(lastQuery, data); if (cache.size > 20) cache.delete(cache.keys().next().value);
        }
        render(data);
      } else if (data.type === 'error') fail('No se pudo ejecutar la IA local. Puedes reintentar; los resultados normales siguen disponibles.');
    };
    worker.onerror = e => { e.preventDefault(); if (active) fail('La IA local no está disponible en este navegador. Puedes reintentar.'); };
    worker.onmessageerror = () => { if (active) fail('No se pudo comunicar con la IA local. Puedes reintentar.'); };
  }
  function run(q) {
    if (!isOpen() || q !== query() || !valid(q) || stopped) return;
    if (cache.has(q)) { render(cache.get(q)); return; }
    if (!permitted) {
      state('La IA se ejecuta en tu dispositivo. La primera descarga puede superar los 600 MB; actívala si deseas continuar.', true); return;
    }
    if (!Array.isArray(window.store) || !window.store.some(d => d?.ai_source && d.excerpt)) { state('No hay publicaciones disponibles para la IA.'); return; }
    if (!('Worker' in window)) { state('Este navegador no admite la IA local.'); return; }
    try {
      ensureWorker(); active = ++revision;
      busy(true); state('Preparando IA local… La primera descarga puede superar los 600 MB.');
      worker.postMessage({type:'search', id:active, query:q, maxSources, documents:window.store.filter(d => d?.ai_source && d.excerpt).map(d => ({title:d.title, text:d.excerpt, url:d.url}))});
      watchdog = setTimeout(() => fail('La IA tardó demasiado. Puedes reintentar o continuar con la búsqueda normal.'), 600000);
    } catch { fail('No se pudo iniciar la IA local. Puedes reintentar.'); }
  }
  function schedule(force = false) {
    if (composing || !isOpen()) return;
    const q = query();
    if (!force && q === lastQuery) return;
    cancel(); lastQuery = q; stopped = false; reset();
    if (!valid(q)) return;
    panel.hidden = false;
    if (!permitted) { run(q); return; }
    state('Preparando visión general…'); timer = setTimeout(() => run(q), force ? 0 : debounce);
  }
  input.addEventListener('input', () => schedule());
  input.addEventListener('keyup', () => schedule());
  input.addEventListener('compositionstart', () => { composing = true; cancel(); });
  input.addEventListener('compositionend', () => { composing = false; schedule(true); });
  ui.start.addEventListener('click', () => { permitted = true; schedule(true); });
  ui.stop.addEventListener('click', () => { cancel(true); stopped = true; state('IA detenida. Puedes reactivarla cuando quieras.', true); });
  ui.expand.addEventListener('click', () => {
    const expanded = ui.expand.getAttribute('aria-expanded') === 'true';
    ui.expand.setAttribute('aria-expanded', String(!expanded));
    ui.answer.classList.toggle('is-collapsed', expanded);
    ui.expand.querySelector('span').textContent = expanded ? 'Mostrar más' : 'Mostrar menos';
  });
  window.addEventListener('resize', updateExpand);
  if (overlay) {
    visible = isOpen();
    new MutationObserver(() => {
      const open = isOpen(); if (open === visible) return; visible = open;
      if (!open) { cancel(); lastQuery = ''; reset(); }
      else schedule(true);
    }).observe(overlay, {attributes:true, attributeFilter:['class']});
  }
  window.addEventListener('pagehide', () => cancel(true));
  window.addEventListener('pageshow', e => { if (e.persisted && isOpen()) schedule(true); });
  if (isOpen()) schedule(true);
}
