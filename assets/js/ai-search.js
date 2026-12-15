/* Vista general remota: recuperación compartida con Lunr, sin modelos locales. */
import { highlightRouge } from './ai-code-highlight.js';
const TURNSTILE_SITE_KEY = '0x4AAAAAAGvbB6P2S6lmXu8P';
const panel = document.getElementById('ai-overview');
const input = panel?.closest('.search-content__inner-wrap')?.querySelector('input#search');
// Markdown de la respuesta: nodos DOM seguros; no se interpreta HTML del modelo.
function inline(parent, text) {
  const re = /(\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\n]+)\*)/g;
  let last=0;
  for (const m of text.matchAll(re)) {
    parent.append(document.createTextNode(text.slice(last,m.index)));
    const el=document.createElement(m[2] ? 'strong' : m[3] ? 'code' : 'em');
    if (m[3] !== undefined) el.textContent=m[3];
    else inline(el,m[2] ?? m[4]);
    parent.append(el); last=m.index+m[0].length;
  }
  parent.append(document.createTextNode(text.slice(last)));
}
function renderMarkdown(parent, text) {
  parent.replaceChildren();
  const lines=text.split(/\r?\n/);
  const fencePattern=/^(`{3,}|~{3,})\s*([\w.+#-]*)\s*$/;
  const bulletPattern=/^(?:([-*+])\s+|(\d+)\.\s+)(.+)$/;
  const headingPattern=/^(#{1,6})\s+(.+)$/;
  const quotePattern=/^>\s?/;
  const rulePattern=/^(?:\*\s*){3,}$|^(?:-\s*){3,}$|^(?:_\s*){3,}$/;
  const cells=line=>line.trim().replace(/^\|/,'').replace(/(?<!\\)\|$/,'').split(/(?<!\\)\|/).map(v=>v.trim().replace(/\\\|/g,'|'));
  const tableAt=i=>lines[i]?.includes('|') && lines[i+1]?.includes('|') && cells(lines[i]).length===cells(lines[i+1]).length && cells(lines[i+1]).every(v=>/^:?-{3,}:?$/.test(v));
  let list=null, paragraph=null;
  for (let i=0;i<lines.length;i++) {
    const raw=lines[i], line=raw.trim();
    const fence=line.match(fencePattern);
    if (fence) {
      list=null; paragraph=null;
      const block=document.createElement('div');
      block.className='highlighter-rouge';
      const highlight=document.createElement('div'); highlight.className='highlight';
      const pre=document.createElement('pre'); pre.className='highlight';
      const code=document.createElement('code');
      const language=fence[2].toLowerCase();
      if (language) block.classList.add('language-'+language);
      const body=[];
      while (++i<lines.length) {
        const closing=lines[i].trim().match(/^(`{3,}|~{3,})$/);
        if (closing && closing[1][0]===fence[1][0] && closing[1].length>=fence[1].length) break;
        body.push(lines[i]);
      }
      code.textContent=body.join('\n');
      highlightRouge(code,language);
      pre.append(code); highlight.append(pre); block.append(highlight); parent.append(block);
      continue;
    }
    if (!line) { list=null; paragraph=null; continue; }
    if (rulePattern.test(line)) { list=null; paragraph=null; parent.append(document.createElement('hr')); continue; }
    if (tableAt(i)) {
      list=null; paragraph=null;
      const table=document.createElement('table'), head=document.createElement('thead'), body=document.createElement('tbody');
      const labels=cells(raw), alignment=cells(lines[++i]);
      function row(target,values,tag) {
        const tr=document.createElement('tr');
        for (let n=0;n<labels.length;n++) {
          const cell=document.createElement(tag);
          if (alignment[n].endsWith(':')) cell.style.textAlign=alignment[n].startsWith(':')?'center':'right';
          else if (alignment[n].startsWith(':')) cell.style.textAlign='left';
          inline(cell,values[n] || ''); tr.append(cell);
        }
        target.append(tr);
      }
      row(head,labels,'th');
      while (i+1<lines.length && lines[i+1].trim() && lines[i+1].includes('|') && cells(lines[i+1]).length===labels.length && !fencePattern.test(lines[i+1].trim())) row(body,cells(lines[++i]),'td');
      table.append(head,body); parent.append(table); continue;
    }
    if (quotePattern.test(line)) {
      list=null; paragraph=null;
      const quote=document.createElement('blockquote'), quoted=[];
      do { quoted.push(lines[i].trim().replace(quotePattern,'')); i++; }
      while(i<lines.length && quotePattern.test(lines[i].trim()));
      i--; renderMarkdown(quote,quoted.join('\n')); parent.append(quote); continue;
    }
    const bullet=line.match(bulletPattern);
    if (bullet) {
      paragraph=null;
      const tag=bullet[1]?'UL':'OL';
      if (!list || list.tagName!==tag) {
        list=document.createElement(tag.toLowerCase());
        if (tag==='OL' && Number(bullet[2])!==1) list.start=Number(bullet[2]);
        parent.append(list);
      }
      const li=document.createElement('li'); inline(li,bullet[3]); list.append(li); continue;
    }
    list=null;
    const heading=line.match(headingPattern);
    if (heading) {
      paragraph=null;
      // The panel already has an h2: generated headings use subordinate blog styles.
      const el=document.createElement('h'+Math.min(6,Math.max(3,heading[1].length+2)));
      inline(el,heading[2]); parent.append(el); continue;
    }
    if (!paragraph) { paragraph=document.createElement('p'); parent.append(paragraph); }
    else paragraph.append(document.createTextNode(' '));
    inline(paragraph,line);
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
    if (!window.dylanMecaSearch) {
      state('El índice de búsqueda no está disponible. Recarga la página.',true); return;
    }
    const sources=window.dylanMecaSearch.selectSources(q,maxSources).filter(s=>safeUrl(s.url));
    if (!sources.length) { state('No se encontraron artículos relevantes para responder esta consulta.'); return; }
    const context=sources.map((s,i)=>`[${i+1}] ${s.title}\n${s.context}`).join('\n\n');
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
