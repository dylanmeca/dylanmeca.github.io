---
layout: none
---

(function () {
  'use strict';
  const docs = Array.isArray(window.store) ? window.store : [];
  const siteName = {{ site.title | default: 'Blog' | jsonify }};
  const favicon = {{ '/favicon.ico' | relative_url | jsonify }};
  // Un único índice para la búsqueda normal y la recuperación de contexto de IA.
  const fold = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = value => fold(value).match(/[\p{L}\p{N}]+/gu) || [];
  const normalize = value => words(decodeText(Array.isArray(value) ? value.join(' ') : value)).join(' ');
  const stop = new Set(('a al algo ante aqui asi aun bajo cada casi como con contra cual cuales cuando cuanto ' +
    'de del desde donde durante e el ella ellas ellos en entre era eran es esa esas ese esos esta estan estas este esto estos fue fueron ha han hasta hay ' +
    'la las le les lo los mas me mi mis mucha mucho muy ni nos nuestra nuestro o otra otras otro otros para pero por porque que quien quienes ' +
    'se sea segun ser si sido sin sobre son su sus te tiene tienen todo todos tu tus u un una unas uno unos y ya ' +
    'puedo puedes podria podrias quiero quisiera dime explica explicar necesito deberia puedo hacer saber acerca blog relacion existe forma manera').split(' '));
  const termsFor = value => [...new Set(words(value).filter(t => !stop.has(t) && (t.length > 1 || /[\p{N}]/u.test(t))))].slice(0, 24);
  const fields = { excerpt: 10, headings: 8, title: 6, description: 4, categories: 3, tags: 2 };
  const index = lunr(function () {
    this.ref('id');
    Object.entries(fields).forEach(([field, boost]) => this.field(field, { boost }));
    this.pipeline.reset();
    this.searchPipeline.reset();
    docs.forEach((doc, id) => this.add({ id, ...Object.fromEntries(Object.keys(fields).map(f => [f, normalize(doc[f])])) }));
  });
  // Equivalencias pequeñas y deliberadas; nunca se modifica la pregunta original.
  const equivalences = [
    ['aprender','aprendizaje','aprendiendo','aprendo','aprende'],
    ['programar','programacion','programando','programador','programadores'],
    ['configurar','configuracion','configura','configurando'],
    ['estadistica','estadisticas','estadistico','estadisticos','estadisticamente'],
    ['matematica','matematicas','matematico','matematicos'],
    ['individualidad','individual','individuales','individuo','individuos'],
    ['escribir','escritura','escrito','escritos','escribe'],
    ['claro','clara','claridad','claramente'],
    ['instalar','instalacion','instalando','instala'],
    ['inteligencia artificial','ia','artificial intelligence'],
    ['aprendizaje automatico','machine learning']
  ];
  const hasTerm = t => Object.prototype.hasOwnProperty.call(index.invertedIndex, t);
  function frequency(t) {
    const posting = index.invertedIndex[t];
    if (!posting) return 0;
    return new Set(Object.keys(fields).flatMap(f => Object.keys(posting[f] || {}))).size;
  }
  function forms(t) {
    if (t.length < 4) return [];
    const variants = [t+'s', t+'es'];
    if (t.endsWith('s')) variants.push(t.slice(0,-1));
    if (t.endsWith('es')) variants.push(t.slice(0,-2));
    return variants.filter(v => v.length >= 3 && hasTerm(v));
  }
  const expansionCache = new Map();
  function expandTerm(t, allowPrefix) {
    const key = `${t}:${allowPrefix}`;
    if (expansionCache.has(key)) return new Map(expansionCache.get(key));
    const out = new Map();
    const add = (term, weight) => { if (hasTerm(term)) out.set(term, Math.max(out.get(term)||0,weight)); };
    add(t, 1);
    forms(t).forEach(v => add(v, .8));
    for (const group of equivalences) if (group.includes(t)) {
      group.filter(v => !v.includes(' ')).forEach(v => add(v, .72));
    }
    // Completar una palabra parcial solo al final de la consulta normal.
    if (!out.size && allowPrefix && t.length >= 4) {
      const completions = index.tokenSet.intersect(lunr.TokenSet.fromString(t+'*')).toArray();
      completions.sort((a,b) => a.length-b.length || frequency(b)-frequency(a));
      completions.slice(0,4).forEach(v => add(v,.55));
    }
    // Buscar correcciones reales en el vocabulario, no en un diccionario externo.
    if (!out.size && t.length >= 5 && !/\d/u.test(t)) {
      let candidates = index.tokenSet.intersect(lunr.TokenSet.fromFuzzyString(t,1)).toArray();
      if (!candidates.length && t.length >= 6) {
        candidates = index.tokenSet.intersect(lunr.TokenSet.fromFuzzyString(t,2)).toArray()
          .filter(v => (t.length >= 8 && v.slice(0,2) === t.slice(0,2)) ||
            (v[0] === t[0] && [...v].sort().join('') === [...t].sort().join('')));
        candidates.sort((a,b) => frequency(b)-frequency(a) || Math.abs(a.length-t.length)-Math.abs(b.length-t.length));
        candidates.slice(0,2).forEach(v => add(v,.36));
      } else {
        candidates.sort((a,b) => Math.abs(a.length-t.length)-Math.abs(b.length-t.length) || frequency(b)-frequency(a));
        candidates.slice(0,3).forEach(v => add(v,.66));
      }
    }
    if (expansionCache.size >= 256) expansionCache.clear();
    expansionCache.set(key,[...out]);
    return out;
  }
  function searchTerms(query, { partial=false, exactTitle=false } = {}) {
    const original = termsFor(query);
    const groups = original.map((t,i) => ({term:t, variants:expandTerm(t, partial && i===original.length-1)}));
    const normalizedQuery = words(query).join(' ');
    // Las equivalencias de varias palabras se expanden juntas cuando aparece la frase.
    for (const group of equivalences.filter(g => g.some(v => v.includes(' ')))) {
      const trigger = group.find(v => (` ${normalizedQuery} `).includes(` ${v} `));
      if (!trigger) continue;
      const triggerTerms = words(trigger);
      const relevant = groups.find(g => triggerTerms.includes(g.term));
      if (!relevant) continue;
      for (const phrase of group) if (phrase !== trigger) {
        // No expandir a vocablos genéricos si solo existe una parte de la frase.
        const variants = words(phrase);
        if (!variants.every(hasTerm)) continue;
        variants.forEach(v => relevant.variants.set(v, Math.max(relevant.variants.get(v)||0,.55)));
      }
    }
    const all = new Map();
    for (const g of groups) for (const [v,w] of g.variants) all.set(v,Math.max(w,all.get(v)||0));
    if (!all.size) return { hits:[], groups, terms:original };
    for (const g of groups) {
      const df = Math.max(1,...[...g.variants.keys()].map(frequency));
      g.importance = 1 + Math.log((docs.length+1)/(df+1));
    }
    const hits = index.query(q => {
      for (const [term,weight] of all) q.term(term,{boost:weight*10,usePipeline:false});
    }).map(hit => {
      const found = new Set(Object.keys(hit.matchData.metadata));
      const covered = groups.filter(g => [...g.variants.keys()].some(v=>found.has(v)));
      const coverage = covered.reduce((n,g)=>n+g.importance*Math.max(...[...g.variants].filter(([v])=>found.has(v)).map(([,w])=>w)),0);
      return { ...hit, coverage, covered:covered.map(g=>g.term), exactTitle:exactTitle && normalize(docs[hit.ref]?.title)===normalizedQuery };
    });
    hits.sort((a,b)=>Number(b.exactTitle)-Number(a.exactTitle) || b.score*(1+.15*b.coverage)-a.score*(1+.15*a.coverage));
    return { hits, groups, terms:[...new Set([...original,...all.keys()])] };
  }
  // Mantener párrafos y líneas de código como unidades; limitar fragmentos largos.
  function passages(value) {
    const blocks=String(value??'').split(/\n+/).map(decodeText).filter(Boolean);
    const out=[];
    let buffer='';
    function flush(){if(buffer){out.push(buffer);buffer='';}}
    for (const block of blocks) {
      if (block.length>1050) {
        flush();
        let remaining=block;
        while(remaining.length>1050) {
          let end=remaining.lastIndexOf(' ',1050);
          if(end<500) end=1050;
          out.push(remaining.slice(0,end).trim());
          remaining=remaining.slice(end).trim();
        }
        buffer=remaining;
      } else if (buffer && buffer.length+block.length+1>1050) { flush(); buffer=block; }
      else buffer+=(buffer?'\n':'')+block;
    }
    flush(); return out;
  }
  function scorePassage(text,groups) {
    const bag=new Set(words(text));
    const matches=new Map();
    for(const g of groups) {
      let strength=0;
      for(const [v,w] of g.variants) if(bag.has(v)) strength=Math.max(strength,w);
      if(strength) matches.set(g.term,strength*g.importance);
    }
    return {matches, score:[...matches.values()].reduce((a,b)=>a+b,0)};
  }
  function selectSources(query,maxSources=3) {
    const {hits,groups}=searchTerms(query);
    const candidates=[];
    for(const hit of hits) {
      const doc=docs[hit.ref];
      if(!doc?.ai_source || !doc.excerpt || !doc.title || !doc.url) continue;
      const parts=passages(doc.excerpt).map((text,i)=>({text,i,...scorePassage(text,groups)}));
      if(!parts.length) continue;
      const evidence=parts.filter(p=>p.score>0).sort((a,b)=>b.score-a.score||a.i-b.i);
      // Los metadatos pueden localizar el artículo; el contexto siempre procede de su texto.
      const covered=new Set([...hit.covered,...evidence.flatMap(p=>[...p.matches.keys()])]);
      const best=evidence[0]?.score||0;
      if(!best && hit.coverage<.8) continue;
      candidates.push({doc,hit,covered,best,parts:evidence.length?evidence:[parts[0]],rank:hit.score*(1+.15*hit.coverage)});
    }
    if(!candidates.length) return [];
    const limit=Math.min(5,Math.max(1,maxSources));
    const highest=Math.max(...candidates.map(c=>c.rank),.001);
    const bestPassage=Math.max(...candidates.map(c=>c.best),1);
    const selected=[], seen=new Set();
    while(candidates.length && selected.length<limit) {
      const value=c=>.5*c.rank/highest+.25*c.best/bestPassage+.9*[...c.covered].filter(t=>!seen.has(t)).length/Math.max(1,groups.length);
      candidates.sort((a,b)=>value(b)-value(a));
      const c=candidates.shift();
      // Descartar coincidencias marginales si no aportan otro concepto de la pregunta.
      if(selected.length && c.rank<highest*.12 && ![...c.covered].some(t=>!seen.has(t))) continue;
      selected.push(c); c.covered.forEach(t=>seen.add(t));
    }
    const budget=Math.floor((7600-selected.reduce((n,c)=>n+decodeText(c.doc.title).length+16,0))/selected.length);
    return selected.map(c=>{
      const chosen=[], used=new Set(); let remaining=Math.max(0,budget);
      const candidates=c.parts.slice();
      while(candidates.length && remaining>100 && chosen.length<4) {
        const value=p=>p.score+1.3*[...p.matches.entries()].filter(([t])=>!used.has(t)).reduce((n,[,v])=>n+v,0);
        candidates.sort((a,b)=>value(b)-value(a)||a.i-b.i);
        const p=candidates.shift();
        if(chosen.some(q=>normalize(q.text)===normalize(p.text))) continue;
        if(p.text.length>remaining) continue;
        chosen.push(p); remaining-=p.text.length+5; p.matches.forEach((_,t)=>used.add(t));
      }
      if(!chosen.length) chosen.push({...c.parts[0],text:c.parts[0].text.slice(0,Math.max(0,budget))});
      const excerpt=chosen[0].text;
      chosen.sort((a,b)=>a.i-b.i);
      return {title:decodeText(c.doc.title),url:c.doc.url,excerpt,context:chosen.map(p=>p.text).join('\n…\n')};
    });
  }
  window.dylanMecaSearch = Object.freeze({ search:searchTerms, selectSources });
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, location.href);
      return /^https?:$/.test(url.protocol) ? url : null;
    } catch { return null; }
  }
  function decodeText(value) {
    // Decode only common HTML entities; never insert article content as HTML.
    return String(value ?? '').replace(/&(?:amp|lt|gt|quot|apos|nbsp|#39|#8217|#8220|#8221);/g,
      entity => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' ','&#39;':"'",'&#8217;':'’','&#8220;':'“','&#8221;':'”'})[entity])
      .replace(/\s+/g, ' ').trim();
  }
  function matches(token, terms) {
    const word = fold(token);
    return terms.some(term => word === term || (term.length >= 3 && word.startsWith(term)));
  }
  function highlight(node, text, terms) {
    let last = 0;
    for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
      if (!matches(match[0], terms)) continue;
      node.append(document.createTextNode(text.slice(last, match.index)), el('strong', 'search-hit__match', match[0]));
      last = match.index + match[0].length;
    }
    node.append(document.createTextNode(text.slice(last)));
  }
  function snippet(text, terms) {
    text = decodeText(text);
    if (text.length <= 230) return text;
    const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
    let best = 0, bestScore = 0;
    for (let i = 0; i < tokens.length; i++) {
      if (!matches(tokens[i][0], terms)) continue;
      const start = Math.max(0, tokens[i].index - 45);
      const found = words(text.slice(start, start + 220));
      const score = terms.reduce((n, term) => n + (found.some(w => matches(w, [term])) ? 4 : 0), 0)
        + Math.min(4, found.filter(w => matches(w, terms)).length);
      if (score > bestScore) { bestScore = score; best = start; }
    }
    if (best > 0 && text[best - 1] !== ' ') {
      const next = text.indexOf(' ', best);
      if (next !== -1) best = next + 1;
    }
    let end = Math.min(text.length, best + 230);
    if (end < text.length) {
      const prev = text.lastIndexOf(' ', end);
      if (prev > best + 80) end = prev;
    }
    return (best ? '… ' : '') + text.slice(best, end).trim() + (end < text.length ? ' …' : '');
  }
  function renderHit(doc, terms) {
    const url = safeUrl(doc.url);
    if (!url) return null;
    const article = el('article', 'search-hit');
    const meta = el('div', 'search-hit__meta');
    const icon = el('img', 'search-hit__favicon'); icon.src = favicon; icon.alt = ''; icon.width = 32; icon.height = 32;
    const site = el('div', 'search-hit__site');
    site.append(el('span', 'search-hit__name', siteName));
    const segments = url.pathname.split('/').filter(Boolean).map(part => {
      try { return decodeURIComponent(part); } catch { return part; }
    });
    const path = segments.slice(0, -1).join(' › ');
    const route = el('span', 'search-hit__url', url.hostname + (path ? ' › ' + path : segments.length ? ' › ' + segments[0] : ''));
    route.title = url.href; site.append(route); meta.append(icon, site); article.append(meta);
    const heading = el('h2', 'search-hit__title');
    const link = el('a', '', decodeText(doc.title) || url.pathname); link.href = url.href; heading.append(link); article.append(heading);
    const body = el('div', 'search-hit__body');
    const copy = el('div', 'search-hit__copy');
    const description = el('p', 'search-hit__excerpt');
    if (typeof doc.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(doc.date)) {
      const date = new Date(doc.date + 'T00:00:00Z');
      if (!isNaN(date)) {
        const time = el('time', 'search-hit__date', new Intl.DateTimeFormat('es', {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(date) + ' — ');
        time.dateTime = doc.date; description.append(time);
      }
    }
    highlight(description, snippet(doc.excerpt, terms), terms); copy.append(description);
    const tags = [...new Set([...(Array.isArray(doc.categories) ? doc.categories : []), ...(Array.isArray(doc.tags) ? doc.tags : [])])].filter(Boolean).slice(0, 4);
    if (tags.length) {
      const labels = el('div', 'search-hit__tags');
      tags.forEach(tag => labels.append(el('span', 'search-hit__tag', String(tag)))); copy.append(labels);
    }
    body.append(copy);
    const imageUrl = safeUrl(doc.teaser);
    if (imageUrl && /\.(?:avif|webp|png|jpe?g|gif|svg)$/i.test(imageUrl.pathname)) {
      const image = el('img', 'search-hit__image'); image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.src = imageUrl.href;
      image.addEventListener('error', () => image.remove(), {once:true}); body.append(image);
    }
    article.append(body); return article;
  }
  function init() {
    const input = document.querySelector('input#search');
    const results = document.getElementById('results');
    if (!input || !results) return;
    results.classList.add('search-results-modern');
    let previous = null;
    function search() {
      const value = input.value.trim();
      if (previous === value) return;
      previous = value;
      results.replaceChildren();
      if (!value) return;
      const started = performance.now();
      const { hits, terms } = searchTerms(value, {partial:true, exactTitle:true});
      const elapsed = (performance.now() - started) / 1000;
      const rendered = hits.map(hit => renderHit(docs[hit.ref], terms)).filter(Boolean);
      const count = el('p', 'results__found', `${rendered.length} ${rendered.length === 1 ? 'resultado encontrado' : 'resultados encontrados'} · ${elapsed.toLocaleString('es', {minimumFractionDigits:3,maximumFractionDigits:3})} s`);
      count.setAttribute('role', 'status'); results.append(count);
      if (!rendered.length) results.append(el('p', 'search-hit__empty', 'No se encontraron coincidencias. Prueba con otras palabras.'));
      else results.append(...rendered);
    }
    input.addEventListener('input', event => { if (!event.isComposing) search(); });
    input.addEventListener('compositionend', search);
    input.addEventListener('keyup', event => { if (!event.isComposing) search(); });
    search();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
