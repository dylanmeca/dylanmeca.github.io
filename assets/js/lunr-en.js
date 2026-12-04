---
layout: none
---

(function () {
  'use strict';
  const docs = Array.isArray(window.store) ? window.store : [];
  const siteName = {{ site.title | default: 'Blog' | jsonify }};
  const favicon = {{ '/favicon.ico' | relative_url | jsonify }};
  const fold = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = value => fold(value).match(/[\p{L}\p{N}]+/gu) || [];
  const normalize = value => words(Array.isArray(value) ? value.join(' ') : value).join(' ');
  const index = lunr(function () {
    this.ref('id');
    this.field('title', { boost: 8 });
    this.field('categories', { boost: 4 });
    this.field('tags', { boost: 4 });
    this.field('excerpt');
    // Spanish-friendly accent folding; avoid English-only stemming/stop words.
    this.pipeline.reset();
    this.searchPipeline.reset();
    docs.forEach((doc, id) => this.add({ id, title: normalize(doc.title),
      categories: normalize(doc.categories), tags: normalize(doc.tags), excerpt: normalize(doc.excerpt) }));
  });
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
    const clearButton = input.form?.querySelector('.search-field__clear');
    if (clearButton) {
      const syncClear = () => { clearButton.hidden = input.value.length === 0; };
      input.addEventListener('input', syncClear);
      input.addEventListener('keyup', syncClear);
      window.addEventListener('pageshow', syncClear);
      clearButton.addEventListener('click', () => {
        input.value = '';
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      syncClear();
    }
    let previous = null;
    function search() {
      const value = input.value.trim();
      if (previous === value) return;
      previous = value;
      const terms = [...new Set(words(value))].slice(0, 20);
      results.replaceChildren();
      if (!terms.length) return;
      const started = performance.now();
      const hits = index.query(q => terms.forEach(term => {
        q.term(term, { boost: 10, usePipeline: false });
        q.term(term, { boost: 2, usePipeline: false, wildcard: lunr.Query.wildcard.TRAILING });
        if (term.length >= 4) q.term(term, { boost: 0.3, usePipeline: false, editDistance: 1 });
      }));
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
