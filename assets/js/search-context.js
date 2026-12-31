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
  // Analizador morfológico clásico: paradigmas verbales, evidencia léxica del
  // corpus y reglas de sintagmas. El vocabulario auxiliar es gramatical, no
  // contiene consultas ni asociaciones temáticas.
  const commonLemmas = set('ser estar haber tener hacer decir poder querer deber ir venir ver dar saber poner salir traer caer oir leer escribir tomar resolver volver mover dormir sentir pedir seguir elegir encontrar pensar contar mostrar entender perder comenzar empezar cerrar abrir conocer parecer crear usar utilizar cambiar aprender enseñar estudiar analizar aplicar realizar conseguir permitir necesitar lograr buscar encontrar desarrollar obtener ofrecer proporcionar generar construir preparar trabajar llevar dejar pasar llegar llamar explicar incluir contener combinar determinar considerar interpretar compartir mejorar instalar configurar solucionar detectar calcular');
  const auxiliaries = set('ser estar haber poder querer deber tener ir venir hacer decir parecer');
  const discourse = set('fin efecto respecto relacion caso sentido modo manera forma razon motivo proposito objetivo lugar vez punto parte tipo tipos resto conjunto cantidad serie suerte efecto consecuencia');
  const weakModifiers = set('mejor mejores peor peores mayor mayores menor menores buen buenos buena buenas gran grandes nuevo nuevos nueva nuevas mismo mismos misma mismas otro otros otra otras cierto cierta ciertos ciertas diversos diversas varios varias algunos algunas diferentes distintos distintas determinadas determinados');
  const grammatical = set('cuyo cuya cuyos cuyas cual cuales cuanto cuanta cuantos cuantas quien quienes aunque mientras porque sino pues asimismo ademas obstante embargo tanto mediante segun conforme excepto salvo hacia ante contra durante mediante acerca alrededor junto lejos cerca');
  let verbIndex = new Map(), nominalEvidence = new Set(), observed = new Map();
  let namedSpans = new Map(), namedTokens = new Map();
  function collectNames(raw){
    namedSpans=new Map();namedTokens=new Map();
    // Capitalized multiword names/titles, inferred from public documents.
    const cap=w=>/^\p{Lu}[\p{L}\p{M}\p{N}-]*$/u.test(w);
    for(const d of raw)for(const sentence of segment(d.text)){
      const ts=words(sentence);
      for(let i=0;i<ts.length;i++){
        if(!cap(ts[i]))continue;
        let j=i+1,n=1;
        while(j<ts.length&&j-i<8){
          if(cap(ts[j])){n++;j++;continue;}
          if((bridge.has(key(ts[j]))||article.has(key(ts[j])))&&cap(ts[j+1]||'')){j++;continue;}
          break;
        }
        if(n<2)continue;
        const span=ts.slice(i,j),id=span.map(key).join(' ');
        namedSpans.set(id,span.join(' '));
        for(const w of span){
          const k=key(w), row=entry(languageModel?.lex,k);
          // Common nouns (e.g. datos) remain available as independent concepts.
          if(!cap(w)||stop.has(k)||bridge.has(k)||row&&((row.NOUN||0)+(row.ADJ||0))>(row.PROPN||0))continue;
          if(!namedTokens.has(k))namedTokens.set(k,new Set());namedTokens.get(k).add(id);
        }
        i=j-1;
      }
    }
  }
  function intactNames(ks){
    const seq=' '+ks.join(' ')+' ';
    return ks.every(k=>!namedTokens.has(k)||[...namedTokens.get(k)].some(n=>seq.includes(' '+n+' ')));
  }
  function hasName(ks){const seq=' '+ks.join(' ')+' ';return [...namedSpans.keys()].some(n=>seq.includes(' '+n+' '));}

  const regularEndings = {
    ar:'o as a amos ais an e es emos eis en aba abas abamos abais aban e aste o amos asteis aron ara aras aramos arais aran ase ases asemos aseis asen are ares aremos areis aren aria arias ariamos ariais arian ando',
    er:'o es e emos eis en a as amos ais an ia ias iamos iais ian i iste io imos isteis ieron iera ieras ieramos ierais ieran iese ieses iesemos ieseis iesen eria erias eriamos eriais erian iendo',
    ir:'o es e imos is en a as amos ais an ia ias iamos iais ian i iste io imos isteis ieron iera ieras ieramos ierais ieran iese ieses iesemos ieseis iesen iria irias iriamos iriais irian iendo'
  };
  function prepareMorphology(raw) {
    verbIndex=new Map();nominalEvidence=new Set();observed=new Map();collectNames(raw);
    const lemmas=new Set(commonLemmas);
    for(const d of raw)for(const part of segment(d.text)){
      const ts=words(part);for(let i=0;i<ts.length;i++){
        const k=key(ts[i]),prev=key(ts[i-1]||'');
        if(!observed.has(k))observed.set(k,ts[i]);
        if(article.has(prev)&&prev!=='a'&&!stop.has(k)&&!weakModifiers.has(k))nominalEvidence.add(k);
        if(/^[a-zñ]{4,}(?:ar|er|ir)$/.test(k)&&!nominalEvidence.has(k)&&
          (['para','puede','pueden','debe','deben','suele','suelen','a','como','que','y','e'].includes(prev)||i===0))lemmas.add(k);
      }
    }
    const add=(form,lemma)=>{if(!verbIndex.has(form))verbIndex.set(form,new Set());verbIndex.get(form).add(lemma);};
    for(const lemma of lemmas){
      const ending=lemma.slice(-2), stem=lemma.slice(0,-2);
      if(!regularEndings[ending]||stem.length<2)continue;
      add(lemma,lemma);
      const stems=new Set([stem]);
      // Alternancias vocálicas productivas (e/ie, o/ue, e/i).
      for(const [v,to] of [['e','ie'],['o','ue'],['e','i'],['u','ue']]){
        const i=stem.lastIndexOf(v);if(i>=0)stems.add(stem.slice(0,i)+to+stem.slice(i+1));
      }
      for(const base of stems)for(const end of regularEndings[ending].split(' '))add(base+end,lemma);
      for(const end of ['a','as','an','amos','ais','e','es','en','emos','eis']){
        if(stem.endsWith('c'))add(stem.slice(0,-1)+'qu'+end,lemma);
        if(stem.endsWith('g'))add(stem+'u'+end,lemma);
        if(stem.endsWith('z'))add(stem.slice(0,-1)+'c'+end,lemma);
      }
    }
    // Paradigmas irregulares de palabras funcionales, no temas del blog.
    for(const [lemma,forms] of Object.entries({ser:'soy eres es somos sois son sea seas sean seamos fue fueron era eran',estar:'estoy estas esta estan estamos este estes esten',haber:'he has ha han hemos haya hayan hubo',tener:'tengo tienes tiene tienen tenga tengan',ir:'voy vas va van vamos vaya vayan',hacer:'hago hace hacen haga hagan',decir:'digo dice dicen diga digan',dar:'doy da dan de den',ver:'veo ve ven vea vean',poder:'puedo puede pueden pueda puedan',querer:'quiero quiere quieren quiera quieran'}))for(const f of forms.split(' '))add(f,lemma);
  }
  function adjective(w) {
    const k=key(w);
    return weakModifiers.has(k)||/(?:os[oa]s?|iv[oa]s?|ic[oa]s?|ari[oa]s?|al(?:es)?|able(?:s)?|ible(?:s)?|ad[oa]s?|id[oa]s?|ant[eo]s?|ent[eo]s?)$/.test(k);
  }
  function verbOf(w,prev='',next='') {
    const k=key(w), before=key(prev), after=key(next);
    if(!k||weakModifiers.has(k)||/^[A-Z]{2,}$/.test(w)||/\d/.test(w))return '';
    if(/(?:ar|er|ir)(?:lo|la|los|las|le|les|se|me|te|nos)$/.test(k)){
      const base=k.replace(/(?:los|las|les|nos|lo|la|le|se|me|te)$/,'');
      if(commonLemmas.has(base)||verbIndex.get(base)?.has(base))return base;
      return '?';
    }
    const lexical=entry(languageModel?.lex,k);
    if(lexical){
      const noun=(lexical.NOUN||0)+(lexical.PROPN||0)+(lexical.ADJ||0);
      const verbal=(lexical.VERB||0)+(lexical.AUX||0);
      if(noun>0&&verbal===0)return '';
      if(verbal>0&&noun===0)return fold(entry(languageModel.lemmas,k)||'')||'?';
    }
    const forms=verbIndex.get(k);
    if(forms){
      if(forms.has(k)&&commonLemmas.has(k))return k;
      if((article.has(before)&&before!=='a')||weakModifiers.has(before))return '';
      if(nominalEvidence.has(k)&&!['se','que','y','e','no','para'].includes(before))return '';
      if(forms.has(k))return k;
      return [...forms].sort((a,b)=>Number(observed.has(b))-Number(observed.has(a))||Number(commonLemmas.has(b))-Number(commonLemmas.has(a))||a.localeCompare(b))[0];
    }
    if(verbs.has(k)||/(?:mente|ando|iendo|yendo|aban|abamos|arian|erian|irian|aste|iste|aremos|eremos|iremos|ieron|aron|asen|iesen|ieran|aran)$/.test(k))return '?';
    // Formas plurales finitas no registradas: preferir omitir una construcción
    // dudosa a convertir una cláusula completa en una consulta.
    if(k.length>=5&&/(?:an|en)$/.test(k)&&!nominalEvidence.has(k)&&
      !/(?:gen|men|den|ren|ten|plen|plan)$/.test(k)&&!article.has(before)&&!bridge.has(before))return '?';
    if(/(?:ar|er|ir)$/.test(k)&&k.length>4&&!nominalEvidence.has(k)&&
      (['para','a','como','puede','pueden','debe','deben'].includes(before)||forms))return k;
    return '';
  }
  function kind(w,prev='',next='') {
    const k=key(w);
    if(bridge.has(k))return 'P';
    if(article.has(k))return 'D';
    if(!useful(w)||grammatical.has(k)||discourse.has(k)||verbOf(w,prev,next))return 'X';
    return 'N';
  }
  function concepts(text,norm) {
    const seq=words(text), out=[];
    for(let i=0;i<seq.length;i++){
      const w=seq[i],k=key(w);
      if(weakModifiers.has(k)||grammatical.has(k)||discourse.has(k))continue;
      const v=verbOf(w,seq[i-1]||'',seq[i+1]||'');
      if(v){if(v!=='?'&&!auxiliaries.has(v))out.push([norm(v),i]);}
      else if(useful(w))out.push([norm(w),i]);
    }
    return out;
  }
  // Formas nominales sólo si existen en el vocabulario público del corpus.
  // No se inventan sustantivos mediante sufijos cuando falta evidencia.
  function nominalForm(lemma) {
    if(!lemma||lemma==='?'||auxiliaries.has(lemma))return '';
    const base=lemma.slice(0,-2), end=lemma.slice(-2);
    const candidates=end==='ar'?[base+'acion',base+'amiento',base+'a',base+'o']:[base+'icion',base+'imiento',base+'ion',base+'ida',base+'ido'];
    for(const k of candidates)if(observed.has(k)&&nominalEvidence.has(k)&&/(?:cion|sion|miento)$/.test(k))return observed.get(k);
    return '';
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
  // Formato compacto v2: vocabulario compartido y tablas de enteros varint.
  // La decodificación es sin pérdida; las tablas de n-gramas permanecen en
  // arrays tipados, sin reconstruir cientos de miles de propiedades JS.
  function unpackInts(packed) {
    const [length, encoded] = packed;
    const raw = atob(encoded), out = new Uint32Array(length);
    let pos=0, value=0, shift=0;
    for(let i=0;i<raw.length;i++){
      const byte=raw.charCodeAt(i);
      value+=(byte&127)*2**shift;
      if(byte&128){shift+=7;if(shift>28)throw Error('Invalid varint');}
      else {if(pos>=length||value>0xffffffff)throw Error('Invalid model');out[pos++]=value;value=0;shift=0;}
    }
    if(pos!==length||shift!==0)throw Error('Incomplete model');
    return out;
  }
  function undelta(a){for(let i=1;i<a.length;i++)a[i]+=a[i-1];return a;}
  function packedTable(table){
    const keys=undelta(unpackInts(table.keys)), offsets=undelta(unpackInts(table.offsets)), data=unpackInts(table.data);
    if(offsets.length!==keys.length+1||offsets[offsets.length-1]!==data.length)throw Error('Invalid table');
    for(let i=0;i<keys.length;i++){
      let word=0;
      for(let j=offsets[i]+2;j<offsets[i+1];j+=2){word+=data[j];data[j]=word;}
    }
    return {keys,offsets,data};
  }
  function packedRow(table,key,word){
    if(key===undefined||word===undefined)return null;
    let lo=0,hi=table.keys.length-1;
    while(lo<=hi){const mid=(lo+hi)>>>1,k=table.keys[mid];if(k<key)lo=mid+1;else if(k>key)hi=mid-1;else{
      const start=table.offsets[mid],end=table.offsets[mid+1],data=table.data;
      let left=0,right=(end-start-2)/2-1,count=0;
      while(left<=right){const m=(left+right)>>>1,j=start+2+m*2,id=data[j];if(id<word)left=m+1;else if(id>word)right=m-1;else{count=data[j+1];break;}}
      return [data[start],data[start+1],count];
    }}
    return null;
  }
  function decodeModel(m){
    if(m.version===1)return m; // Compatibilidad con el modelo anterior.
    if(m.version!==2)throw Error('Unknown language model version');
    const vocab=m.vocabulary, names=m.tagNames, ids=new Map(vocab.map((w,i)=>[w,i]));
    const dict=()=>Object.create(null);
    const pairs=(packed,mapValue=v=>v)=>{const a=unpackInts(packed),out=dict();for(let i=0;i<a.length;i+=2)out[vocab[a[i]]]=mapValue(a[i+1]);return out;};
    const lex=dict(), a=unpackInts(m.lexPacked);
    for(let i=0;i<a.length;){const w=vocab[a[i++]],n=a[i++],row=dict();for(let j=0;j<n;j++)row[names[a[i++]]]=a[i++];lex[w]=row;}
    const patterns=dict();for(const [p,n] of Object.entries(m.patternsPacked))patterns[Array.from(p,c=>names[c.charCodeAt(0)-65]).join(' ')]=n;
    return {version:1,sources:m.sources,lex,lemmas:pairs(m.lemmasPacked,i=>vocab[i]),tags:m.tags,trans:m.trans,patterns,participles:pairs(m.participlesPacked),kn:{total:m.kn.total,cont:pairs(m.kn.contPacked),packed:true,ids,vocabLength:vocab.length,lower:packedTable(m.kn.lower),tri:packedTable(m.kn.tri)}};
  }
  // Modelo compilado localmente. No se envía contexto ni se consulta una API.
  let languageModel = null, modelLoading = false;
  const languageURL = document.currentScript?.src;
  if (languageURL && typeof fetch === 'function') {
    const modelURL = new URL('search-language-model.json',languageURL);
    if (modelURL.origin === location.origin) { modelLoading=true; fetch(modelURL.href,{credentials:'same-origin'}).then(r=>{
      if(!r.ok)throw Error('model unavailable');return r.json();
    }).then(raw=>{const m=decodeModel(raw);if(m.version===1&&m.kn&&m.lex&&m.trans&&m.patterns){m.kn.vocabSize=Object.keys(m.kn.cont).length;m.hasTags=Object.keys(m.tags||{}).length>0;languageModel=m;cached=null;}}).catch(()=>{}).finally(()=>{modelLoading=false;if(open&&snapshot&&!items.length){items=suggestions(snapshot);render();sync();}}); }
  }
  const entry=(o,k)=>o&&Object.prototype.hasOwnProperty.call(o,k)?o[k]:undefined;
  function knProbability(a,b,w){
    const kn=languageModel?.kn;if(!kn)return 0;
    const known=t=>entry(kn.cont,t)!==undefined||t==='^'?t:'<unk>';
    a=known(a);b=known(b);w=known(w);
    let p=((entry(kn.cont,w)||0)+.1)/(kn.total+.1*((kn.vocabSize||Object.keys(kn.cont).length)+1));
    // Interpolated absolute discount with distinct-predecessor lower counts.
    if(kn.packed){
      const ai=kn.ids.get(a),bi=kn.ids.get(b),wi=kn.ids.get(w);
      for(const row of [packedRow(kn.lower,bi,wi),packedRow(kn.tri,ai===undefined||bi===undefined?undefined:ai*kn.vocabLength+bi,wi)]){
        if(row&&row[0]>0)p=Math.max(0,row[2]-.75)/row[0]+.75*row[1]/row[0]*p;
      }
    }else for(const row of [entry(kn.lower,b),entry(kn.tri,a+' '+b)]){
      if(row&&row[0]>0)p=Math.max(0,(entry(row[2],w)||0)-.75)/row[0]+.75*row[1]/row[0]*p;
    }
    return Math.max(1e-12,p);
  }
  function languageLift(ws){
    if(!languageModel||ws.length<2)return 0;
    const seq=ws.map(key);let total=0;
    for(let i=1;i<seq.length;i++){
      const p=knProbability(seq[i-2]||'^',seq[i-1],seq[i]);
      const kn=languageModel.kn;
      const base=((entry(kn.cont,seq[i])||0)+.1)/(kn.total+.1*((kn.vocabSize||Object.keys(kn.cont).length)+1));
      total+=clamp(Math.log(p/Math.max(1e-12,base)),-3,5);
    }
    return clamp(total/(seq.length-1),-3,3);
  }
  function fallbackTag(w,prev='',next=''){
    const k=key(w);if(article.has(k))return 'DET';if(bridge.has(k))return 'ADP';
    if(grammatical.has(k)||discourse.has(k)||weakModifiers.has(k)||stop.has(k))return 'X';
    if(verbOf(w,prev,next))return 'VERB';if(/^[A-Z][A-Z0-9]+$/.test(w)||/\d/.test(w))return 'PROPN';
    if(adjective(w)&&!nominalEvidence.has(k))return 'ADJ';return useful(w)?'NOUN':'X';
  }
  // HMM/Viterbi sobre etiquetas y formas anotadas; fallback conservador OOV.
  function tagSequence(ws){
    if(!languageModel||!languageModel.hasTags)return ws.map((w,i)=>fallbackTag(w,ws[i-1],ws[i+1]));
    let states=[{tag:'^',score:0,path:[]}];const tags=Object.keys(languageModel.tags);
    for(let i=0;i<ws.length;i++){
      const w=ws[i],k=key(w),row=entry(languageModel.lex,k);const fallback=fallbackTag(w,ws[i-1],ws[i+1]);
      const opts=row?Object.keys(row):[fallback];
      states=opts.map(t=>{
        const emission=row?Math.log(((row[t]||0)+.1)/((languageModel.tags[t]||1)+.1*10000)): -8;
        let best=null;
        for(const prev of states){const counts=entry(languageModel.trans,prev.tag)||{};const den=Object.values(counts).reduce((a,b)=>a+b,0)+.3*(tags.length+1);const score=prev.score+emission+Math.log(((counts[t]||0)+.3)/Math.max(.3,den));if(!best||score>best.score)best={tag:t,score,path:[...prev.path,t]};}
        return best;
      }).filter(Boolean);
    }
    return states.sort((a,b)=>b.score-a.score)[0]?.path||[];
  }
  function languageQuality(text){
    const ws=words(text), ks=ws.map(key);if(!ws.length||ws.length>8)return -Infinity;
    if(ks.some(k=>discourse.has(k)||grammatical.has(k)))return -Infinity;
    if(bridge.has(ks[0])||article.has(ks[0])||weakModifiers.has(ks[0])||bridge.has(ks.at(-1))||article.has(ks.at(-1)))return -Infinity;
    if(!intactNames(ks))return -Infinity;
    if(namedSpans.has(ks.join(' ')))return 2.2;
    // Protect proper-name spans before POS tagging; they may be foreign titles.
    const tags=tagSequence(ws), action=tags[0]==='VERB';
    const seq=' '+ks.join(' ')+' ';
    for(const n of namedSpans.keys())if(seq.includes(' '+n+' ')){
      const parts=n.split(' ');for(let j=0;j<=ks.length-parts.length;j++)if(parts.every((k,i)=>ks[j+i]===k))for(let i=0;i<parts.length;i++)tags[j+i]='PROPN';
    }
    // Participial relative clauses after a name are not nominal queries.
    if(hasName(ks)&&ks.some((k,i)=>tags[i]!=='PROPN'&&(languageModel?.participles?.[k]||/(?:ad[oa]s?|id[oa]s?)$/.test(k))))return -Infinity;

    if(action){const lemma=entry(languageModel?.lemmas,ks[0])||verbOf(ws[0]);if(!lemma||lemma==='?'||fold(lemma)!==ks[0]||auxiliaries.has(ks[0]))return -Infinity;}
    if(tags.some((t,i)=>['X','AUX','PRON','SCONJ','CCONJ','ADV','INTJ','PUNCT'].includes(t)||(t==='VERB'&&i!==0)))return -Infinity;
    if(!tags.some(t=>t==='NOUN'||t==='PROPN'))return -Infinity;
    if(tags[0]==='ADJ'&&!(tags[1]==='NOUN'||tags[1]==='PROPN'))return -Infinity;
    if(tags.at(-1)==='ADP'||tags.at(-1)==='DET')return -Infinity;
    for(let i=0;i<tags.length;i++)if(tags[i]==='DET'&&(i===0||tags[i-1]!=='ADP'||!['NOUN','PROPN','ADJ'].includes(tags[i+1])))return -Infinity;
    const pattern=entry(languageModel?.patterns,tags.join(' '))||0;
    const syntax=pattern?Math.min(1.3,Math.log1p(pattern)*.15):0;
    return languageLift(ws)*.40+syntax+(ws.length>1?.25:0);
  }
  // Búsqueda en haz de secuencias atestiguadas. Sólo palabras y transiciones
  // procedentes de este pasaje público; el corpus externo sólo puntúa.
  function composePhrases(text, result){
    const edges=new Map(), triples=new Set(), surfaces=new Map(), starts=new Set();
    for(const part of segment(text)){
      const ts=words(part);if(ts.length>180)continue;const tags=tagSequence(ts);
      for(let i=0;i<ts.length;i++){
        const k=key(ts[i]);if(!surfaces.has(k))surfaces.set(k,ts[i]);
        if(['NOUN','PROPN','VERB'].includes(tags[i])&&useful(ts[i]))starts.add(k);
        if(i+1<ts.length){if(!edges.has(k))edges.set(k,new Map());inc(edges.get(k),key(ts[i+1]));}
        if(i+2<ts.length)triples.add(k+' '+key(ts[i+1])+' '+key(ts[i+2]));
      }
    }
    let beam=[...starts].slice(0,80).map(k=>({seq:[k],score:0}));let added=0;
    for(let length=2;length<=7&&beam.length;length++){
      const candidates=[];
      for(const b of beam)for(const [next,n] of edges.get(b.seq.at(-1))||[]){
        if(b.seq.includes(next)||discourse.has(next)||grammatical.has(next))continue;
        if(length>2&&!triples.has(b.seq.at(-2)+' '+b.seq.at(-1)+' '+next))continue;
        const seq=[...b.seq,next];const ws=seq.map(k=>surfaces.get(k));const phrase=canonicalText(ws.join(' '));
        const quality=languageQuality(phrase);const score=b.score+Math.log1p(n)*.3+languageLift(ws)*.15;
        if(Number.isFinite(quality)&&phrase.length<=90&&!/\d{4,}/.test(phrase)&&!result.has(phrase)&&added<40){inc(result,phrase);added++;}
        if(!['X','AUX','PRON','SCONJ','CCONJ','ADV'].includes(fallbackTag(ws.at(-1),ws.at(-2))))candidates.push({seq,score});
      }
      beam=candidates.sort((a,b)=>b.score-a.score||a.seq.join(' ').localeCompare(b.seq.join(' '))).slice(0,24);
    }
  }

  // Extraer sintagmas con núcleo nominal; evitar fragmentos discursivos y
  // reformular un predicado como infinitivo + objeto (o nombre de acción
  // atestiguado). No hay frases de búsqueda prefabricadas.
  function phrases(text, metadata=false) {
    const result=new Map();
    const add=(ws,action=false)=>{
      if(!ws.length||ws.length>8)return;
      const value=canonicalText(ws.join(' '));
      if(!value||value.length>90||/\d{4,}/.test(value))return;
      const k=ws.map(key), first=action?1:0;
      if(k.slice(first).some(t=>discourse.has(t)||grammatical.has(t)))return;
      if(!useful(ws.at(-1))||bridge.has(k.at(-1))||article.has(k.at(-1)))return;
      if(!action&&!useful(ws[0]))return;
      if(action&&(bridge.has(k[1])||article.has(k[1])))return;
      if(!action&&verbOf(ws[0])&&!nominalEvidence.has(k[0]))return;
      if(!action&&verbOf(ws[0])&&bridge.has(k[1]))return;
      const content=ws.slice(first).filter(useful);
      if(!content.length||!content.some(w=>!adjective(w)||nominalEvidence.has(key(w))))return;
      if(content.length===1&&ws.length===1&&!metadata&&adjective(ws[0])&&!nominalEvidence.has(k[0]))return;
      inc(result,value);
    };
    function emit(chunk,lemma) {
      while(chunk.length&&(bridge.has(key(chunk.at(-1)))||article.has(key(chunk.at(-1)))))chunk.pop();
      while(chunk.length&&weakModifiers.has(key(chunk[0])))chunk.shift();
      if(!chunk.length)return;
      // No cortar sintagmas largos en posiciones arbitrarias: dividir por
      // complementos y emitir únicamente fragmentos con límites naturales.
      const parts=[];let start=0;
      for(let i=0;i<chunk.length;i++)if(bridge.has(key(chunk[i]))){parts.push([start,i]);start=i+1;if(article.has(key(chunk[start])))start++;}
      parts.push([start,chunk.length]);
      if(chunk.length<=8&&chunk.filter(useful).length<=5)add(chunk);
      for(const [from,to] of parts){const sub=chunk.slice(from,to);if(sub.length&&sub.length<=5)add(sub);}
      // Sufijos nominales, sin empezar en adjetivo ni cortar un complemento.
      for(let i=1;i<chunk.length;i++)if(!adjective(chunk[i])&&kind(chunk[i],chunk[i-1],chunk[i+1])==='N'&&
        !article.has(key(chunk[i-1]))&&!bridge.has(key(chunk[i-1]))&&chunk.length-i<=6&&
        (chunk.length-i>1||nominalEvidence.has(key(chunk[i]))||/^[A-Z]/.test(chunk[i])))add(chunk.slice(i));
      if(lemma&&lemma!=='?'&&!auxiliaries.has(lemma)&&chunk.length<=6){
        add([lemma,...chunk],true);
        const noun=nominalForm(lemma);if(noun)add([noun,'de',...chunk]);
      }
    }
    for(const sentence of segment(text)){
      // Locuciones de finalidad, contraste, etc., son fronteras sintácticas,
      // no conceptos. Las reglas no dependen de ningún artículo concreto.
      const pieces=sentence.split(/\b(?:con el fin de|a fin de|con el objetivo de|con la intenci[oó]n de|de modo que|de manera que|en lugar de|a pesar de|por lo tanto|por ejemplo|sin embargo|es decir|ya que|puesto que|debido a que|gracias a que|si bien|as[ií] como|en cuanto a|en relaci[oó]n con)\b/giu);
      for(const part of pieces){
        const ts=words(part), parsed=languageModel?.hasTags?tagSequence(ts):null;let current=[],lemma='',prior='X';
        const flush=()=>{if(current.length)emit(current,lemma);current=[];lemma='';prior='X';};
        for(let i=0;i<ts.length;i++){
          const w=ts[i],k=key(w),prev=ts[i-1]||'',next=ts[i+1]||'';
          const pos=parsed?.[i];
          const verb=pos==='VERB'||pos==='AUX'?(fold(entry(languageModel?.lemmas,k)||verbOf(w,prev,next))||'?'):pos&&['NOUN','PROPN','ADJ'].includes(pos)?'':verbOf(w,prev,next);
          if(verb&&!article.has(k)&&!bridge.has(k)){flush();lemma=verb;continue;}
          const tag=pos&&['NOUN','PROPN','ADJ'].includes(pos)&&useful(w)&&!discourse.has(k)&&!grammatical.has(k)?'N':kind(w,prev,next);
          if(tag==='N'){current.push(w);prior='N';}
          else if(tag==='P'&&current.length&&prior==='N'&&['de','del','en','con','para','por','of','in','with','for'].includes(k)&&
            (kind(next,w,ts[i+2])==='N'||(article.has(key(next))&&kind(ts[i+2]||'',next,ts[i+3])==='N'))){current.push(w);prior='P';}
          else if(tag==='D'&&prior==='P'){current.push(w);prior='D';}
          else if(!current.length&&(tag==='D'||weakModifiers.has(k))){continue;}
          else flush();
        }
        flush();
      }
    }
    // Retain whole named expressions with an attested nominal complement.
    // Do not splice across sentence boundaries or invent words.
    for(const sentence of segment(text)){
      const ts=words(sentence),ks=ts.map(key),tags=tagSequence(ts);
      for(const [name,surface] of namedSpans){
        const ns=name.split(' ');
        for(let i=0;i<=ks.length-ns.length;i++){
          if(!ns.every((w,j)=>ks[i+j]===w))continue;
          if(surface.length<=90)inc(result,canonicalText(surface));
          if(i>=2&&bridge.has(ks[i-1])&&['NOUN','PROPN'].includes(tags[i-2])){
            const phrase=canonicalText(ts.slice(i-2,i+ns.length).join(' '));
            if(phrase.length<=90&&Number.isFinite(languageQuality(phrase)))inc(result,phrase);
          }
        }
      }
    }
    composePhrases(text,result);
    for(const phrase of result.keys())if(!Number.isFinite(languageQuality(phrase)))result.delete(phrase);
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
    prepareMorphology(raw);
    const vocab=new Set(raw.flatMap(d=>words(d.text).filter(useful).map(key)));
    const norm=w=>root(fold(entry(languageModel?.lemmas,key(w))||w),vocab);
    const termCount=new Map(), phraseCount=new Map(), df=new Map();
    let total=0;
    const docs=raw.map(d=>{
      const seq=words(d.text); const pos=new Map();
      for(const [t,i] of concepts(d.text,norm)){if(!pos.has(t))pos.set(t,[]);pos.get(t).push(i);inc(termCount,t);total++;}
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
    const terms = s=>new Set(concepts(s,c.norm).map(([t])=>t));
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
      const seq=words(p.text);const pos=new Map();for(const [t,i] of concepts(p.text,c.norm)){if(!pos.has(t))pos.set(t,[]);pos.get(t).push(i);}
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
      const linguistic=languageQuality(p.text);if(!Number.isFinite(linguistic))continue;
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
      const action=verbOf(words(p.text)[0]||'');
      const natural=(p.meta?.65:0)+(action&&action!=='?'&&!auxiliaries.has(action)?1.4:0);
      const generic=ts.length===1&&!p.meta?3.0:0;
      p.score=linguistic+(hasName(words(p.text).map(key))&&!namedSpans.has(fold(p.text))?2.5:0)+direct*.48+joint+2*cross-isolatedModifier-generic+Math.log1p(covered*6)*.65+multi+natural+specificity*.13+Math.log1p(p.support)*.12+(other?.2:0);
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
        // No mostrar consultas que sólo coinciden con una palabra accidental.
        // En reformulaciones verbales el objeto puede ser la evidencia principal.
        const action=verbOf(words(p.text)[0]||'');
        const bestCoverage=Array.isArray(r.groups)&&r.groups.length?Math.max(0,...hits.slice(0,8).map(h=>Array.isArray(h.covered)?h.covered.length/r.groups.length:0)):coverage;
        if(!hits.length||bestCoverage<(action&&action!=='?'?Math.max(.5,1-1/Math.max(1,r.groups?.length||1)):.75))p.invalid=true;
      }catch(_){/* corpus ranking remains available */}
    }
    const chosen=[];
    // MMR: select relevance minus redundancy, rejecting contained paraphrases.
    while(chosen.length<4){
      let best=null,bestScore=-Infinity;
      for(const p of finalists){
        if(p.invalid||chosen.includes(p)||p.score<1.2)continue;
        if(chosen.length&&p.score<chosen[0].score-5.5)continue;
        if(chosen.length>=2&&p.ts.size===1&&!hasName(words(p.text).map(key)))continue;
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
    items = modelLoading ? [] : suggestions(snapshot); render(); sync();
  }
  new MutationObserver(update).observe(overlay,{attributes:true,attributeFilter:['class']});
  input.addEventListener('input',sync);
  input.addEventListener('keyup',sync);
  input.addEventListener('search',sync);
  input.addEventListener('compositionend',sync);
  window.addEventListener('pageshow',update);
  update();
})();
