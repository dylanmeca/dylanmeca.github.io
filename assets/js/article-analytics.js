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
  function restoreQueue() {
    if (!storage) return;
    try {
      const old = JSON.parse(storage.getItem(queueKey) || '[]');
      if (Array.isArray(old)) pending = old.filter(e => e && e.params && (
        (e.name === 'article_reading_summary' && typeof e.params.article_id === 'string' && Number.isFinite(e.params.reading_seconds) && e.params.reading_seconds >= 0) ||
        (suggestionNames.has(e.name) && normalSuggestion(e.params.suggestion_text)))).slice(-200);
    } catch (_) {}
  }
  restoreQueue();
  try {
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
    if (blocked()) { flush(); return false; }
    // Combinar únicamente segundos todavía pendientes del mismo artículo.
    // No reenviar segundos ya entregados a gtag ni agrupar vistas/clics.
    const previous = name === 'article_reading_summary' && pending.find(e =>
      e.name === name && e.params.article_id === params.article_id && e.params.page_location === pageLocation);
    if (previous) previous.params.reading_seconds += params.reading_seconds;
    else pending.push({name, params: {...params, page_location: pageLocation}});
    if (pending.length > 200) pending.shift();
    saveQueue(); // Persistir antes del intento de envío.
    flush();
    return true;
  }
  // Cronómetro por transiciones: sin sondeo periódico del DOM ni del scroll.
  // El temporizador de 30 s solo consulta el acumulador, no el contenido.
  const reportEveryMs = 30000;
  let activeMs = 0, since = null, lastActivity = now(), ended = false;
  let reportedSeconds = 0, reportTimer = null;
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
  function checkpoint() {
    const total = measure();
    const delta = Math.max(0, total - reportedSeconds);
    if (blocked()) {
      // No conservar ni reenviar tiempo descartado por privacidad.
      reportedSeconds = total;
      flush();
      return;
    }
    if (delta > 0 && emit('article_reading_summary', {article_id: articleId, reading_seconds: delta})) {
      reportedSeconds = total;
    } else {
      flush(); // Reintentar la cola aunque no haya nuevos segundos.
    }
  }
  function syncReportTimer() {
    if (ended || document.hidden) {
      if (reportTimer !== null) clearInterval(reportTimer);
      reportTimer = null;
    } else if (reportTimer === null) {
      reportTimer = setInterval(checkpoint, reportEveryMs);
    }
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
  function visibility() {
    if (ended) return;
    refresh(now(), !document.hidden);
    if (document.hidden) checkpoint(); // Principal respaldo antes de salir.
    else flush(); // Reintentar lo que quedó pendiente al volver.
    syncReportTimer();
  }
  function pagehide() {
    if (ended) return;
    settle(); ended = true; gate = false;
    syncReportTimer();
    observer?.disconnect(); observer = null;
    checkpoint(); // Solo el resto; no duplica visibilitychange ni el intervalo.
  }
  function pageshow(e) {
    if (!e.persisted || !ended) return;
    // Otra página de la misma pestaña pudo haber enviado la cola persistida.
    restoreQueue();
    ended = false; activeMs = 0; since = null; lastActivity = now(); reportedSeconds = 0;
    observe(); flush(); syncReportTimer();
  }
  // Contexto del buscador: construir el índice de bloques solo al necesitarlo.
  // Las cadenas de selección y copia nunca se guardan ni se envían a GA4.
  let blocks = null, blockMap = new Map();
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
      grouped.get(el).push(node);
    }
    body.querySelectorAll('pre,img').forEach(el => { if (!el.closest(excluded) && !grouped.has(el)) grouped.set(el, []); });
    const ordered = [...grouped].sort((a,b) => a[0] === b[0] ? 0 : a[0].compareDocumentPosition(b[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    let section = 0;
    for (const [el, texts] of ordered) {
      const tag = el.tagName.toLowerCase(), heading = /^h[1-6]$/.test(tag);
      if (heading) section++;
      const spans = []; let text = '';
      if (tag !== 'pre' && tag !== 'img') for (const node of texts) {
        if (text) text += ' ';
        const start = text.length; text += node.nodeValue; spans.push({node,start,end:text.length});
      }
      const b = {el, id:'b'+(blocks.length+1), section:'s'+section, heading, text, spans};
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
    let selectionY = null;
    try {const rect=range.getBoundingClientRect(); if(rect.height>0)selectionY=(rect.top+rect.bottom)/2;}catch(_){}
    const signal = {text, blockId:block.id, at:now(), scrollY:window.scrollY||0, selectionY};
    if (selectionKey !== key) { recentSelection = signal; activity(); }
    selectionKey = key;
    if (copy) { recentCopy = signal; activity(); }
  }
  // Aproximación de la línea de lectura: no es seguimiento ocular.
  // Sólo se examina la geometría al abrir el buscador, no durante cada scroll.
  function focusedText(block, rect, top, bottom, anchor) {
    const text = block.text;
    if (text.length <= 600 && rect.top >= top && rect.bottom <= bottom) return text.trim();
    const y = Math.max(top + 1, rect.top + 1, Math.min(anchor, bottom - 1, rect.bottom - 1));
    const x = Math.max(1, Math.min(innerWidth - 1, rect.left + Math.min(rect.width * .35, 180)));
    let offset = Math.round(text.length * Math.max(0, Math.min(1, (y-rect.top)/Math.max(1,rect.height))));
    try {
      const caret = document.caretPositionFromPoint?.(x,y);
      const range = caret ? null : document.caretRangeFromPoint?.(x,y);
      const node = caret?.offsetNode || range?.startContainer;
      const span = block.spans.find(s=>s.node===node);
      if (span) offset = span.start + Math.min(span.end-span.start, caret?.offset ?? range.startOffset);
    } catch (_) {}
    // Seleccionar oraciones cercanas a la línea, sin cortar palabras.
    let segments;
    try { segments = [...new Intl.Segmenter(document.documentElement.lang || 'es',{granularity:'sentence'}).segment(text)].map(s=>({start:s.index,end:s.index+s.segment.length})); }
    catch (_) { segments = [...text.matchAll(/[^.!?]+[.!?]*/g)].map(m=>({start:m.index,end:m.index+m[0].length})); }
    if (!segments.length) segments=[{start:0,end:text.length}];
    // Dividir oraciones excepcionalmente largas en tramos de palabras.
    segments = segments.flatMap(s=>{
      if(s.end-s.start<=600)return [s];
      const parts=[];let start=s.start;
      while(start<s.end){let end=Math.min(s.end,start+450);if(end<s.end){const gap=text.lastIndexOf(' ',end);if(gap>start+100)end=gap+1;}parts.push({start,end});start=end;}
      return parts;
    });
    const i=Math.max(0,segments.findIndex(s=>offset>=s.start&&offset<=s.end));
    const visible = s => {
      // Cuando el navegador lo permite, comprobar la posición real del texto.
      try {
        const first=block.spans.find(v=>s.start<v.end), last=block.spans.find(v=>s.end<=v.end);
        if(first&&last){const r=document.createRange();r.setStart(first.node,Math.max(0,s.start-first.start));r.setEnd(last.node,Math.max(0,s.end-last.start));const rs=[...r.getClientRects()];return rs.some(v=>v.bottom>top&&v.top<bottom);}
      } catch (_) {}
      // Respaldo para navegadores sin geometría de Range.
      return rect.top+rect.height*s.end/text.length>top && rect.top+rect.height*s.start/text.length<bottom;
    };
    const chosen=[i];
    if(!visible(segments[i]))return '';
    for(const j of [i-1,i+1])if(segments[j]&&visible(segments[j])&&segments[Math.max(...chosen,j)].end-segments[Math.min(...chosen,j)].start<=600)chosen.push(j);
    return text.slice(segments[Math.min(...chosen)].start,segments[Math.max(...chosen)].end).trim();
  }
  function snapshot() {
    if (ended || document.hidden || searchOpen() || !body.getClientRects().length) return null;
    rememberSelection(); indexContent();
    const head = document.querySelector('.masthead');
    const top = head && ['fixed','sticky'].includes(getComputedStyle(head).position) ? Math.max(0, Math.min(innerHeight, head.getBoundingClientRect().bottom)) : 0;
    const bottom = innerHeight, anchor = top + (bottom-top)*.42;
    const visible = [];
    for(const b of blocks){
      if(!b.text)continue;
      const r=b.el.getBoundingClientRect(), a=Math.max(top,r.top), z=Math.min(bottom,r.bottom);
      if(r.width<=0||r.height<=0||r.right<=0||r.left>=innerWidth||z-a<Math.min(15,r.height*.5))continue;
      const distance = anchor<a ? a-anchor : anchor>z ? anchor-z : 0;
      visible.push({b,r,distance});
    }
    visible.sort((a,b)=>a.distance-b.distance || Math.abs((a.r.top+a.r.bottom)/2-anchor)-Math.abs((b.r.top+b.r.bottom)/2-anchor));
    let focus=visible[0], readingLine=anchor;
    // Una interacción explícita muy reciente puede identificar otro párrafo
    // visible mejor que la línea estimada, siempre que no se haya desplazado.
    const recent=[recentCopy,recentSelection].filter(Boolean).sort((a,b)=>b.at-a.at)[0];
    if(recent&&now()-recent.at<=15000&&Math.abs((window.scrollY||0)-recent.scrollY)<40){
      const target=visible.find(v=>v.b.id===recent.blockId);
      if(target){focus=target;if(recent.selectionY!==null){const y=recent.selectionY+recent.scrollY-(window.scrollY||0);if(y>=top&&y<=bottom)readingLine=y;}}
    }
    if(!focus)return null; // No inventar contexto al estar fuera del texto.
    const current=focus.b;
    const text=focusedText(current,focus.r,top,bottom,readingLine);
    if(!text)return null;
    const normalized=s=>s.normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g,' ').trim();
    const signals=[{source:'reading_position',text,blockId:current.id,weight:6}];
    // Una selección/copia sólo refuerza el fragmento actual. No arrastrar
    // intereses de otros párrafos ni del resto del artículo.
    for(const [source,signal,base] of [['text_copy',recentCopy,12],['text_selection',recentSelection,10]]){
      if(!signal||signal.blockId!==current.id)continue;
      const age=(now()-signal.at)/1000;
      if(age>45||!normalized(text).includes(normalized(signal.text)))continue;
      signals.push({source,text:signal.text,blockId:current.id,weight:base*Math.exp(-age/30)});
    }
    return {articleId,articleUrl:canonical.pathname,blockId:current.id,sectionId:current.section,signals,passages:[{blockId:current.id,text}]};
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
  observe(); flush(); syncReportTimer();
})();
