/* Analítica editorial de Dylan Meca. Sin dependencias ni servidor propio. */
(() => {
  'use strict';

  const root = document.querySelector('section[data-article-analytics]');
  const body = root && root.querySelector('[data-article-body]');
  if (!root || !body || root.dataset.analyticsInitialized) return;
  if (!/^G-[A-Z0-9]+$/i.test(root.dataset.gaId || '')) return;
  root.dataset.analyticsInitialized = 'true';

  const PREFIX = 'dm_article_analytics_v1:';
  const CONSENT_KEY = PREFIX + 'consent';
  const VISIT_PREFIX = PREFIX + 'visit:';
  const MAX_VISITS = 8;
  const MAX_QUEUE = 500;
  const MAX_LOCAL_SIZE = 1800000; // caracteres, margen para cuotas de almacenamiento.
  const number = (value, fallback, min, max) => {
    const n = Number(value);
    return value !== '' && value != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const settings = {
    wpm: number(root.dataset.wordsPerMinute, 200, 60, 600),
    heartbeat: number(root.dataset.heartbeat, 15, 5, 60) * 1000,
    idle: number(root.dataset.idle, 90, 15, 600) * 1000,
    maxEvents: number(root.dataset.maxEvents, 1000, 100, 3000),
    debug: root.dataset.debug === 'true',
    gaId: root.dataset.gaId
  };
  const TIME_STEP = 500;
  const PROGRESS = [25, 50, 75, 90, 100];
  const EXCLUDED = 'script,style,noscript,template,form,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-article-analytics-ignore],.page__comments,.search-content,iframe,svg,math,mjx-container,.header-link,.copy-code-button,.clipboard-copy-button,.rouge-gutter,.lineno';
  const BLOCK = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,td,th,figcaption,pre';
  const SENSITIVE = 'form,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-article-analytics-ignore],iframe';
  const round = value => Math.round(value * 10) / 10;
  const pct = value => Math.max(0, Math.min(100, Math.round(value)));
  const unit = value => Math.max(0, Math.min(1, value));
  // Modelo heurístico, no seguimiento ocular. La interacción confirma atención,
  // pero nunca crea palabras leídas sin tiempo y exposición suficientes.
  const READING_WEIGHTS = Object.freeze({time: .40, coverage: .25, scroll: .15,
    reread: .10, selection: .07, click: .03});
  const now = () => performance.now();

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  const articleKey = root.dataset.articleId || root.dataset.articleUrl || 'post';
  // El identificador parte de metadatos de Jekyll; nunca de la query o el hash del visitante.
  const articleId = articleKey.length <= 100 ? articleKey : articleKey.slice(0, 89) + '-' + hash(articleKey);
  const canonical = new URL(root.dataset.articleUrl || '/', location.origin);
  const pageLocation = location.origin + canonical.pathname;
  let pageReferrer = '';
  try { if (document.referrer) pageReferrer = new URL(document.referrer).origin; } catch (_) {}
  const clickArea = root.closest('.page__inner-wrap') || root;

  let storage = null;
  try { storage = window.sessionStorage; } catch (_) {}
  function read(key) {
    try { return storage ? storage.getItem(key) : null; } catch (_) { return null; }
  }
  function write(key, value) {
    try { if (!storage) return false; storage.setItem(key, value); return true; } catch (_) { return false; }
  }
  function remove(key) {
    try { if (storage) storage.removeItem(key); } catch (_) {}
  }
  function storedVisits() {
    const results = [];
    if (!storage) return results;
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key || !key.startsWith(VISIT_PREFIX)) continue;
        try {
          const raw = storage.getItem(key);
          const record = JSON.parse(raw);
          if (record && Array.isArray(record.pending) && Array.isArray(record.events)) {
            results.push({ key, raw, record });
          }
        } catch (_) {}
      }
    } catch (_) {}
    return results.sort((a, b) => (a.record.updated_at || 0) - (b.record.updated_at || 0));
  }
  function clearVisits() {
    if (!storage) return;
    try {
      const keys = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith(VISIT_PREFIX)) keys.push(key);
      }
      keys.forEach(remove);
    } catch (_) {}
  }

  function makeId() {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    if (window.crypto && typeof crypto.getRandomValues === 'function') {
      return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
    }
    return hash(String(Date.now()) + ':' + Math.random()) + '-' + hash(String(Math.random()));
  }

  let segmenter = null;
  try { if (Intl.Segmenter) segmenter = new Intl.Segmenter(document.documentElement.lang || 'es', {granularity: 'word'}); } catch (_) {}
  function words(text) {
    if (!text) return 0;
    if (segmenter) return Array.from(segmenter.segment(text)).filter(x => x.isWordLike).length;
    return (text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
  }

  let running = false;
  let suspended = false;
  let record = null;
  let blocks = [];
  let blockMap = new Map();
  let linkMap = new Map();
  let totalWords = 0;
  let version = '';
  let listeners = [];
  let timer = 0, selectionTimer = 0, scrollTimer = 0;
  let observer = null;
  let candidates = new Set();
  let startedAt = 0, lastTick = 0, lastActivity = 0, lastHeartbeat = 0;
  let lastScrollY = 0, lastScrollAt = 0, scrollSpeed = 0, scrollRun = null;
  let activeSeconds = 0, sentActiveSeconds = 0, maxScroll = 0;
  let currentBlock = null, lastBlock = null, paused = false, complete = false;
  let sentProgress = new Set(), sentReadingProgress = new Set();
  let previousSelection = '', lastFinal = false, hidden = false;
  let totals = {};
  // Contexto efímero para el buscador: nunca se guarda el texto seleccionado.
  let recentSelection = null, recentCopy = null, activeSearchSelectionKey = '';

  // Cada nodo de texto pertenece a un solo bloque: no se vuelven a contar listas
  // o citas que contengan párrafos. El código se mide como exposición, no como prosa.
  function indexContent() {
    blocks = []; blockMap = new Map(); linkMap = new Map(); totalWords = 0;
    const grouped = new Map();
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (!parent || parent.closest(EXCLUDED) || !node.nodeValue.trim()) continue;
      let el = parent.closest('pre') || parent.closest(BLOCK);
      if (!el || !body.contains(el)) el = parent.closest('div,section') || body;
      if (!body.contains(el)) el = body;
      if (!grouped.has(el)) grouped.set(el, []);
      grouped.get(el).push(node.nodeValue);
    }
    // Imágenes y bloques de código son también ubicaciones de interacción.
    body.querySelectorAll('pre,img').forEach(el => {
      if (!el.closest(EXCLUDED) && !grouped.has(el)) grouped.set(el, []);
    });
    const ordered = Array.from(grouped).sort((a, b) => {
      if (a[0] === b[0]) return 0;
      return a[0].compareDocumentPosition(b[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    let section = 's0', sectionIndex = 0, paragraphIndex = 0;
    const signature = [];
    ordered.forEach(([el, texts]) => {
      const tag = el.tagName.toLowerCase();
      const text = texts.join(' ');
      const kind = /^h[1-6]$/.test(tag) ? 'heading' : tag === 'pre' ? 'code' : tag === 'img' ? 'image' : 'text';
      if (kind === 'heading') section = 's' + (++sectionIndex);
      if (kind === 'text') paragraphIndex++;
      const count = kind === 'code' || kind === 'image' ? 0 : words(text);
      const index = blocks.length + 1;
      const b = {
        el, text: kind === 'text' || kind === 'heading' ? text : '', id: 'b' + index, section, paragraph: kind === 'text' ? paragraphIndex : 0, kind, count,
        seconds: 0, visible: 0, seen: new Array(12).fill(0), episode: 0, episodeEligible: false,
        views: 0, rereads: 0, lastAway: -Infinity, inView: false,
        sliceSeconds: new Array(12).fill(0), settledSeconds: 0,
        selectedFraction: 0, copiedFraction: 0, clicks: 0, linkClicks: 0,
        postedSeconds: 0, postedVisible: 0, postedCoverage: 0
      };
      blocks.push(b); blockMap.set(el, b); totalWords += count;
      signature.push(tag + ':' + hash(text));
    });
    clickArea.querySelectorAll('a[href]').forEach((a, i) => {
      if (!a.closest(EXCLUDED)) {
        linkMap.set(a, 'l' + (i + 1));
        // Detectar cambios en enlaces públicos sin enviar su URL completa.
        signature.push('link:' + i + ':' + hash(a.getAttribute('href') || ''));
      }
    });
    version = hash(signature.join('|'));
  }

  function blockFor(el) {
    while (el && body.contains(el)) {
      if (blockMap.has(el)) return blockMap.get(el);
      if (el === body) break;
      el = el.parentElement;
    }
    return null;
  }
  function blockFields(b) {
    return b ? {block_id: b.id, section_id: b.section, paragraph_index: b.paragraph, block_kind: b.kind} :
      {block_id: 'none', section_id: 'none', paragraph_index: 0, block_kind: 'none'};
  }
  function coverage(b) { return b.seen.reduce((a, x) => a + x, 0) / b.seen.length; }
  function readingEvidence(b) {
    if (!b.count) return {base: 0, confidence: 0, estimated: 0};
    const expected = b.count * 60 / settings.wpm;
    const sliceExpected = expected / b.seen.length;
    // Presupuesto por franja: detenerse siempre en la misma parte de un
    // párrafo largo no permite acreditar sus otras franjas ni repetir palabras.
    const base = b.seen.reduce((sum, seen, i) =>
      sum + Math.min(seen, unit(b.sliceSeconds[i] / sliceExpected)), 0) / b.seen.length;
    const time = unit(b.seconds / expected);
    const cov = unit(coverage(b));
    const scroll = unit(b.settledSeconds / expected);
    // Señales opcionales: no exigir que el visitante haga clic o seleccione.
    // Su influencia se satura y solo confirma exposición ya acreditada.
    const reread = Math.max(base, unit(b.rereads / 2));
    const selection = Math.max(base, unit(Math.max(.75 * b.selectedFraction, b.copiedFraction)));
    const click = Math.max(base, unit((b.clicks + 1.5 * b.linkClicks) / 4));
    const confidence = unit(READING_WEIGHTS.time * time + READING_WEIGHTS.coverage * cov +
      READING_WEIGHTS.scroll * scroll + READING_WEIGHTS.reread * reread +
      READING_WEIGHTS.selection * selection + READING_WEIGHTS.click * click);
    // Ajuste moderado (hasta 15% de descuento por incertidumbre). El tiempo
    // y la cobertura son límites duros; ni clics ni copiar pueden superarlos.
    return {base, confidence, estimated: b.count * base * (.85 + .15 * confidence)};
  }
  function estimated(b) { return readingEvidence(b).estimated; }
  function score(b) { return b.count ? pct(100 * estimated(b) / b.count) : 0; }
  function readWords() { return Math.min(totalWords, Math.round(blocks.reduce((sum, b) => sum + estimated(b), 0))); }
  function readingPct() {
    // Evitar redondear cada párrafo antes de ponderarlo por sus palabras.
    const n = blocks.reduce((sum, b) => sum + estimated(b), 0);
    return totalWords ? pct(100 * n / totalWords) : 0;
  }
  function summary() {
    const n = readWords();
    return {
      total_words: totalWords, estimated_words_read: n, reading_percentage: readingPct(),
      active_seconds: round(activeSeconds), max_scroll: maxScroll,
      total_clicks: totals.clicks, text_selections: totals.selections, text_copies: totals.copies,
      internal_links: totals.internalLinks, external_links: totals.externalLinks,
      reread_count: totals.rereads, tab_changes: totals.tabChanges,
      last_block_id: lastBlock ? lastBlock.id : 'none'
    };
  }
  function persist() {
    if (!record) return;
    record.updated_at = Date.now();
    record.summary = summary();
    record.blocks = blocks.map(b => ({
      block_id: b.id, section_id: b.section, paragraph_index: b.paragraph, kind: b.kind,
      word_count: b.count, active_seconds: round(b.seconds), visible_seconds: round(b.visible),
      coverage: pct(coverage(b) * 100), reading_score: score(b), views: b.views, rereads: b.rereads,
      estimated_words_read: round(estimated(b)), reading_confidence: pct(readingEvidence(b).confidence * 100),
      settled_seconds: round(b.settledSeconds), selection_coverage: pct(b.selectedFraction * 100),
      copy_coverage: pct(b.copiedFraction * 100), clicks: b.clicks, link_clicks: b.linkClicks
    }));
    const key = VISIT_PREFIX + record.visit_id;
    const raw = JSON.stringify(record);
    const others = storedVisits().filter(x => x.key !== key);
    let size = raw.length + others.reduce((sum, x) => sum + x.raw.length, 0);
    while (others.length >= MAX_VISITS || (size > MAX_LOCAL_SIZE && others.length)) {
      const old = others.shift();
      remove(old.key); size -= old.raw.length;
    }
    if (!write(key, raw) && storage) {
      // Si otros datos del origen consumieron la cuota, reducir solo nuestro historial.
      others.forEach(x => remove(x.key));
      if (!write(key, raw)) {
        const smaller = {...record, events: record.events.slice(-100), storage_truncated: true};
        write(key, JSON.stringify(smaller));
      }
    }
  }

  // Solo tres eventos salen del navegador. El historial completo sigue siendo
  // local y las sugerencias conservan acceso al contexto original.
  function analyticsEvent(ev) {
    if (!ev || !ev.params) return null;
    const p = ev.params;
    let params;
    if (ev.name === 'article_reading_summary') {
      if (typeof p.article_id !== 'string' || !p.article_id || !Number.isFinite(p.reading_percentage)) return null;
      params = {article_id: p.article_id, reading_percentage: pct(p.reading_percentage)};
    } else if (ev.name === 'search_suggestion_view' || ev.name === 'search_suggestion_click') {
      if (typeof p.suggestion_text !== 'string') return null;
      const text = p.suggestion_text.normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 90 || !/^[\p{L}\p{M}\p{N} -]+$/u.test(text) || /\d{4,}/.test(text)) return null;
      params = {suggestion_text: text};
    } else return null;
    // Metadatos estándar de GA4 ya saneados por el motor (no dimensiones nuevas).
    for (const key of ['page_location', 'page_referrer']) {
      if (typeof p[key] === 'string') params[key] = p[key];
    }
    return {name: ev.name, params};
  }

  // gtag no proporciona confirmación de recepción en Analytics. Se retira de
  // la cola al entregar el comando a la etiqueta, sin reintentos que lo dupliquen.
  function sendQueue(queue) {
    // También filtrar colas de instalaciones anteriores, incluso sin conexión.
    const allowed = queue.map(analyticsEvent).filter(Boolean);
    queue.splice(0, queue.length, ...allowed);
    if (!running || trackingBlocked() || navigator.onLine === false || typeof window.gtag !== 'function') return 0;
    let sent = 0;
    while (queue.length) {
      const ev = queue[0];
      try {
        window.gtag('event', ev.name, {...ev.params, send_to: settings.gaId, ...(settings.debug ? {debug_mode: true} : {})});
      } catch (_) { break; }
      queue.shift(); sent++;
    }
    return sent;
  }
  function flushOld() {
    if (!record) return;
    for (const row of storedVisits()) {
      if (row.record.visit_id === record.visit_id || row.record.ga_id !== settings.gaId) continue;
      sendQueue(row.record.pending);
      write(row.key, JSON.stringify(row.record));
    }
  }
  function emit(name, payload = {}, immediate = true) {
    if (!running || !record || suspended) return;
    const params = {
      article_id: articleId, content_version: version, reading_visit_id: record.visit_id,
      event_sequence: ++record.sequence, elapsed_seconds: round((now() - startedAt) / 1000),
      page_location: pageLocation, page_referrer: pageReferrer,
      ...payload
    };
    const ev = {name, params};
    record.events.push(ev);
    if (record.events.length > settings.maxEvents) {
      record.events.shift(); record.dropped_local++;
    }
    const outbound = analyticsEvent(ev);
    if (outbound) {
      record.pending.push(outbound);
      if (record.pending.length > MAX_QUEUE) {
        record.pending.shift(); record.dropped_pending++;
      }
    }
    if (immediate) {
      sendQueue(record.pending);
      persist();
    }
  }
  function flush() {
    if (!running || !record) return;
    sendQueue(record.pending); persist();
  }

  function viewport() {
    // No acreditar texto oculto bajo una cabecera fija o sticky.
    let top = 0;
    const head = document.querySelector('.masthead');
    if (head && ['fixed', 'sticky'].includes(getComputedStyle(head).position)) {
      const r = head.getBoundingClientRect();
      if (r.top <= 1) top = Math.max(0, Math.min(innerHeight, r.bottom));
    }
    return {top, bottom: innerHeight, height: Math.max(1, innerHeight - top)};
  }
  function contentVisible() {
    return !document.hidden && !suspended && !!body.getClientRects().length &&
      getComputedStyle(body).visibility !== 'hidden' &&
      !body.closest('.is--hidden,[hidden]') && !document.querySelector('.search-content.is--visible');
  }
  function relativeScroll(vp) {
    const rr = body.getBoundingClientRect();
    if (!rr.height || rr.bottom <= vp.top || rr.top >= vp.bottom) return null;
    return rr.bottom <= vp.bottom ? 100 : pct(100 * (vp.bottom - rr.top) / rr.height);
  }
  function progress(vp) {
    const val = relativeScroll(vp);
    if (val === null) return;
    maxScroll = Math.max(maxScroll, val);
    PROGRESS.forEach(p => {
      if (maxScroll >= p && !sentProgress.has(p)) {
        sentProgress.add(p); emit('article_progress', {scroll_depth: p}, false);
      }
    });
  }
  function readingsProgress() {
    const p = readingPct();
    PROGRESS.forEach(level => {
      if (p >= level && !sentReadingProgress.has(level)) {
        sentReadingProgress.add(level); emit('article_read_progress', {reading_percentage: level}, false);
      }
    });
    // "Completo" solo con alta cobertura y tiempo estimado; no equivale a leer todo.
    if (!complete && totalWords > 0 && p >= 90 && maxScroll >= 90) {
      complete = true; emit('article_complete', summary(), false);
    }
  }
  function observeBlocks() {
    if (observer) observer.disconnect();
    candidates = new Set(blocks);
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const b = blockMap.get(entry.target);
          if (b) {
            if (entry.isIntersecting) candidates.add(b);
            else candidates.delete(b);
          }
        }
      }, {threshold: 0});
      blocks.forEach(b => observer.observe(b.el));
    }
  }

  function tick(t = now()) {
    if (!running || suspended) return;
    const dt = Math.max(0, Math.min((t - lastTick) / 1000, 1));
    lastTick = t;
    if (!dt || !contentVisible()) return;
    const vp = viewport();
    progress(vp);
    const idle = t - lastActivity > settings.idle;
    if (idle !== paused) {
      paused = idle;
      emit(idle ? 'reading_pause' : 'reading_resume', {reason: 'inactivity'}, false);
    }
    const scrolling = t - lastScrollAt < 500;
    const fast = scrolling && scrollSpeed > 1000;
    // Usar el scroll como calidad de atención, no como palabras leídas.
    const stability = scrolling ? 1 - .65 * unit(scrollSpeed / 1000) : 1;
    const eligible = !idle && !fast && (document.hasFocus() || navigator.maxTouchPoints > 0);
    const visible = [];
    for (const b of candidates) {
      const r = b.el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= innerWidth) continue;
      const top = Math.max(vp.top, r.top), bottom = Math.min(vp.bottom, r.bottom);
      const overlap = Math.max(0, bottom - top);
      if (overlap < Math.min(15, r.height * .5) || getComputedStyle(b.el).visibility === 'hidden') continue;
      // Ponderar área visible y cercanía al centro, sin contar dos veces el tiempo.
      const centerDistance = Math.abs((top + bottom) / 2 - (vp.top + vp.bottom) / 2) / vp.height;
      const weight = overlap * Math.max(.25, 1 - 1.4 * centerDistance);
      visible.push({b, r, top, bottom, weight});
    }
    const visibleSet = new Set(visible.map(x => x.b));
    for (const b of blocks) {
      if (b.inView && !visibleSet.has(b)) {
        b.inView = false; b.lastAway = t; b.episode = 0; b.episodeEligible = false;
      }
    }
    currentBlock = null;
    if (visible.length) {
      const reading = visible.filter(x => x.b.count > 0);
      const ranked = reading.length ? reading : visible;
      currentBlock = ranked.reduce((best, x) => x.weight > best.weight ? x : best).b;
      lastBlock = currentBlock;
    }
    if (!eligible || !visible.length) return;
    activeSeconds += dt;
    // Presupuesto temporal compartido entre texto, código e imágenes visibles.
    const weightSum = visible.reduce((a, x) => a + x.weight, 0);
    for (const {b, r, top, bottom, weight} of visible) {
      if (!b.inView) {
        b.inView = true; b.episode = 0;
        b.episodeEligible = b.views === 0 || (t - b.lastAway >= 3000 && b.seconds >= 1);
      }
      b.visible += dt;
      const share = dt * weight / weightSum;
      b.seconds += share;
      b.settledSeconds += share * stability;
      b.episode += dt;
      const fractions = b.seen.map((_, i) => {
        const a = r.top + r.height * i / b.seen.length;
        const z = r.top + r.height * (i + 1) / b.seen.length;
        return unit(Math.max(0, Math.min(bottom, z) - Math.max(top, a)) / Math.max(.01, z - a));
      });
      const sumFractions = fractions.reduce((sum, x) => sum + x, 0);
      for (let i = 0; i < b.seen.length; i++) {
        b.seen[i] = Math.max(b.seen[i], fractions[i]);
        if (sumFractions > 0) b.sliceSeconds[i] += share * fractions[i] / sumFractions;
      }
      if (b.episodeEligible && b.episode >= (b.views ? 2 : 1)) {
        b.episodeEligible = false; b.views++;
        if (b.views === 1) {
          emit('paragraph_view', {...blockFields(b), word_count: b.count}, false);
        } else {
          b.rereads++; totals.rereads++;
          emit('paragraph_reread', {...blockFields(b), reread_count: b.rereads}, false);
        }
      }
    }
    readingsProgress();
  }

  function blockUpdates(force = false) {
    for (const b of blocks) {
      if (b.count === 0 && b.visible === 0) continue;
      const elapsed = b.seconds - b.postedSeconds;
      const deltaVisible = b.visible - b.postedVisible;
      const cov = pct(coverage(b) * 100);
      if (elapsed < (force ? .05 : .25) && deltaVisible < (force ? .05 : .5) && cov === b.postedCoverage) continue;
      if (b.visible === 0) continue;
      emit('article_section_read', {
        ...blockFields(b), word_count: b.count, active_seconds: round(b.seconds),
        delta_active_seconds: round(elapsed), visible_seconds: round(b.visible),
        coverage_percentage: cov, reading_score: score(b), estimated_words_read: Math.round(estimated(b)),
        reread_count: b.rereads, view_count: b.views
      }, false);
      b.postedSeconds = b.seconds; b.postedVisible = b.visible; b.postedCoverage = cov;
    }
  }
  function checkpoint(reason, force = false) {
    if (!running || suspended) return;
    blockUpdates(force);
    const delta = activeSeconds - sentActiveSeconds;
    emit('article_reading_time', {...summary(), delta_active_seconds: round(delta), reason}, false);
    sentActiveSeconds = activeSeconds;
    lastHeartbeat = now();
    flush();
  }

  function on(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    listeners.push(() => target.removeEventListener(type, fn, options));
  }
  function noteActivity(e) {
    if (e && !e.isTrusted) return;
    if (running && !document.hidden && !suspended) lastActivity = now();
  }
  function point(value, start, size) { return pct(size > 0 ? 100 * (value - start) / size : 0); }
  function eventElement(e) {
    return e.target instanceof Element ? e.target : e.target && e.target.parentElement;
  }
  function linkFields(a) {
    const data = {link_id: linkMap.get(a) || 'dynamic', link_type: 'other', link_domain: ''};
    try {
      const u = new URL(a.getAttribute('href'), location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        data.link_type = u.origin === location.origin ? 'internal' : 'external';
        data.link_domain = u.hostname.slice(0, 100);
        if (u.origin === location.origin && u.pathname === location.pathname && u.hash) {
          data.link_type = 'anchor';
          let target = null;
          try { target = document.getElementById(decodeURIComponent(u.hash.slice(1))); } catch (_) {}
          const b = target && blockFor(target);
          if (b) data.target_block_id = b.id;
        }
      }
    } catch (_) {}
    return data;
  }
  function captureClick(e) {
    if (!running || suspended || !e.isTrusted || (e.type === 'auxclick' && e.button !== 1)) return;
    const el = eventElement(e);
    if (!el || el.closest(SENSITIVE) || !clickArea.contains(el)) return;
    noteActivity(e);
    const link = el.closest('a[href]');
    const b = blockFor(el);
    const region = body.contains(el) ? 'body' : root.contains(el) ? 'toc' : el.closest('header') ? 'header' : 'post_meta';
    const kind = link ? 'link' : el.closest('button,[role="button"]') ? 'button' :
      el.closest('img,picture') ? 'image' : el.closest('h1,h2,h3,h4,h5,h6') ? 'heading' : b ? b.kind : 'space';
    const hasPoint = e.detail > 0 || e.type === 'auxclick';
    const coords = {};
    if (hasPoint) {
      const rect = (body.contains(el) ? body : clickArea).getBoundingClientRect();
      coords.click_x = point(e.clientX, rect.left, rect.width);
      coords.click_y = point(e.clientY, rect.top, rect.height);
      if (b) {
        const br = b.el.getBoundingClientRect();
        coords.block_x = point(e.clientX, br.left, br.width);
        coords.block_y = point(e.clientY, br.top, br.height);
      }
    }
    const details = link ? linkFields(link) : {};
    // Solo las pulsaciones sobre texto del artículo aportan evidencia; las
    // de navegación, buscador o metadatos quedan fuera de este modelo.
    if (b && b.count > 0 && region === 'body' && contentVisible()) {
      if (link) b.linkClicks++;
      else b.clicks++;
    }
    totals.clicks++;
    emit('article_click', {
      ...blockFields(b), ...coords, region, element_kind: kind, scroll_depth: maxScroll,
      interaction_type: !hasPoint ? 'keyboard_activation' : e.type === 'auxclick' ? 'middle' :
        e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'pointer',
      ...(link ? {link_id: details.link_id} : {})
    }, false);
    if (link) {
      if (['internal', 'anchor'].includes(details.link_type)) totals.internalLinks++;
      if (details.link_type === 'external') totals.externalLinks++;
      emit('article_link_click', {...blockFields(b), ...details, region, scroll_depth: maxScroll}, false);
    }
    // El botón de copiar código del tema usa Clipboard API y puede no disparar
    // el evento nativo copy. Solo se registra la pulsación como solicitud.
    if (el.closest('.copy-code-button,.copy-code,.clipboard-copy-button')) {
      emit('article_copy_button', {...blockFields(b), region}, false);
    }
    flush();
  }

  function selectedInfo(includeLocalText = false) {
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return null;
    // No guardar texto, selector CSS, HTML ni contenido fuera de la publicación.
    const range = selection.getRangeAt(0);
    const elem = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    const start = elem(range.startContainer), end = elem(range.endContainer);
    if (!start || !end || !body.contains(start) || !body.contains(end) ||
        start.closest(SENSITIVE) || end.closest(SENSITIVE)) return null;
    const fragment = range.cloneContents();
    if (fragment.querySelector(SENSITIVE)) return null;
    fragment.querySelectorAll(EXCLUDED).forEach(x => x.remove());
    const text = fragment.textContent;
    if (!text || !text.trim()) return null;
    const intersects = block => {
      try { return range.intersectsNode(block.el); } catch (_) { return false; }
    };
    const inside = blocks.filter(intersects);
    const b = blockFor(start) || inside[0], last = blockFor(end) || inside[inside.length - 1];
    const offset = (block, node, pos) => {
      if (!block || !block.el.contains(node)) return 0;
      try {
        const r = document.createRange(); r.selectNodeContents(block.el); r.setEnd(node, pos);
        return r.toString().length;
      } catch (_) { return 0; }
    };
    return {
      ...blockFields(b), end_block_id: last ? last.id : 'none', selected_words: words(text),
      selected_chars: text.length, selection_start: offset(b, range.startContainer, range.startOffset),
      selection_end: offset(last, range.endContainer, range.endOffset),
      ...(includeLocalText ? {localText: text.slice(0, 600)} : {})
    };
  }
  function selectionEvidence(data, isCopy) {
    if (!contentVisible() || !data || !data.selected_words) return;
    const first = blocks.findIndex(b => b.id === data.block_id);
    const last = blocks.findIndex(b => b.id === data.end_block_id);
    if (first < 0 || last < first) return;
    const affected = blocks.slice(first, last + 1).filter(b => b.count > 0);
    const count = affected.reduce((sum, b) => sum + b.count, 0);
    if (!count) return;
    // Selecciones extensas/repetidas no acumulan crédito de lectura. Solo
    // se conserva la mayor fracción estimada de texto interactuado.
    const fraction = unit(data.selected_words / count);
    for (const b of affected) {
      if (isCopy) b.copiedFraction = Math.max(b.copiedFraction, fraction);
      else b.selectedFraction = Math.max(b.selectedFraction, fraction);
    }
  }
  function captureSelection(immediate = true) {
    if (!running || suspended) return;
    const data = selectedInfo();
    if (!data) { previousSelection = ''; return; }
    const key = [data.block_id, data.end_block_id, data.selection_start, data.selection_end, data.selected_chars].join(':');
    if (key === previousSelection) return;
    previousSelection = key;
    lastActivity = now();
    totals.selections++;
    selectionEvidence(data, false);
    emit('article_text_select', data, immediate);
  }
  function selectionChanged() {
    rememberSearchSelection(false);
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => captureSelection(), 250);
  }
  function copied(e) {
    if (!running || suspended || !e.isTrusted) return;
    const data = selectedInfo();
    if (!data) return;
    rememberSearchSelection(true);
    captureSelection(false);
    noteActivity(e); totals.copies++;
    selectionEvidence(data, true);
    emit('article_text_copy', data);
  }

  function finishScroll(immediate = true) {
    clearTimeout(scrollTimer);
    const run = scrollRun; scrollRun = null;
    if (!run || run.distance < 8 || !running || suspended) return;
    emit(run.direction > 0 ? 'article_scroll_down' : 'article_scroll_up', {
      scroll_distance: Math.round(run.distance), scroll_speed: Math.round(run.distance / Math.max(.1, (run.end - run.start) / 1000)),
      scroll_depth: maxScroll, ...blockFields(lastBlock)
    }, immediate);
  }
  function scrolled(e) {
    if (!running || suspended || !contentVisible()) return;
    const t = now(), y = window.scrollY, delta = y - lastScrollY;
    scrollSpeed = Math.abs(delta) / Math.max(.016, (t - lastScrollAt) / 1000);
    const prev = lastScrollAt;
    lastScrollAt = t; lastScrollY = y;
    if (!delta) return;
    noteActivity(e);
    const rr = body.getBoundingClientRect();
    // Solo desplazamientos dentro del artículo o que cruzan su límite.
    if (rr.bottom <= 0 && rr.bottom + delta <= 0 || rr.top >= innerHeight && rr.top + delta >= innerHeight) return;
    progress(viewport());
    const direction = Math.sign(delta);
    if (scrollRun && scrollRun.direction !== direction) finishScroll(false);
    if (!scrollRun) scrollRun = {direction, distance: 0, start: Math.max(prev, t - 250), end: t};
    scrollRun.distance += Math.abs(delta); scrollRun.end = t;
    clearTimeout(scrollTimer);
    if (scrollRun.distance >= Math.max(100, innerHeight * .35)) finishScroll();
    else scrollTimer = setTimeout(() => finishScroll(), 250);
  }

  function visibility() {
    if (!running || suspended) return;
    if (document.hidden && !hidden) {
      hidden = true;
      clearTimeout(selectionTimer); captureSelection(false); finishScroll(false);
      totals.tabChanges++; emit('article_tab_hidden', {reason: 'visibility'}, false);
      checkpoint('hidden', true);
    } else if (!document.hidden && hidden) {
      hidden = false; lastTick = lastActivity = now();
      lastScrollY = scrollY; lastScrollAt = now();
      emit('article_tab_return', {reason: 'visibility'});
    }
  }
  function pagehide(e) {
    if (!running || suspended || lastFinal) return;
    // Cada salida (incluida bfcache) cierra una visita de lectura. Ocultar la
    // pestaña solo guarda estado: no debe crear resúmenes parciales duplicados.
    clearTimeout(selectionTimer); captureSelection(false); finishScroll(false);
    tick(); checkpoint(e.persisted ? 'bfcache' : 'pagehide', true);
    emit(e.persisted ? 'article_suspend' : 'article_exit', {...summary(), reason: e.persisted ? 'bfcache' : 'pagehide'});
    emit('article_reading_summary', {reading_percentage: readingPct()});
    lastFinal = true;
    suspended = true;
    clearInterval(timer);
    if (observer) observer.disconnect();
  }
  function pageshow(e) {
    if (!running || !e.persisted || !suspended || !lastFinal) return;
    // Volver mediante Atrás/Adelante es otra visita, sin duplicar el resumen
    // anterior. Conservar las señales recientes del buscador en memoria.
    if (trackingBlocked()) { stop(); return; }
    const selection = recentSelection, copy = recentCopy, selectionKey = activeSearchSelectionKey;
    const lastId = lastBlock && lastBlock.id;
    clearInterval(timer); clearTimeout(selectionTimer); clearTimeout(scrollTimer);
    listeners.forEach(off => off()); listeners = [];
    running = false;
    start();
    recentSelection = selection; recentCopy = copy; activeSearchSelectionKey = selectionKey;
    lastBlock = blocks.find(b => b.id === lastId) || null;
    emit('article_resume', {reason: 'bfcache'});
  }
  function loop() {
    if (!running || suspended) return;
    tick();
    if (now() - lastHeartbeat >= settings.heartbeat && !document.hidden) checkpoint('periodic');
  }

  function start() {
    if (running || trackingBlocked()) return;
    indexContent();
    running = true; suspended = false; hidden = document.hidden; lastFinal = false;
    activeSeconds = 0; sentActiveSeconds = 0; maxScroll = 0; previousSelection = '';
    currentBlock = null; lastBlock = null; complete = false; paused = false;
    recentSelection = recentCopy = null; activeSearchSelectionKey = '';
    sentProgress = new Set(); sentReadingProgress = new Set();
    startedAt = lastTick = lastActivity = lastHeartbeat = now();
    lastScrollY = scrollY; lastScrollAt = now(); scrollSpeed = 0; scrollRun = null;
    totals = {clicks: 0, selections: 0, copies: 0, internalLinks: 0, externalLinks: 0, rereads: 0, tabChanges: 0};
    record = {
      visit_id: makeId(), article_id: articleId, content_version: version, ga_id: settings.gaId,
      started_at: Date.now(), updated_at: Date.now(), sequence: 0,
      pending: [], events: [], dropped_local: 0, dropped_pending: 0, summary: {}, blocks: []
    };
    flushOld();
    observeBlocks();
    on(clickArea, 'click', captureClick, true);
    on(clickArea, 'auxclick', captureClick, true);
    on(document, 'selectionchange', selectionChanged);
    on(document, 'copy', copied, true);
    on(window, 'scroll', scrolled, {passive: true});
    // Señales de actividad solamente: nunca grabar movimientos ni teclas.
    on(clickArea, 'pointerdown', noteActivity, {passive: true});
    on(clickArea, 'pointermove', noteActivity, {passive: true});
    on(window, 'focus', noteActivity);
    on(document, 'visibilitychange', visibility);
    on(window, 'pagehide', pagehide);
    on(window, 'pageshow', pageshow);
    on(window, 'online', () => { flushOld(); flush(); });
    emit('article_enter', {total_words: totalWords, block_count: blocks.length, words_per_minute: settings.wpm});
    timer = setInterval(loop, TIME_STEP);
  }
  function stop() {
    running = false; suspended = false;
    clearInterval(timer); clearTimeout(selectionTimer); clearTimeout(scrollTimer);
    if (observer) observer.disconnect();
    listeners.forEach(off => off()); listeners = [];
    record = null; blocks = []; candidates.clear(); blockMap.clear(); linkMap.clear();
    recentSelection = recentCopy = null; activeSearchSelectionKey = '';
    clearVisits();
  }

  // Inicio automático, sin interfaz de consentimiento. Conservar las señales
  // de privacidad del navegador y cualquier negativa guardada por la versión anterior.
  // La futura CMP puede usar la misma clave de sesión para impedir el inicio.
  function trackingBlocked() {
    return navigator.globalPrivacyControl === true ||
      navigator.doNotTrack === '1' || window.doNotTrack === '1' ||
      read(CONSENT_KEY) === 'denied';
  }

  // El texto de una selección solo se usa en memoria para ordenar conceptos
  // del artículo público. No se añade a emit(), SessionStorage ni al portapapeles.
  function rememberSearchSelection(isCopy) {
    if (!running || !contentVisible() || trackingBlocked()) return;
    const info = selectedInfo(true);
    if (!info || !info.localText) {activeSearchSelectionKey = ''; return;}
    const key = [info.block_id, info.end_block_id, info.selection_start, info.selection_end, info.selected_chars].join(':');
    const signal = {key, text: info.localText, blockId: info.block_id, at: now()};
    if (activeSearchSelectionKey !== key) recentSelection = signal;
    activeSearchSelectionKey = key;
    if (isCopy) recentCopy = signal;
  }

  function searchContext() {
    if (!running || suspended || trackingBlocked()) return null;
    rememberSearchSelection(false);
    let current = lastBlock;
    // Medir la ubicación ahora, antes de que el buscador oculte el artículo;
    // no utilizar maxScroll, que puede corresponder a una sección anterior.
    if (contentVisible()) {
      const vp = viewport();
      let best = 0;
      for (const b of blocks) {
        if (!b.text) continue;
        const r = b.el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= innerWidth || getComputedStyle(b.el).visibility === 'hidden') continue;
        const top = Math.max(vp.top, r.top), bottom = Math.min(vp.bottom, r.bottom);
        const overlap = bottom - top;
        if (overlap < Math.min(15, r.height * .5)) continue;
        const distance = Math.abs((top + bottom) / 2 - (vp.top + vp.bottom) / 2) / vp.height;
        const weight = overlap * Math.max(.25, 1 - 1.4 * distance);
        if (weight > best) {best = weight; current = b;}
      }
    }
    const index = current ? blocks.indexOf(current) : -1;
    const local = b => b && b.text ? {blockId: b.id, text: b.text.slice(0, 3500)} : null;
    const signals = [];
    for (const [source, signal, base] of [['text_copy', recentCopy, 12], ['text_selection', recentSelection, 10]]) {
      if (!signal) continue;
      const age = (now() - signal.at) / 1000;
      if (age > 180) continue;
      const i = blocks.findIndex(b => b.id === signal.blockId);
      const distance = index < 0 || i < 0 ? 0 : Math.abs(index - i);
      const weight = base * Math.exp(-age / 75) / (1 + Math.max(0, distance - 2) * .35);
      if (weight >= 1) signals.push({source, text: signal.text, blockId: signal.blockId, weight});
    }
    if (current && current.text) signals.push({...local(current), source: 'reading_position', weight: 6});
    if (current) {
      const heading = blocks.find(b => b.section === current.section && b.kind === 'heading');
      if (heading && heading !== current) signals.push({...local(heading), source: 'section_context', weight: 3});
      const reread = blocks.slice(Math.max(0, index - 4), index + 5).filter(b => b.text && b.rereads > 0 && b !== current).sort((a,b) => b.rereads - a.rereads)[0];
      if (reread) signals.push({...local(reread), source: 'reread', weight: 2.5});
    }
    const related = new Set([current, ...blocks.slice(Math.max(0,index-1), Math.max(0,index+2))]);
    for (const signal of signals) related.add(blocks.find(b => b.id === signal.blockId));
    return {articleId, articleUrl: canonical.pathname, blockId: current ? current.id : 'none',
      sectionId: current ? current.section : 'none', readingPercentage: readingPct(), signals,
      passages: Array.from(related).map(local).filter(Boolean)};
  }

  function searchEvent(name, details = {}) {
    if (!running || suspended || trackingBlocked()) return;
    const b = blocks.find(block => block.id === details.blockId);
    const fields = {block_id: b ? b.id : 'none', section_id: b ? b.section : 'none',
      reading_percentage: Number.isFinite(details.readingPercentage) ? pct(details.readingPercentage) : readingPct()};
    if (name === 'article_search_open') { emit(name, fields); return; }
    if (!['search_suggestion_view', 'search_suggestion_click'].includes(name)) return;
    const {id, text, source, position} = details;
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,90}$/.test(id) || typeof text !== 'string' ||
        text.length > 90 || !/^[\p{L}\p{M}\p{N} -]+$/u.test(text) || /\d{4,}/.test(text) || !text.trim() ||
        !['text_copy','text_selection','reading_position','section_context','reread','article_context'].includes(source) ||
        !Number.isInteger(position) || position < 1 || position > 5) return;
    emit(name, {...fields, suggestion_id: id, suggestion_text: text, suggestion_source: source, suggestion_position: position});
  }

  if (trackingBlocked()) clearVisits();
  else {
    start();
    window.dylanMecaArticleContext = Object.freeze({snapshot: searchContext, track: searchEvent});
  }
})();
