/* Analítica editorial ligera: tiempo activo y contexto local del buscador. */
(() => {
  'use strict';
  const root = document.querySelector('section[data-article-analytics]');
  const body = root?.querySelector('[data-article-body]');
  if (!body || root.dataset.analyticsInitialized) return;
  root.dataset.analyticsInitialized = 'true';
  const gaId = root.dataset.gaId || '';
  const idle = Math.max(15, Math.min(600, Number(root.dataset.idle) || 90)) * 1000;
  const debug = root.dataset.debug === 'true';
  const prefix = 'dm_article_analytics_v1:';
  const queueKey = prefix + 'light_queue:' + gaId;
  const canonical = new URL(root.dataset.articleUrl || location.pathname, location.origin);
  const articleId = (root.dataset.articleId || canonical.pathname).slice(0, 100);
  const pageLocation = location.origin + canonical.pathname;
  const overlay = document.querySelector('.search-content');
  const excluded = 'script,style,noscript,template,form,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-article-analytics-ignore],.page__comments,.search-content,iframe,svg,math,mjx-container,.header-link,.copy-code-button,.clipboard-copy-button,.rouge-gutter,.lineno';
  const blockSelector = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,blockquote,td,th,figcaption,pre';
  const now = () => performance.now();
  let storage;
  try { storage = window.sessionStorage; } catch (_) {}
  const get = k => { try { return storage?.getItem(k); } catch (_) { return null; } };
  const remove = k => { try { storage?.removeItem(k); } catch (_) {} };
  const blocked = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1' || get(prefix + 'consent') === 'denied' || !/^G-[A-Z0-9]+$/i.test(gaId);
  const suggestionNames = new Set(['search_suggestion_view', 'search_suggestion_click']);
  const normalSuggestion = text => {
    if (typeof text !== 'string') return '';
    const s = text.normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
    return s && s.length <= 90 && /^[\p{L}\p{M}\p{N} -]+$/u.test(s) && !/\d{4,}/.test(s) ? s : '';
  };
  // Solo se guarda una cola pequeña de entregas pendientes, nunca historial
  // de navegación, selecciones, coordenadas ni un registro por párrafo.
  let pending = [];
  try {
    const old = JSON.parse(get(queueKey) || '[]');
    if (Array.isArray(old)) pending = old.filter(e => e && e.params && (
      (e.name === 'article_reading_summary' && typeof e.params.article_id === 'string' && Number.isFinite(e.params.reading_seconds)) ||
      (suggestionNames.has(e.name) && normalSuggestion(e.params.suggestion_text)))).slice(-200);
    const keys = [];
    for (let i = 0; i < (storage?.length || 0); i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix + 'visit:')) keys.push(key);
    }
    keys.forEach(remove); // No reenviar eventos históricos del motor anterior.
  } catch (_) {}
  function saveQueue() {
    try { if (pending.length) storage?.setItem(queueKey, JSON.stringify(pending)); else remove(queueKey); } catch (_) {}
  }
  function flush() {
    if (blocked()) { pending = []; remove(queueKey); return; }
    if (navigator.onLine === false || typeof window.gtag !== 'function') { saveQueue(); return; }
    while (pending.length) {
      const e = pending[0];
      const p = e.name === 'article_reading_summary' ? {article_id: e.params.article_id, reading_seconds: e.params.reading_seconds} : {suggestion_text: normalSuggestion(e.params.suggestion_text)};
      try {
        window.gtag('event', e.name, {...p, page_location: e.params.page_location || pageLocation, send_to: gaId, ...(debug ? {debug_mode: true} : {})});
      } catch (_) { break; }
      // Entregado a gtag; no equivale a confirmación de recepción en GA4.
      pending.shift();
    }
    saveQueue();
  }
  function emit(name, params) {
    if (blocked()) return;
    pending.push({name, params: {...params, page_location: pageLocation}});
    if (pending.length > 200) pending.shift();
    flush();
  }
  // Cronómetro por transiciones: sin sondeo periódico del DOM ni del scroll.
  let activeMs = 0, since = null, lastActivity = now(), ended = false;
  let intersects = false, gate = false, observer = null;
  const searchOpen = () => !!overlay?.classList.contains('is--visible');
  function inViewport() {
    const r = body.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  }
  function settle(t = now()) {
    if (since !== null) activeMs += Math.max(0, Math.min(t, lastActivity + idle) - since);
    since = null;
  }
  function refresh(t = now(), resumeActivity = false) {
    settle(t);
    const next = !ended && !document.hidden && !searchOpen() && intersects && !body.closest('.is--hidden,[hidden]') && getComputedStyle(body).visibility !== 'hidden';
    if (next && (!gate || resumeActivity)) lastActivity = t;
    gate = next;
    if (gate && !blocked() && t < lastActivity + idle) since = t;
  }
  function activity(e) {
    if (ended || e?.isTrusted === false) return;
    const t = now();
    if (!observer && e?.type === 'scroll') { intersects = inViewport(); refresh(t); }
    if (!gate || document.hidden || searchOpen()) return;
    if (e?.type === 'pointermove' && t - lastActivity < 1000) return;
    settle(t); lastActivity = t;
    if (!blocked()) since = t;
  }
  function measure() {
    const value = activeMs + (since === null ? 0 : Math.max(0, Math.min(now(), lastActivity + idle) - since));
    return Math.max(0, Math.round(value * .001));
  }
  function observe() {
    intersects = inViewport(); refresh();
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.target === body) {
          if (ended) return;
          intersects = entry.isIntersecting && entry.intersectionRatio > 0;
          refresh();
        }
      });
      observer.observe(body);
    }
  }
  function visibility() { refresh(now(), !document.hidden); if (document.hidden) flush(); }
  function pagehide() {
    if (ended) return;
    settle(); ended = true; gate = false;
    observer?.disconnect(); observer = null;
    emit('article_reading_summary', {article_id: articleId, reading_seconds: measure()});
  }
  function pageshow(e) {
    if (!e.persisted || !ended) return;
    ended = false; activeMs = 0; since = null; lastActivity = now();
    observe(); flush();
  }
  // Contexto del buscador: construir el índice de bloques solo al necesitarlo.
  // Las cadenas de selección y copia nunca se guardan ni se envían a GA4.
  let blocks = null, blockMap = new Map(), lastBlock = null;
  let recentSelection = null, recentCopy = null, selectionKey = '', selectionTimer = 0;
  function indexContent() {
    if (blocks) return;
    blocks = [];
    const grouped = new Map();
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode, parent = node.parentElement;
      if (!parent || parent.closest(excluded) || !node.nodeValue.trim()) continue;
      let el = parent.closest('pre') || parent.closest(blockSelector);
      if (!el || !body.contains(el)) el = parent.closest('div,section') || body;
      if (!body.contains(el)) el = body;
      if (!grouped.has(el)) grouped.set(el, []);
      grouped.get(el).push(node.nodeValue);
    }
    body.querySelectorAll('pre,img').forEach(el => { if (!el.closest(excluded) && !grouped.has(el)) grouped.set(el, []); });
    const ordered = [...grouped].sort((a,b) => a[0] === b[0] ? 0 : a[0].compareDocumentPosition(b[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    let section = 0;
    for (const [el, texts] of ordered) {
      const tag = el.tagName.toLowerCase(), heading = /^h[1-6]$/.test(tag);
      if (heading) section++;
      const b = {el, id:'b'+(blocks.length+1), section:'s'+section, heading, text:tag === 'pre' || tag === 'img' ? '' : texts.join(' ')};
      blocks.push(b); blockMap.set(el,b);
    }
  }
  function blockFor(el) {
    while (el && body.contains(el)) { if (blockMap.has(el)) return blockMap.get(el); el = el.parentElement; }
    return null;
  }
  function rememberSelection(copy = false) {
    if (ended || document.hidden || searchOpen()) return;
    const s = document.getSelection();
    if (!s || !s.rangeCount || s.isCollapsed) { selectionKey = ''; return; }
    const range = s.getRangeAt(0), element = n => n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement;
    const a = element(range.startContainer), z = element(range.endContainer);
    if (!a || !z || !body.contains(a) || !body.contains(z) || a.closest(excluded) || z.closest(excluded)) return;
    const fragment = range.cloneContents();
    if (fragment.querySelector('form,input,textarea,select,[contenteditable],iframe,[data-article-analytics-ignore]')) return;
    fragment.querySelectorAll(excluded).forEach(n => n.remove());
    const text = fragment.textContent.trim().slice(0,600);
    if (!text) return;
    indexContent();
    const block = blockFor(a);
    if (!block) return;
    const key = block.id + ':' + range.startOffset + ':' + range.endOffset + ':' + text;
    const signal = {text, blockId:block.id, at:now()};
    if (selectionKey !== key) { recentSelection = signal; activity(); }
    selectionKey = key;
    if (copy) { recentCopy = signal; activity(); }
  }
  function snapshot() {
    if (ended) return null;
    rememberSelection(); indexContent();
    let current = lastBlock;
    if (!document.hidden && !searchOpen() && body.getClientRects().length) {
      const head = document.querySelector('.masthead');
      const top = head && ['fixed','sticky'].includes(getComputedStyle(head).position) ? Math.max(0, Math.min(innerHeight, head.getBoundingClientRect().bottom)) : 0;
      let best = 0;
      for (const b of blocks) {
        if (!b.text) continue;
        const r = b.el.getBoundingClientRect(), a = Math.max(top,r.top), z = Math.min(innerHeight,r.bottom), overlap = z-a;
        if (r.width <= 0 || r.height <= 0 || r.right <= 0 || r.left >= innerWidth || overlap < Math.min(15,r.height*.5)) continue;
        const distance = Math.abs((a+z-innerHeight-top)/2)/Math.max(1,innerHeight-top);
        const weight = overlap*Math.max(.25,1-1.4*distance);
        if (weight > best) { best=weight; current=b; }
      }
    }
    lastBlock = current;
    const index = blocks.indexOf(current), local = b => b?.text ? {blockId:b.id,text:b.text.slice(0,3500)} : null;
    const signals = [];
    for (const [source,signal,base] of [['text_copy',recentCopy,12],['text_selection',recentSelection,10]]) {
      if (!signal) continue;
      const age = (now()-signal.at)/1000, i = blocks.findIndex(b=>b.id===signal.blockId);
      if (age > 180) continue;
      const distance = index < 0 || i < 0 ? 0 : Math.abs(index-i);
      const weight = base*Math.exp(-age/75)/(1+Math.max(0,distance-2)*.35);
      if (weight >= 1) signals.push({source,text:signal.text,blockId:signal.blockId,weight});
    }
    if (current?.text) signals.push({...local(current),source:'reading_position',weight:6});
    const heading = current && blocks.find(b=>b.section===current.section && b.heading);
    if (heading && heading!==current) signals.push({...local(heading),source:'section_context',weight:3});
    const related = new Set([current,...blocks.slice(Math.max(0,index-1),Math.max(0,index+2))]);
    for (const s of signals) related.add(blocks.find(b=>b.id===s.blockId));
    return {articleId,articleUrl:canonical.pathname,blockId:current?.id || 'none',sectionId:current?.section || 'none',signals,passages:[...related].map(local).filter(Boolean)};
  }
  function track(name, details = {}) {
    if (ended || !suggestionNames.has(name)) return;
    const text = normalSuggestion(details.text);
    if (text) emit(name,{suggestion_text:text});
  }
  window.dylanMecaArticleContext = Object.freeze({snapshot,track});
  document.addEventListener('selectionchange', () => { clearTimeout(selectionTimer); selectionTimer = setTimeout(()=>rememberSelection(),120); });
  document.addEventListener('copy', e => { if (e.isTrusted !== false) rememberSelection(true); }, true);
  document.addEventListener('visibilitychange',visibility);
  body.addEventListener('pointerdown',activity,{passive:true});
  body.addEventListener('pointermove',activity,{passive:true});
  window.addEventListener('scroll',activity,{passive:true});
  window.addEventListener('resize',()=>{ intersects=inViewport(); refresh(); },{passive:true});
  window.addEventListener('focus',()=>refresh(now(),true));
  window.addEventListener('pagehide',pagehide);
  window.addEventListener('pageshow',pageshow);
  window.addEventListener('online',flush);
  if (overlay && typeof MutationObserver === 'function') new MutationObserver(()=>{
    intersects = inViewport(); refresh();
  }).observe(overlay,{attributes:true,attributeFilter:['class']});
  observe(); flush();
})();
