/* Sugerencias editoriales locales. Solo se carga desde la plantilla de posts. */
(() => {
  'use strict';
  const tracker = window.dylanMecaArticleContext;
  const overlay = document.querySelector('.search-content');
  const input = overlay?.querySelector('input#search');
  const form = input?.closest('form');
  if (!tracker || !form || !document.querySelector('[data-article-analytics]')) return;

  /* Adaptación local de Rossiello, Caputo, Basile y Semeraro (2019),
   * Modeling concepts and their relationships for corpus-based query auto-completion,
   * DOI 10.1515/comp-2019-0015, secciones 3.1–3.3.
   * El contexto de lectura sustituye a Qc, sin prefijo tecleado. Se usan pasajes
   * como documentos para un corpus pequeño, chunking morfológico ligero ES/EN
   * en vez de OpenNLP, y factores regularizados (no probabilidades calibradas).
   * No hay consultas, temas, plantillas ni relaciones temáticas predefinidas.
   */
  const fold = value => String(value || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const clean = value => String(value || '').normalize('NFC')
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s<>]+@[^\s<>]+/gi, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  const words = s => clean(s).split(/\s+/).filter(Boolean);
  const set = s => new Set(s.split(/\s+/));
  // Vocabulario exclusivamente gramatical: no contiene temas ni sugerencias.
  const stop = set('a al algo alguna algunas alguno algunos alla aqui asi aun bajo bastante cada casi cual cuales cuando cuanto desde donde dos durante e el ella ellas ello ellos entre era eran es esa esas ese eso esos esta estaban estan estar estas este esto estos fue fueron ha habia han hasta hay la las le les lo los mas me mi mientras mis misma mismo muchas mucho muy nada nadie ni no nos nuestra nuestro o otra otras otro otros parece parte pero poco porque primer primero puede pueden pues que quien quienes se sea segun ser si sido siempre sin sino sobre solo son su sus tambien tanto te tiene tienen toda todas todo todos tras tres tu tus u un una unas uno unos vez ya yo he hace hacen hecho mejor peor gente personas manera forma caso casos tema cosas cosa ejemplo truco suele suelen simplemente normalmente realmente incluso quiza quizas acaso probablemente justamente especialmente tampoco apenas bastante todavia distinto distinta distintos distintas nuevo nueva poco menos and are as at be been by had has have he her his how i is it its on or our so that the their them then there these they this was we were what when where which who will would you your');
  const bridge = set('de del en con para por como of in with for to from like');
  const article = set('el la los las un una unos unas the a an');
  const verbs = set('hacer decir dije diria dirias dices dicho facilita facilitan dificulta dificultan mejora mejoran permite permiten ayuda ayudan utiliza utilizan desarrolla desarrollan suena suenan obtiene obtienen requiere requieren consigue consiguen usa usan muestra muestran incluye incluyen explica explican contiene contienen habla hablan escribe escribes escriben escribas lee leen lea leerlo dirias crees creo quiero quieres queremos debes deben puedes podemos van voy vamos da dan dio toma toman parece parecen pasa pasan empieza empiezan termina terminan cuesta cuestan necesita necesitan necesitas resulta resultan reacciona reaccionan distrae distraen distraiga distraigan requiere requiera requieran significa significan proporciona proporcionan ofrece ofrecen indica indican estudia administra analiza interpreta combina combinan realiza realizan genera generan conecta conectan detecta detectan instala instalan configura configuran calcula calculan aprende aprenden make makes use uses get gets let lets help helps need needs take takes say says write writes read reads can could should must');
  const key = word => fold(word);
  function useful(word) {
    const w = key(word);
    return w.length >= 2 && w.length <= 35 && /\p{L}/u.test(word) && !/\d{4,}/.test(word) && !stop.has(w) && !bridge.has(w) && !verbs.has(w);
  }
  // Lematización conservadora: las formas sólo se unen si la base existe en el corpus.
  const root = (w, vocab) => {
    if (w.length < 5) return w;
    for (const [suffix, replacement] of [['ces','z'],['es',''],['s','']]) {
      if (w.endsWith(suffix)) {
        const base = w.slice(0,-suffix.length)+replacement;
        if (base.length >= 4 && vocab.has(base)) return base;
      }
    }
    return w;
  };
  function kind(w, prev) {
    const k = key(w);
    if (bridge.has(k)) return 'P';
    if (article.has(k)) return 'D';
    if (!useful(w)) return 'X';
    if (/^[A-ZÁÉÍÓÚÑ][\p{L}\p{N}-]+$/u.test(w) && !/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+$/u.test(w)) return 'N';
    if (/(?:mente|ando|iendo|yendo|aban|abamos|arian|erian|irian|aste|iste|aremos|eremos|iremos)$/.test(k)) return 'X';
    // Infinitivo tras preposición: inicio de cláusula, no complemento nominal.
    if (/(?:ar|er|ir)$/.test(k) && k.length > 4 && (prev === 'P' || /^(?:escrib|aprend|configur|instal|utiliz|realiz|solucion|comprend|entend|consegu|permit|detect|calcul|analiz|mejor|aplic|conect|personaliz)/.test(k))) return 'X';
    return 'N';
  }
  const path = value => {
    try { return decodeURIComponent(new URL(value, location.origin).pathname).replace(/\/$/, ''); }
    catch (_) { return String(value || '').replace(/\/$/, ''); }
  };
  const canonicalText = value => clean(value).toLocaleLowerCase('es').trim();
  const stableId = value => {
    const slug = fold(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (slug) return slug.slice(0,90);
    let h = 2166136261;
    for (const c of value) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return 'topic-' + (h >>> 0).toString(16);
  };
  const segment = s => String(s || '').replace(/(?:https?:\/\/|www\.)\S+|[^\s<>]+@[^\s<>]+/gi,' ')
    .replace(/&(?:#\d+|#x[0-9a-f]+|[a-z]+);/gi,' ')
    .split(/[.!?;:,\n()[\]{}¿¡«»“”"/\\@|=+*<>`]/)
    .map(x => x.trim()).filter(x => x && !/^(?:\$|#\!|--|\s*\d+\s*$)/.test(x));
  const inc = (m,k,n=1) => m.set(k,(m.get(k)||0)+n);
  const intersect = (a,b) => [...a].filter(t=>b.has(t)).length;
  const avg = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  // Sintagmas nominales aproximados y sufijos de atrás hacia delante (§3.1).
  // Nunca se concatena texto de orígenes diferentes, ni se generan palabras nuevas.
  function phrases(text, metadata=false) {
    const result = new Map();
    function add(ws) {
      const value = canonicalText(ws.join(' '));
      if (!value || value.length > 90 || ws.length > 8 || !useful(ws[0]) || !useful(ws.at(-1)) || /\d{4,}/.test(value)) return;
      const count = ws.filter(useful).length;
      if (!count || (count === 1 && ws.length > 1)) return;
      if (!metadata && /(?:ad[oa]s?|id[oa]s?)$/.test(key(ws[0])) && (ws.length===1 || bridge.has(key(ws[1])))) return;
      inc(result,value);
    }
    function chunk(ts) {
      while (ts.length && !useful(ts.at(-1))) ts.pop();
      // Máximo cinco términos de contenido; preferir un sintagma completo.
      if (ts.length > 8 || ts.filter(useful).length > 5) {
        const cut = ts.findIndex((t,i)=>i>0 && bridge.has(key(t)));
        if (cut>0) {chunk(ts.slice(0,cut)); chunk(ts.slice(cut+1).filter((t,i)=>i!==0 || !article.has(key(t))));}
        else {for(let j=0;j<ts.length;j+=4) chunk(ts.slice(j,j+4));}
        return;
      }
      for (let i=0;i<ts.length;i++) if (useful(ts[i])) add(ts.slice(i));
    }
    for (const s of segment(text)) {
      const ts = words(s);
      let current=[], prior='X';
      const flush=()=>{if(current.length) chunk(current); current=[]; prior='X';};
      for (let i=0;i<ts.length;i++) {
        const w=ts[i], tag=kind(w,prior);
        if (tag==='N') {current.push(w); prior='N';}
        else if (tag==='P' && current.length && prior==='N' && i+1<ts.length && (kind(ts[i+1],'P')==='N' || (article.has(key(ts[i+1])) && kind(ts[i+2]||'','P')==='N'))) {current.push(w);prior='P';}
        else if (tag==='D' && prior==='P') {current.push(w);prior='D';}
        else flush();
      }
      flush();
      // Los metadatos editoriales ya son fragmentos seleccionados por el autor.
      if (metadata && ts.length<=8 && ts.every((w,i)=>kind(w,i?kind(ts[i-1],'X'):'X')!=='X')) add(ts);
    }
    return result;
  }

  let cached = null;
  function corpus() {
    const store = Array.isArray(window.store) ? window.store : [];
    if (cached && cached.store===store && cached.size===store.length) return cached;
    const raw=[];
    for (const doc of store) {
      if (!doc?.url || doc.ai_source===false) continue;
      const url=path(doc.url);
      const add=(text,meta=false)=>{if(typeof text==='string' && text.trim()) raw.push({url,text:text.slice(0,4000),meta});};
      add(doc.title,true);
      for(const text of [...(Array.isArray(doc.headings)?doc.headings:[]),...(Array.isArray(doc.tags)?doc.tags:[]),...(Array.isArray(doc.categories)?doc.categories:[])]) add(text,true);
      const excerpt=String(doc.excerpt||doc.description||'');
      // Mantener límites de párrafos; limitar únicamente pasajes patológicamente largos.
      for(const p of excerpt.split(/\n+/).filter(Boolean)) {
        const sentences=p.match(/[^.!?]+[.!?]*/g)||[p];
        let buffer='';
        for(const sentence of sentences) {if(buffer.length+sentence.length>1400 && buffer) {add(buffer);buffer='';} buffer+=' '+sentence;}
        add(buffer);
      }
    }
    const vocab=new Set(raw.flatMap(d=>words(d.text).filter(useful).map(key)));
    const norm=w=>root(key(w),vocab);
    const termCount=new Map(), phraseCount=new Map(), df=new Map();
    let total=0;
    const docs=raw.map(d=>{
      const seq=words(d.text); const pos=new Map();
      seq.forEach((w,i)=>{if(useful(w)){const t=norm(w);if(!pos.has(t))pos.set(t,[]);pos.get(t).push(i);inc(termCount,t);total++;}});
      for(const t of pos.keys())inc(df,t);
      const ps=phrases(d.text,d.meta);
      for(const [p,n] of ps)inc(phraseCount,p,n);
      return {...d,pos,ps,len:Math.max(1,[...pos.values()].reduce((n,v)=>n+v.length,0)),rawLen:seq.length};
    });
    return cached={store,size:store.length,docs,termCount,phraseCount,df,total:Math.max(1,total),norm};
  }
  function suggestions(context) {
    const c=corpus();
    const ownUrl=path(context.articleUrl);
    const own=c.store.find(d=>d?.url && path(d.url)===ownUrl);
    const title=own?.title || document.querySelector('article.page meta[itemprop="headline"]')?.content || '';
    const tags=Array.isArray(own?.tags)?own.tags:[];
    const terms = s=>new Set(words(s).filter(useful).map(c.norm));
    const pc=t=>( (c.termCount.get(t)||0)+.5 )/(c.total+.5*Math.max(1,c.termCount.size));
    const idf=t=>1+Math.log((c.docs.length+1)/((c.df.get(t)||0)+1));
    // A weighted bag of concepts: the recent selection/copy is evidence only.
    const signals=[...(context.signals||[]),{source:'article_context',text:[title,...tags].join(' '),blockId:context.blockId,weight:2}]
      .map(s=>({...s,ts:terms(s.text),normalized:' '+fold(clean(s.text))+' '})).filter(s=>s.ts.size && Number.isFinite(s.weight) && s.weight>0);
    const weights=new Map();
    for(const s of signals)for(const t of s.ts)inc(weights,t,s.weight/Math.sqrt(s.ts.size)*idf(t));
    const seeds=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,12);
    if (!seeds.length) return [];
    const denom=seeds.reduce((n,v)=>n+v[1],0);
    const qweights=new Map(seeds.map(([t,w])=>[t,w/denom]));
    // Local public passages cover new or unindexed content. No selection or
    // clipboard strings are ever used as candidate material.
    const local=(context.passages||[]).filter(p=>p?.text).slice(0,10).map(p=>{
      const seq=words(p.text);const pos=new Map();seq.forEach((w,i)=>{if(useful(w)){const t=c.norm(w);if(!pos.has(t))pos.set(t,[]);pos.get(t).push(i);}});
      return {url:ownUrl,text:p.text,blockId:p.blockId,local:true,meta:false,pos,ps:phrases(p.text),len:Math.max(1,[...pos.values()].reduce((n,v)=>n+v.length,0)),rawLen:seq.length};
    });
    // Dirichlet-smoothed term/document + collection factors (paper eq. 10).
    // μ is scaled for short blog passages, not the paper's Wikipedia abstracts.
    const mu=45, sigma=12;
    const lift=(t,d)=>Math.log(((d.pos.get(t)?.length||0)+mu*pc(t))/(d.len+mu)/pc(t));
    const docs=[...c.docs,...local];
    const rankedDocs=docs.map(d=>{
      let score=0,match=0;
      for(const [t,w] of qweights){score+=w*lift(t,d);if(d.pos.has(t))match+=w;}
      return {d,score:score+2*match+(d.local?.3:0),match};
    }).filter(x=>x.match>0).sort((a,b)=>b.score-a.score);
    const relevant=rankedDocs.slice(0,12);
    // Include the exact reading block even when the corpus retrieval prefers another post.
    for(const x of rankedDocs.filter(x=>x.d.local&&x.d.blockId===context.blockId))if(!relevant.includes(x))relevant.push(x);
    if(!relevant.length)return [];
    const pool=new Map();
    for(const {d} of relevant)for(const [text,n] of d.ps){
      const ts=terms(text);if(!ts.size)continue;
      const id=stableId(text);let p=pool.get(id);
      if(!p){p={id,text,ts,support:0,meta:false};pool.set(id,p);}
      p.support+=n;p.meta ||= d.meta;
    }
    function proximity(a,b,d){
      const x=d.pos.get(a),y=d.pos.get(b);if(!x||!y||a===b)return 0;
      let i=0,j=0,min=Infinity;
      while(i<x.length&&j<y.length){min=Math.min(min,Math.abs(x[i]-y[j]));if(x[i]<y[j])i++;else j++;}
      return Math.exp(-min*min/(2*sigma*sigma));
    }
    const maxDocScore=relevant[0].score;
    const docWeights=relevant.map(({score})=>Math.exp(clamp(score-maxDocScore,-15,0)));
    const sumDocWeight=docWeights.reduce((a,b)=>a+b,0);
    const ranked=[];
    for(const p of pool.values()){
      const ts=[...p.ts];
      let direct=0, primary=null;
      for(const s of signals){
        const overlap=intersect(p.ts,s.ts)/p.ts.size;
        const exact=s.normalized.includes(' '+fold(p.text)+' ');
        const contribution=s.weight*(overlap*(exact?1.2:.7));
        if(!primary||contribution>primary.value)primary={source:s.source,blockId:s.blockId,value:contribution};
        direct=Math.max(direct,contribution);
      }
      let joint=0, cross=0, covered=0, other=false;
      for(let i=0;i<relevant.length;i++){
        const d=relevant[i].d,w=docWeights[i]/sumDocWeight;
        const occurrence=d.ps.get(p.text)||0;
        if(!occurrence)continue;
        // φ(t,d)−φ(t): term/document relevance versus corpus background.
        const termFactor=avg(ts.map(t=>lift(t,d)));
        // φ(np,d): smoothed noun phrase frequency, with corpus frequency prior.
        const phraseFactor=Math.log1p(occurrence*40/(d.len+10));
        // φ(X,d): Gaussian proximity of context and candidate concepts.
        let global=0;
        for(const [q,qw] of qweights)global+=qw*avg(ts.map(t=>q===t?1:proximity(q,t,d)));
        cross+=w*global;covered+=w;
        joint+=w*(1.1*termFactor+.8*phraseFactor+3.5*global);
        other ||= d.url!==ownUrl;
      }
      if(!covered || (!direct && cross<.035))continue;
      // Length normalization and evidence from editorial metadata; no topic rules.
      const specificity=avg(ts.map(t=>idf(t)));
      const multi=ts.length>1? 1.1+Math.min(3,ts.length-1)*.22 : -1.2;
      // Adjetivos aislados y participios suelen ser consultas incompletas.
      const isolatedModifier=ts.length===1&&!p.meta&&/(?:ad[oa]s?|id[oa]s?|os[oa]s?|iv[oa]s?|ic[oa]s?|ent[eo]s?)$/.test(fold(p.text)) ? 1.3 : 0;
      const natural=p.meta?.65:0;
      p.score=direct*.48+joint+2*cross-isolatedModifier+Math.log1p(covered*6)*.65+multi+natural+specificity*.13+Math.log1p(p.support)*.12+(other?.2:0);
      if(ts.length===1 && p.text.length<4)p.score-=.6;
      p.source=primary?.value>0?primary.source:'reading_position';p.blockId=primary?.value>0?(primary.blockId||context.blockId):context.blockId;
      ranked.push(p);
    }
    ranked.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
    const finalists=ranked.slice(0,36);
    // Verify against the actual search engine, not AI or a parallel search UI.
    if(typeof window.dylanMecaSearch?.search==='function')for(const p of finalists){
      try{
        const r=window.dylanMecaSearch.search(p.text,{partial:false,exactTitle:true});
        const hits=r.hits||[];
        const top=hits[0];
        const coverage=top&&Array.isArray(top.covered)&&Array.isArray(r.groups)&&r.groups.length?top.covered.length/r.groups.length: hits.length? .5:0;
        p.score+=hits.length? .65+coverage*.65:-4;
        if(hits.some(h=>c.store[h.ref]?.url&&path(c.store[h.ref].url)!==ownUrl))p.score+=.5;
        if(!hits.length)p.invalid=true;
      }catch(_){/* corpus ranking remains available */}
    }
    const chosen=[];
    // MMR: select relevance minus redundancy, rejecting contained paraphrases.
    while(chosen.length<4){
      let best=null,bestScore=-Infinity;
      for(const p of finalists){
        if(p.invalid||chosen.includes(p))continue;
        const similarities=chosen.map(q=>{const n=intersect(p.ts,q.ts);return {contain:n/Math.min(p.ts.size,q.ts.size),jaccard:n/(p.ts.size+q.ts.size-n)};});
        if(similarities.some(v=>v.contain>=.8))continue;
        const score=p.score-2.2*Math.max(0,...similarities.map(v=>v.jaccard));
        if(score>bestScore || (score===bestScore&&p.id.localeCompare(best.id)<0)){best=p;bestScore=score;}
      }
      if(!best)break;chosen.push(best);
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
