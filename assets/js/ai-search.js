/* Vista general remota, independiente de Lunr y de #results. Sin modelos locales. */
const TURNSTILE_SITE_KEY = '0x4AAAAAAGvbB6P2S6lmXu8P';
const panel = document.getElementById('ai-overview');
const input = panel?.closest('.search-content__inner-wrap')?.querySelector('input#search');
const norm = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const stop = new Set('como que cual cuales quien donde cuando para por con sin una uno unos unas los las del de al el la es son se un en y o a mi me su sus tu tus lo le les hay puedo puedes hacer saber sobre quiero aprender necesito explica explicar dime blog informacion desde acerca'.split(' '));
const tokens = s => (norm(s).match(/[\p{L}\p{N}]+/gu) || []).filter(t => t.length > 1 && !stop.has(t));
const stem = t => t.length > 5 ? t.replace(/(?:es|s)$/,'') : t;
const words = s => tokens(s).map(stem);
function clean(s) {
  return String(s ?? '').replace(/&(?:nbsp|amp|quot|lt|gt|apos|#39);/g, x => ({'&nbsp;':' ','&amp;':'&','&quot;':'"','&lt;':'<','&gt;':'>','&apos;':"'",'&#39;':"'"}[x])).replace(/\s+/g,' ').trim();
}
function selectSources(query, docs, maxSources) {
  const q = [...new Set(words(query))];
  if (!q.length) return [];
  const ranked = [];
  for (const doc of docs) {
    if (!doc?.ai_source || !doc.excerpt || !doc.title || !doc.url) continue;
    const title = clean(doc.title), text = clean(doc.excerpt), titleWords = new Set(words(title));
    const raw = text.split(' '), pieces = [];
    for (let i = 0; i < raw.length; i += 120) {
      const excerpt = raw.slice(i, i + 160).join(' '), contentWords = new Set(words(excerpt));
      const titleHits = q.filter(t => titleWords.has(t)).length;
      const bodyHits = q.filter(t => contentWords.has(t)).length;
      const hits = q.filter(t => titleWords.has(t) || contentWords.has(t)).length;
      if (hits >= Math.max(1, Math.ceil(q.length * 0.4))) {
        pieces.push({excerpt, score: (3 * titleHits + 2 * bodyHits + hits) / q.length});
      }
      if (i + 160 >= raw.length) break;
    }
    pieces.sort((a,b) => b.score - a.score);
    if (pieces.length) ranked.push({title, url:doc.url, excerpt:pieces[0].excerpt, context:pieces.slice(0,2).map(p=>p.excerpt).join('\n…\n'), score:pieces[0].score});
  }
  ranked.sort((a,b) => b.score-a.score);
  const best = ranked[0]?.score || 0;
  return ranked.filter(s => s.score >= best * 0.45).slice(0,maxSources);
}
// Renderizado limitado de Markdown. Nunca se interpreta HTML del modelo.
function inline(parent, text) {
  const re = /(\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\n]+)\*)/g;
  let last=0;
  for (const m of text.matchAll(re)) {
    parent.append(document.createTextNode(text.slice(last,m.index)));
    const el=document.createElement(m[2] ? 'strong' : m[3] ? 'code' : 'em');
    el.textContent=m[2] ?? m[3] ?? m[4]; parent.append(el); last=m.index+m[0].length;
  }
  parent.append(document.createTextNode(text.slice(last)));
}
function renderMarkdown(parent, text) {
  parent.replaceChildren(); let list=null;
  for (const raw of text.split(/\r?\n/)) {
    const line=raw.trim(); if (!line) { list=null; continue; }
    const bullet=line.match(/^(?:([-*+])\s+|(\d+)\.\s+)(.+)$/);
    if (bullet) {
      const tag=bullet[1]?'UL':'OL';
      if (!list || list.tagName!==tag) { list=document.createElement(tag.toLowerCase()); parent.append(list); }
      const li=document.createElement('li'); inline(li,bullet[3]); list.append(li); continue;
    }
    list=null;
    const heading=line.match(/^#{1,6}\s+(.+)$/);
    const el=document.createElement(heading?'h3':'p'); inline(el,heading?heading[1]:line); parent.append(el);
  }
}
if (panel && input) init(panel, input);
function init(panel, input) {
  const pick = name => panel.querySelector(`.ai-overview__${name}`);
  const ui = Object.fromEntries(['status','start','stop','layout','answer','sources','source-list','expand'].map(n=>[n,pick(n)]));
  const minLength = Math.max(4, Number(panel.dataset.minLength) || 4);
  const debounce = Math.max(750, Number(panel.dataset.debounce) || 1500);
  const maxSources = Math.min(5, Math.max(1, Number(panel.dataset.maxSources) || 3));
  const endpoint = panel.dataset.endpoint;
  const overlay = panel.closest('.search-content');
  const isOpen = () => !overlay || overlay.classList.contains('is--visible');
  const query = () => input.value.trim().replace(/\s+/g,' ').slice(0,300);
  const valid = q => (q.match(/[\p{L}\p{N}]/gu) || []).length >= minLength;
  const cache = new Map(); // No se conservan consultas en disco.
  let timer, controller, revision=0, lastQuery='', composing=false, visible=isOpen();
  function busy(on) { panel.classList.toggle('is-busy',on); ui.stop.hidden=!on; }
  function state(message,retry=false) { ui.status.textContent=message; ui.start.hidden=!retry; }
  function clearAnswer() {
    ui.layout.hidden=true; ui.sources.hidden=true; ui.layout.classList.remove('has-sources');
    ui.answer.replaceChildren(); ui['source-list'].replaceChildren(); ui.expand.hidden=true;
    ui.answer.classList.remove('is-collapsed'); ui.expand.setAttribute('aria-expanded','false');
    ui.expand.querySelector('span').textContent='Mostrar más';
  }
  function cancel() { clearTimeout(timer); revision++; controller?.abort(); controller=undefined; busy(false); }
  function reset() { clearAnswer(); panel.hidden=true; state(''); }
  function safeUrl(value) {
    try { const u=new URL(value,location.href); return u.origin===location.origin && /^https?:$/.test(u.protocol)?u.href:null; } catch { return null; }
  }
  function updateExpand() {
    if (ui.layout.hidden || panel.hidden || !isOpen() || ui.expand.getAttribute('aria-expanded')==='true') return;
    ui.answer.classList.add('is-collapsed');
    const overflow=ui.answer.scrollHeight>ui.answer.clientHeight+2;
    ui.expand.hidden=!overflow; if(!overflow) ui.answer.classList.remove('is-collapsed');
  }
  function render(data) {
    busy(false); clearAnswer(); state(''); renderMarkdown(ui.answer,data.answer);
    for (const [i,s] of data.sources.entries()) {
      const url=safeUrl(s.url); if(!url) continue;
      const link=document.createElement('a'); link.href=url; link.className='ai-overview__source';
      for (const [cls,text] of [['domain',`[${i+1}] ${location.hostname}`],['title',s.title],['excerpt',s.excerpt.length>165?s.excerpt.slice(0,162).trimEnd()+'…':s.excerpt]]) {
        const span=document.createElement('span'); span.className=`ai-overview__source-${cls}`; span.textContent=text; link.append(span);
      }
      ui['source-list'].append(link);
    }
    ui.sources.hidden=!ui['source-list'].children.length;
    ui.layout.classList.toggle('has-sources',!ui.sources.hidden); ui.layout.hidden=false;
    requestAnimationFrame(updateExpand);
  }
  let turnstileLoader;
  function loadTurnstile() {
    if (turnstileLoader) return turnstileLoader;
    if (typeof window.turnstile?.render === 'function') {
      return Promise.resolve(window.turnstile);
    }
    turnstileLoader = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const callbackName = 'dylanMecaTurnstileLoaded';
      let settled = false;
      function finish(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        delete window[callbackName];
        if (error) {
          script.remove();
          reject(error);
        } else {
          resolve(window.turnstile);
        }
      }
      const timeout = setTimeout(() => finish(new Error('Tiempo de carga de Turnstile agotado')), 30000);
      window[callbackName] = () => {
        if (typeof window.turnstile?.render !== 'function') {
          finish(new Error('Turnstile no disponible'));
          return;
        }
        finish();
      };
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=' + callbackName;
      script.async = true;
      script.onerror = () => finish(new Error('Turnstile no disponible'));
      document.head.appendChild(script);
    }).catch(error => {
      turnstileLoader = undefined;
      throw error;
    });
    return turnstileLoader;
  }
  function verifyTurnstile(signal) {
    return new Promise((resolve, reject) => {
      let widget, api, finished = false;
      const container = document.createElement('div');
      ui.status.after(container);
      function finish(error, token) {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', onAbort);
        try { if (widget != null) api.remove(widget); }
        catch (e) { console.warn('Turnstile cleanup', e); }
        container.remove();
        if (error) reject(error); else resolve(token);
      }
      function onAbort() { finish(new Error('Verificación cancelada')); }
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, {once:true});
      loadTurnstile().then(instance => {
        if (finished) return;
        api = instance;
        widget = api.render(container, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'dark',
          language: 'es',
          appearance: 'interaction-only',
          execution: 'render',
          action: 'ai_search',
          retry: 'never',
          'response-field': false,
          callback: token => finish(null, token),
          'error-callback': () => { finish(new Error('Verificación fallida')); return true; },
          'expired-callback': () => finish(new Error('Verificación expirada')),
          'timeout-callback': () => finish(new Error('Tiempo de verificación agotado'))
        });
        if (finished && widget != null) { try { api.remove(widget); } catch {} }
      }).catch(error => finish(error));
    });
  }
  async function run(q) {
    if (!isOpen() || q!==query() || !valid(q)) return;
    const sources=selectSources(q,Array.isArray(window.store)?window.store:[],maxSources).filter(s=>safeUrl(s.url));
    if (!sources.length) { reset(); return; }
    const context=sources.map((s,i)=>`[${i+1}] ${s.title}\n${s.context}`).join('\n\n').slice(0,10000);
    const key=JSON.stringify([q,context]);
    if(cache.has(key)) { render(cache.get(key)); return; }
    const id=++revision, abort=new AbortController(); controller=abort;
    let timedOut=false;
    let timeout=setTimeout(()=>{timedOut=true;abort.abort();},120000);
    busy(true); state('Preparando búsqueda inteligente…');
    try {
      const token=await verifyTurnstile(abort.signal);
      if(id!==revision || !isOpen()) return;
      if(abort.signal.aborted) throw new Error('Verificación cancelada');
      clearTimeout(timeout);
      timeout=setTimeout(()=>{timedOut=true;abort.abort();},45000);
      state('Generando una respuesta con IA…');
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',body:JSON.stringify({query:q,context,token}),signal:abort.signal});
      if (id!==revision || !isOpen()) return;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data=await response.json();
      if (id!==revision || !isOpen()) return;
      if(typeof data.answer!=='string' || !data.answer.trim()) throw new Error('Respuesta vacía');
      const result={answer:data.answer.trim().slice(0,12000),sources};
      cache.set(key,result); if(cache.size>25) cache.delete(cache.keys().next().value);
      render(result);
    } catch(error) {
      if (id!==revision || !isOpen()) return;
      clearAnswer(); state(timedOut?'La IA tardó demasiado. Los resultados normales siguen disponibles.':'La IA no está disponible temporalmente. Los resultados normales siguen disponibles.',true);
      busy(false);
    } finally { clearTimeout(timeout); if(id===revision) controller=undefined; }
  }
  function schedule(force=false) {
    if(composing || !isOpen()) return;
    const q=query(); if(!force && q===lastQuery) return;
    cancel(); lastQuery=q; reset(); if(!valid(q)) return;
    // No enviar solicitudes sin fuentes relevantes ni consultas demasiado cortas.
    panel.hidden=false; state('Preparando búsqueda inteligente…');
    timer=setTimeout(()=>void run(q),force?0:debounce);
  }
  input.addEventListener('input',()=>schedule()); input.addEventListener('keyup',()=>schedule());
  input.addEventListener('compositionstart',()=>{composing=true;cancel();});
  input.addEventListener('compositionend',()=>{composing=false;schedule(true);});
  ui.start.addEventListener('click',()=>schedule(true));
  ui.stop.addEventListener('click',()=>{cancel();clearAnswer();state('IA detenida.',true);});
  ui.expand.addEventListener('click',()=>{const expanded=ui.expand.getAttribute('aria-expanded')==='true';ui.expand.setAttribute('aria-expanded',String(!expanded));ui.answer.classList.toggle('is-collapsed',expanded);ui.expand.querySelector('span').textContent=expanded?'Mostrar más':'Mostrar menos';});
  window.addEventListener('resize',updateExpand);
  if(overlay) new MutationObserver(()=>{const open=isOpen();if(open===visible)return;visible=open;if(!open){cancel();lastQuery='';reset();}else schedule(true);}).observe(overlay,{attributes:true,attributeFilter:['class']});
  window.addEventListener('pagehide',cancel); window.addEventListener('pageshow',e=>{if(e.persisted&&isOpen())schedule(true);});
  if(isOpen())schedule(true);
}
