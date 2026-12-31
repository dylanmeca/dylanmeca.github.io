/* Sugerencias editoriales locales. Solo se carga desde la plantilla de posts. */
(() => {
  'use strict';
  const tracker = window.dylanMecaArticleContext;
  const overlay = document.querySelector('.search-content');
  const input = overlay?.querySelector('input#search');
  const form = input?.closest('form');
  if (!tracker || !form || !document.querySelector('[data-article-analytics]')) return;

  const fold = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const clean = value => String(value || '').normalize('NFC')
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s<>]+@[^\s<>]+/gi, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const stop = new Set(('a al algo alguna algunas alguno algunos alla aqui asi aun bajo bastante cada casi como con contra cual cuales cuando cuanto de del desde donde dos durante e el ella ellas ello ellos en entre era eran es esa esas ese eso esos esta estaban estan estar estas este esto estos fue fueron ha habia han hasta hay la las le les lo los mas me mi mientras mis misma mismo muchas mucho muy facilita facilitan dificulta dificultan mejora mejoran permite permiten ayuda ayudan utiliza utilizan desarrolla desarrollan suena suenan obtiene obtienen requiere requieren consigue consiguen usa usan muestra muestran incluye incluyen explica explican contiene contienen nada nadie ni no nos nuestra nuestro o otra otras otro otros para parece parte pero poco por porque primer primero puede pueden pues que quien quienes se sea segun ser si sido siempre sin sobre solo son su sus tambien tanto te tiene tienen toda todas todo todos tras tres tu tus u un una unas uno unos vez y ya yo he hace hacen hecho hacer decir dije diria dirias dices dicho mejor peor gente personas manera forma caso casos tema cosas cosa ejemplo truco suele suelen simplemente normalmente realmente incluso nuevo nueva poco menos and are as at be been by for from had has have he her his how i in is it its of on or our so that the their them then there these they this to was we were what when where which who will with would you your').split(' '));
  const connector = new Set(['de','del','en','y','como','con','para','of','and','like']);
  const tokens = value => clean(value).split(/\s+/).filter(Boolean);
  const significant = token => {
    const key = fold(token);
    return key.length >= 3 && key.length <= 32 && !stop.has(key) && /\p{L}/u.test(token) && !/\d{4,}/.test(token);
  };
  const termSet = value => new Set(tokens(value).filter(significant).map(fold));
  const intersection = (a,b) => [...a].filter(t => b.has(t)).length;
  const path = value => {
    try { return decodeURIComponent(new URL(value, location.origin).pathname).replace(/\/$/, ''); }
    catch (_) { return String(value || '').replace(/\/$/, ''); }
  };
  const canonicalText = value => clean(value).toLocaleLowerCase('es').slice(0, 90).trim();
  const stableId = value => {
    const slug = fold(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (slug) return slug.slice(0,90);
    let h = 2166136261;
    for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return 'topic-' + (h >>> 0).toString(16);
  };

  function suggestions(context) {
    const docs = Array.isArray(window.store) ? window.store : [];
    const own = docs.find(d => path(d.url) === path(context.articleUrl));
    const title = own?.title || document.querySelector('article.page meta[itemprop="headline"]')?.content || '';
    const tags = Array.isArray(own?.tags) ? own.tags : [];
    const signals = [...context.signals, {source:'article_context', text:[title,...tags].join(' '), blockId:context.blockId, weight:2}]
      .map(s => ({...s, terms:termSet(s.text), normalized:' ' + fold(clean(s.text)) + ' '}));
    // Todas las consultas nacen del contenido publicado o de metadatos del índice.
    // Las selecciones/copias solamente ponderan candidatos; no se leen ni se
    // envían textos del portapapeles, campos del usuario o búsquedas escritas.
    const pool = new Map();
    function add(value, boost = 0, blockId = context.blockId) {
      const text = canonicalText(value);
      const ts = tokens(text), terms = termSet(text);
      if (!terms.size || !significant(ts[0]) || !significant(ts[ts.length-1]) || ts.length > 9 ||
          !/^[\p{L}\p{M}\p{N} -]+$/u.test(text) || /\d{4,}/.test(text)) return;
      const id = stableId(text);
      const found = pool.get(id);
      if (found) {found.boost = Math.max(found.boost, boost); found.frequency++; return;}
      pool.set(id, {id,text,terms,boost,blockId,frequency:1});
    }
    function extract(value, boost, blockId) {
      // No unir palabras situadas a ambos lados de puntuación o URL.
      for (const segment of String(value || '').slice(0, 3500).replace(/(?:https?:\/\/|www\.)\S+|[^\s<>]+@[^\s<>]+/gi, ' ').split(/[.!?;:,\n()¿¡«»“”"/\\@]/)) {
        const ts = tokens(segment);
        for (let i = 0; i < ts.length; i++) {
          if (!significant(ts[i])) continue;
          add(ts[i], boost, blockId);
          for (let n = 2; n <= 4 && i+n <= ts.length; n++) {
            const chunk = ts.slice(i,i+n);
            if (!significant(chunk[n-1])) continue;
            if (!chunk.every(t => significant(t) || connector.has(fold(t)))) continue;
            add(chunk.join(' '), boost + (n === 2 ? 1.6 : 1.1), blockId);
          }
        }
      }
    }
    tags.forEach(t => add(t, 4));
    extract(title, 1.5, context.blockId);
    for (const p of context.passages) extract(p.text, p.blockId === context.blockId ? 1.4 : .4, p.blockId);
    // Los encabezados son conceptos editoriales útiles; los del propio artículo
    // se pueden considerar aunque estén fuera del viewport actual.
    for (const h of (Array.isArray(own?.headings) ? own.headings : []).slice(0,30)) {
      if (intersection(termSet(h), new Set(signals.flatMap(s => [...s.terms])))) add(h, 2);
    }
    // Metadatos de otros posts, únicamente si comparten conceptos del contexto.
    for (const doc of docs) {
      if (!doc.url || path(doc.url) === path(context.articleUrl) || doc.ai_source === false) continue;
      const candidates = [...(Array.isArray(doc.tags) ? doc.tags : []), ...(Array.isArray(doc.headings) ? doc.headings : []), doc.title];
      for (const value of candidates.slice(0,40)) {
        if (signals.some(s => s.source !== 'article_context' && intersection(termSet(value), s.terms))) add(value, 2);
      }
    }
    const scored = [];
    for (const p of pool.values()) {
      let primary = null, total = 0;
      for (const s of signals) {
        const overlap = intersection(p.terms,s.terms);
        if (!overlap) continue;
        const exact = s.normalized.includes(' ' + fold(p.text) + ' ');
        const contribution = s.weight * (overlap / p.terms.size) * (exact ? 1.25 : .8);
        total += contribution;
        if (!primary || contribution > primary.value) primary = {source:s.source,blockId:s.blockId,value:contribution};
      }
      if (!primary) continue;
      // Evitar términos aislados demasiado genéricos y frases largas de baja utilidad.
      p.score = primary.value + (total-primary.value)*.28 + p.boost + Math.log1p(p.frequency)*.7 + (p.terms.size > 1 ? 2 : 0) - Math.max(0,p.terms.size-3)*.6;
      p.source = primary.source; p.blockId = primary.blockId || p.blockId;
      scored.push(p);
    }
    scored.sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
    // Usar el mismo índice de la búsqueda normal. Se favorecen resultados que
    // amplían la lectura, pero no se inventan consultas ni se llama a la IA.
    const ranked = scored.slice(0,40);
    if (typeof window.dylanMecaSearch?.search === 'function') {
      for (const p of ranked) {
        try {
          const hits = window.dylanMecaSearch.search(p.text,{partial:true,exactTitle:true}).hits || [];
          p.score += hits.length ? 1.5 : -4;
          if (hits.some(h => docs[h.ref] && path(docs[h.ref].url) !== path(context.articleUrl))) p.score += 2;
        } catch (_) { /* el buscador normal no depende de estas sugerencias */ }
      }
    }
    ranked.sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id));
    const chosen = [];
    for (const candidate of ranked) {
      if (chosen.some(p => {
        const common = intersection(p.terms,candidate.terms);
        return common > 0 && common / Math.min(p.terms.size,candidate.terms.size) >= .75;
      })) continue;
      chosen.push(candidate);
      if (chosen.length === 4) break;
    }
    return chosen;
  }

  // No tocar el placeholder, formulario, resultados ni la IA existente.
  const panel = document.createElement('div');
  panel.className = 'search-context';
  panel.hidden = true;
  const heading = document.createElement('p');
  heading.className = 'search-context__heading'; heading.id = 'search-context-heading';
  heading.textContent = 'Sugerencias de búsqueda';
  panel.setAttribute('role','region'); panel.setAttribute('aria-labelledby',heading.id);
  const list = document.createElement('ul'); list.className = 'search-context__list';
  panel.append(heading,list); form.after(panel);
  let open = false, snapshot = null, pending = null, items = [], shown = false;
  const isOpen = () => overlay.classList.contains('is--visible');
  const details = (p, position) => ({id:p.id,text:p.text,source:p.source,position,blockId:p.blockId,readingPercentage:snapshot.readingPercentage});

  function sync() {
    const visible = open && !input.value.trim() && items.length > 0;
    panel.hidden = !visible;
    // Una impresión por sugerencia cada vez que vuelve a mostrarse la lista.
    if (visible && !shown) items.forEach((p,i)=>tracker.track('search_suggestion_view',details(p,i+1)));
    shown = visible;
  }
  function render() {
    list.replaceChildren();
    items.forEach((p,i) => {
      const li = document.createElement('li');
      const button = document.createElement('button'); button.type='button'; button.className='search-context__item';
      const icon = document.createElement('span'); icon.className='fas fa-search search-context__icon'; icon.setAttribute('aria-hidden','true');
      const text = document.createElement('span'); text.className='search-context__text'; text.textContent=p.text;
      const arrow = document.createElement('span'); arrow.className='search-context__arrow'; arrow.setAttribute('aria-hidden','true'); arrow.textContent='↖';
      button.append(icon,text,arrow); li.append(button); list.append(li);
      button.addEventListener('click', () => {
        if (!open || panel.hidden || !snapshot) return;
        tracker.track('search_suggestion_click',details(p,i+1));
        input.value = p.text;
        input.focus();
        // El evento nativo input activa Lunr y la vista inteligente existentes.
        input.dispatchEvent(new Event('input',{bubbles:true}));
        sync();
      });
    });
  }
  // Capturar en fase de captura: antes de que el código del tema oculte el DOM
  // del artículo y antes de que el enfoque de un botón borre la selección.
  function beforeOpen(event) {
    if (!isOpen() && event.target instanceof Element && event.target.closest('.search__toggle')) {
      const context = tracker.snapshot();
      if (context) pending = {context, at:performance.now()};
    }
  }
  document.addEventListener('pointerdown',beforeOpen,true);
  document.addEventListener('click',beforeOpen,true);
  function update() {
    const next = isOpen();
    if (next === open) return;
    open = next; shown = false;
    if (!open) {
      snapshot = null; pending = null; items = []; list.replaceChildren(); sync(); return;
    }
    snapshot = pending && performance.now()-pending.at < 5000 ? pending.context : tracker.snapshot();
    pending = null;
    if (!snapshot) {items=[];render();sync();return;}
    tracker.track('article_search_open', {blockId:snapshot.blockId,readingPercentage:snapshot.readingPercentage});
    items = suggestions(snapshot); render(); sync();
  }
  new MutationObserver(update).observe(overlay,{attributes:true,attributeFilter:['class']});
  input.addEventListener('input',sync);
  input.addEventListener('keyup',sync);
  input.addEventListener('search',sync);
  input.addEventListener('compositionend',sync);
  window.addEventListener('pageshow',update);
  update();
})();
