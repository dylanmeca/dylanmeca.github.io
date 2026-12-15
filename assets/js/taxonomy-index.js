/* Jekyll genera los datos; este módulo añade solamente cinco entradas al DOM por clic. */
(() => {
  'use strict';
  const root = document.querySelector('.editorial-taxonomy');
  if (!root) return;
  const PAGE_SIZE = 5;
  const kind = root.dataset.kind === 'tags' ? 'tags' : 'categories';
  const plural = root.dataset.plural;
  const groupsContainer = root.querySelector('.editorial-taxonomy__groups');
  const filter = root.querySelector('.editorial-taxonomy__filter');
  const total = root.querySelector('.editorial-taxonomy__total');
  const empty = root.querySelector('.editorial-taxonomy__empty');
  const alphabet = root.querySelector('.editorial-taxonomy__alphabet');
  const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  const normalize = value => String(value).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const letterFor = value => {
    const first = value.trim().toLocaleUpperCase('es').charAt(0);
    if (first === 'Ñ') return first;
    const letter = first.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /^[A-Z]$/.test(letter) ? letter : '#';
  };
  const groups = Array.from(groupsContainer.querySelectorAll('details'))
    .sort((a, b) => collator.compare(a.dataset.name, b.dataset.name));
  const states = new WeakMap();
  const sections = new Map();
  let indexPromise;
  const drawerMode = kind === 'categories';
  let drawerHost;
  let activeDrawer = null;
  const drawerPanels = new WeakMap();

  // Conserva los IDs originales de Jekyll y evita IDs duplicados por slugify.
  const reservedIds = new Set(groups.map(group => group.id));
  const usedIds = new Set();
  groups.forEach(group => {
    const base = group.id || 'tema';
    let id = base;
    let suffix = 2;
    while (usedIds.has(id) || (id !== base && reservedIds.has(id))) id = `${base}-${suffix++}`;
    group.id = id;
    usedIds.add(id);
  });

  // Las categorías se presentan como placas de archivo. Las etiquetas
  // se organizan en un índice alfabético de dos columnas.
  if (drawerMode) {
    drawerHost = document.createElement('div');
    drawerHost.className = 'editorial-taxonomy__drawer-host';
    drawerHost.hidden = true;
    groupsContainer.after(drawerHost);
    // Reutiliza el divisor ornamental de la cabecera, sin crear otro estilo.
    const divider = root.querySelector('.editorial-taxonomy__ornament').cloneNode(true);
    drawerHost.append(divider);
    const panelIds = new Set(groups.map(group => group.id));
    groups.forEach((details, i) => {
      const summary = details.querySelector('summary');
      const body = details.querySelector('.editorial-taxonomy__body');
      const drawer = document.createElement('button');
      drawer.type = 'button';
      drawer.className = 'editorial-taxonomy__group editorial-taxonomy__drawer';
      drawer.id = details.id;
      drawer.dataset.name = details.dataset.name;
      drawer.dataset.count = details.dataset.count;
      drawer.setAttribute('aria-expanded', 'false');
      const name = summary.querySelector('.editorial-taxonomy__name');
      const count = summary.querySelector('.editorial-taxonomy__count');
      const plate = document.createElement('span');
      plate.className = 'editorial-taxonomy__plate';
      plate.append(name);
      const ornament = document.createElement('span');
      ornament.className = 'editorial-taxonomy__pull';
      ornament.setAttribute('aria-hidden', 'true');
      drawer.append(plate, count, ornament);

      const panel = document.createElement('section');
      panel.className = 'editorial-taxonomy__drawer-panel';
      let panelId = `taxonomy-panel-${i}`;
      while (panelIds.has(panelId) || document.getElementById(panelId)) panelId += '-panel';
      panelIds.add(panelId);
      panel.id = panelId;
      panel.hidden = true;
      drawer.setAttribute('aria-controls', panelId);
      panel.setAttribute('aria-labelledby', drawer.id);
      const title = document.createElement('h2');
      title.className = 'editorial-taxonomy__drawer-title';
      title.textContent = drawer.dataset.name;
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'editorial-taxonomy__drawer-close';
      close.textContent = 'Cerrar archivo';
      close.addEventListener('click', () => closeDrawer(true));
      panel.append(title, body, close);
      drawerHost.append(panel);
      drawerPanels.set(drawer, { panel, body });
      details.replaceWith(drawer);
      groups[i] = drawer;
    });
    root.classList.add('editorial-taxonomy--drawers');
  }

  function closeDrawer(restoreFocus = false) {
    if (!activeDrawer) return;
    const drawer = activeDrawer;
    drawer.setAttribute('aria-expanded', 'false');
    drawerPanels.get(drawer).panel.hidden = true;
    drawerHost.hidden = true;
    activeDrawer = null;
    if (restoreFocus) drawer.focus();
  }

  function selectDrawer(drawer, toggle = true) {
    if (activeDrawer === drawer) {
      if (toggle) closeDrawer();
      return;
    }
    closeDrawer();
    activeDrawer = drawer;
    drawer.setAttribute('aria-expanded', 'true');
    const { panel } = drawerPanels.get(drawer);
    drawerHost.hidden = false;
    panel.hidden = false;
    const state = states.get(drawer);
    if (state.posts) {
      while (state.list.children.length > PAGE_SIZE) state.list.lastElementChild.remove();
      updateControls(state);
    }
    openGroup(drawer);
    // Si hay muchas categorías, lleva al usuario al archivo seleccionado.
    requestAnimationFrame(() => {
      if (activeDrawer !== drawer) return;
      const rect = drawerHost.getBoundingClientRect();
      if (rect.top < 0 || rect.top > window.innerHeight - 100) {
        drawerHost.scrollIntoView({ block: 'start' });
      }
    });
  }

  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(root.dataset.index, { credentials: 'same-origin' })
        .then(response => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.json();
        })
        .then(posts => {
          if (!Array.isArray(posts)) throw new Error('Índice inválido');
          const index = new Map();
          posts.forEach(post => {
            if (!post || typeof post.title !== 'string' || typeof post.url !== 'string') return;
            if (!Array.isArray(post[kind])) return;
            new Set(post[kind]).forEach(name => {
              if (!index.has(name)) index.set(name, []);
              index.get(name).push(post);
            });
          });
          // Fecha de publicación original, de más reciente a más antigua.
          index.forEach(posts => posts.sort((a, b) =>
            (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) || collator.compare(a.title, b.title)));
          return index;
        })
        .catch(error => { indexPromise = null; throw error; });
    }
    return indexPromise;
  }

  function createPost(post) {
    const item = document.createElement('li');
    item.className = 'editorial-taxonomy__post';
    const heading = document.createElement('h3');
    const link = document.createElement('a');
    // No se inserta HTML procedente de títulos o metadatos.
    link.textContent = post.title;
    try {
      const url = new URL(post.url, location.origin);
      if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) throw new Error('URL inválida');
      link.href = url.href;
    } catch (_) { link.removeAttribute('href'); }
    heading.append(link);
    item.append(heading);
    if (post.date && post.displayDate) {
      const time = document.createElement('time');
      time.dateTime = post.date;
      time.textContent = post.displayDate;
      item.append(time);
    }
    return item;
  }

  function updateControls(state) {
    const count = state.posts.length;
    const shown = state.list.children.length;
    state.status.textContent = count ? `Mostrando ${shown} de ${count} ${count === 1 ? 'publicación' : 'publicaciones'}` : 'No hay publicaciones.';
    state.more.hidden = shown >= count;
    state.less.hidden = shown <= PAGE_SIZE;
    state.retry.hidden = true;
  }

  function addBatch(state) {
    const start = state.list.children.length;
    const fragment = document.createDocumentFragment();
    state.posts.slice(start, start + PAGE_SIZE).forEach(post => fragment.append(createPost(post)));
    const moveFocus = document.activeElement === state.more;
    state.list.append(fragment);
    updateControls(state);
    if (moveFocus && state.more.hidden) state.list.children[start]?.querySelector('a[href]')?.focus();
  }

  async function openGroup(group) {
    const state = states.get(group);
    if (state.posts || state.loading) return;
    state.loading = true;
    state.status.textContent = 'Cargando publicaciones…';
    state.retry.hidden = true;
    state.list.setAttribute('aria-busy', 'true');
    try {
      const index = await loadIndex();
      state.posts = index.get(group.dataset.name) || [];
      addBatch(state);
    } catch (error) {
      state.status.textContent = 'No se pudieron cargar las publicaciones.';
      state.retry.hidden = false;
      console.warn('Taxonomy index:', error);
    } finally {
      state.loading = false;
      state.list.removeAttribute('aria-busy');
    }
  }

  groups.forEach(group => {
    const content = drawerMode ? drawerPanels.get(group).body : group;
    const state = {
      list: content.querySelector('.editorial-taxonomy__posts'),
      status: content.querySelector('.editorial-taxonomy__status'),
      more: content.querySelector('.editorial-taxonomy__more'),
      less: content.querySelector('.editorial-taxonomy__less'),
      retry: content.querySelector('.editorial-taxonomy__retry'),
      posts: null,
      loading: false
    };
    states.set(group, state);
    if (drawerMode) group.addEventListener('click', () => selectDrawer(group));
    else group.addEventListener('toggle', () => { if (group.open) openGroup(group); });
    state.more.addEventListener('click', () => { if (state.posts) addBatch(state); });
    state.less.addEventListener('click', () => {
      while (state.list.children.length > PAGE_SIZE) state.list.lastElementChild.remove();
      updateControls(state);
      state.more.focus({ preventScroll: true });
      if (!drawerMode) group.querySelector('summary').scrollIntoView({ block: 'nearest' });
    });
    state.retry.addEventListener('click', () => openGroup(group));
    if (!alphabet) groupsContainer.append(group);
    else {
      const letter = letterFor(group.dataset.name);
      if (!sections.has(letter)) {
        const section = document.createElement('section');
        section.className = 'editorial-taxonomy__letter';
        const title = document.createElement('h2');
        title.className = 'editorial-taxonomy__letter-title';
        title.textContent = letter;
        const entries = document.createElement('div');
        entries.className = 'editorial-taxonomy__letter-entries';
        section.append(title, entries);
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = letter;
        button.setAttribute('aria-label', `Ir a etiquetas: ${letter}`);
        button.addEventListener('click', () => {
          section.scrollIntoView({ block: 'start' });
          section.querySelector('details:not([hidden]) summary')?.focus({ preventScroll: true });
        });
        sections.set(letter, { section, entries, button });
      }
      sections.get(letter).entries.append(group);
    }
  });
  if (alphabet) {
    Array.from(sections.keys()).sort(collator.compare).forEach(letter => {
      const { section, button } = sections.get(letter);
      groupsContainer.append(section);
      alphabet.append(button);
    });
  }

  function applyFilter() {
    const query = normalize(filter?.value.trim() || '');
    let shown = 0;
    groups.forEach(group => {
      group.hidden = !normalize(group.dataset.name).includes(query);
      if (!group.hidden) shown++;
    });
    if (drawerMode && activeDrawer?.hidden) closeDrawer();
    sections.forEach(({ section, button }) => {
      const hide = !section.querySelector('details:not([hidden])');
      section.hidden = hide;
      button.hidden = hide;
    });
    const singular = kind === 'tags' ? 'etiqueta' : 'categoría';
    total.textContent = query ? `${shown} de ${groups.length} ${plural}` : `${shown} ${shown === 1 ? singular : plural}`;
    empty.hidden = shown !== 0;
  }
  filter?.addEventListener('input', applyFilter);
  root.querySelector('.editorial-taxonomy__tools').hidden = false;
  applyFilter();

  // Los enlaces existentes /categories/#... y /tags/#... abren el tema.
  function openHash() {
    if (!location.hash) return;
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch (_) { return; }
    const group = groups.find(item => item.id === id);
    if (!group) return;
    if (group.hidden && filter) { filter.value = ''; applyFilter(); }
    if (drawerMode) selectDrawer(group, false);
    else {
      group.open = true;
      openGroup(group);
      requestAnimationFrame(() => group.scrollIntoView({ block: 'start' }));
    }
  }
  window.addEventListener('hashchange', openHash);
  openHash();
})();
