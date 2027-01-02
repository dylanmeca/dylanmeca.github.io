/* Tendencias editoriales: consultas configuradas manualmente; solo fuera de posts. */
(() => {
  'use strict';

  const script = document.currentScript;
  const overlay = document.querySelector('.search-content');
  const input = overlay?.querySelector('input#search');
  const form = input?.closest('form');
  // El include de Jekyll excluye posts; otra defensa evita interferir con
  // las sugerencias contextuales o inicializar el mismo panel dos veces.
  if (!script?.src || !form || document.querySelector('[data-article-analytics]') ||
      overlay.querySelector('.search-context')) return;

  const url = new URL('search-trends.json', script.src);
  if (url.origin !== location.origin) return;
  const gaId = script.dataset.gaId || '';
  const privacyBlocked = () => {
    if (navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' ||
        window.doNotTrack === '1') return true;
    try { return window.sessionStorage.getItem('dm_article_analytics_v1:consent') === 'denied'; }
    catch (_) { return false; }
  };

  // Solo se envían las consultas editoriales del JSON, nunca texto que
  // escriba o seleccione el usuario. Se reutiliza la dimensión suggestion_text.
  function track(item, action) {
    if (privacyBlocked() || !/^G-[A-Z0-9]+$/i.test(gaId) ||
        navigator.onLine === false || typeof window.gtag !== 'function') return;
    const group = item.sponsored ? 'sponsored' : 'trend';
    try {
      window.gtag('event', 'search_' + group + '_' + action, {
        suggestion_text: item.text.toLocaleLowerCase('es'),
        send_to: gaId
      });
    } catch (_) {} // La analítica nunca debe impedir el uso del buscador.
  }

  function validate(data) {
    if (!Array.isArray(data?.trends)) return [];
    const seen = new Set(), result = [];
    for (const item of data.trends) {
      if (!item || typeof item.text !== 'string' || typeof item.sponsored !== 'boolean') continue;
      const text = item.text.normalize('NFC').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 90 || /[<>\u0000-\u001f]/u.test(text)) continue;
      const key = text.toLocaleLowerCase('es');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({text, sponsored: item.sponsored});
      if (result.length === 4) break;
    }
    return result;
  }

  // Reutilizar exactamente la estructura y clases visuales de las
  // sugerencias contextuales; no se necesita una segunda hoja de estilos.
  const panel = document.createElement('div');
  panel.className = 'search-context search-trends';
  panel.hidden = true;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', 'search-trends-heading');
  const heading = document.createElement('p');
  heading.className = 'search-context__heading';
  heading.id = 'search-trends-heading';
  heading.textContent = 'Tendencias';
  const list = document.createElement('ul');
  list.className = 'search-context__list';
  panel.append(heading, list);
  form.after(panel);

  let items = null, loading = false, shown = false, retryAt = 0;
  const isOpen = () => overlay.classList.contains('is--visible');
  const canShow = () => isOpen() && !input.value.trim();

  function render() {
    list.replaceChildren();
    for (const item of items || []) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'search-context__item';

      const icon = document.createElement('span');
      icon.className = 'fas fa-chart-line search-context__icon';
      icon.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'search-context__text';
      label.textContent = item.text;

      const end = document.createElement('span');
      end.className = 'search-context__arrow';
      if (item.sponsored) {
        const sponsor = document.createElement('small');
        sponsor.textContent = 'Patrocinado';
        end.append(sponsor);
      } else {
        end.textContent = '↖';
        end.setAttribute('aria-hidden', 'true');
      }

      button.append(icon, label, end);
      li.append(button);
      list.append(li);

      button.addEventListener('click', () => {
        if (!canShow() || panel.hidden) return;
        track(item, 'click');
        input.value = item.text;
        input.focus();
        // Mismo evento utilizado por las sugerencias de posts:
        // conserva el buscador normal, Lunr y la IA existente.
        input.dispatchEvent(new Event('input', {bubbles: true}));
        sync();
      });
    }
  }

  async function load() {
    if (loading || items !== null || Date.now() < retryAt) return;
    loading = true;
    try {
      const response = await fetch(url.href, {credentials: 'same-origin', cache: 'no-cache'});
      if (!response.ok) throw new Error('Tendencias no disponibles');
      items = validate(await response.json());
      render();
    } catch (_) {
      // Mantener el buscador operativo y permitir un nuevo intento en una
      // apertura posterior si hubo un fallo temporal de conexión.
      retryAt = Date.now() + 30000;
    } finally {
      loading = false;
      sync();
    }
  }

  function sync() {
    const eligible = canShow();
    const visible = eligible && !!items?.length;
    panel.hidden = !visible;
    if (visible && !shown) {
      for (const item of items) track(item, 'view');
    }
    shown = visible;
    if (eligible && items === null) load();
  }

  // La descarga se hace solo cuando se abre el buscador vacío. No se ejecuta
  // en la carga inicial de páginas ni se utiliza el modelo NLP de los posts.
  new MutationObserver(sync).observe(overlay, {attributes: true, attributeFilter: ['class']});
  for (const event of ['input', 'keyup', 'search', 'compositionend']) {
    input.addEventListener(event, sync);
  }
  window.addEventListener('pageshow', sync);
  sync();
})();
