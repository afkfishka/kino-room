(() => {
  'use strict';
  if (document.getElementById('kr-shell')) return;

  const match = location.pathname.match(/^\/(film|series)\/(\d{1,9})(?:\/|$)/);
  if (!match) return;

  const CHANNEL = 'kino-room-player-v1';
  const STORAGE_HISTORY = 'kr-history-v2';
  const STORAGE_SAVED = 'kr-saved-v2';
  const STORAGE_SETTINGS = 'kr-view-settings-v1';
  const HISTORY_CLEARED = 'kr-history-cleared-at';
  const id = match[2];
  const kind = match[1];
  const CATALOG = globalThis.KR_CATALOG;
  const known = CATALOG.byId[id];
  function parsePageTitle() {
    const candidates = [
      document.title,
      document.querySelector('h1:not(#kr-current-title)')?.textContent,
      document.querySelector('meta[property="og:title"]')?.content
    ];
    for (const value of candidates) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const cleaned = value.trim().replace(/\s*[|–—-]\s*(?:Flicksbar|KinoKino|FixtyFlux).*$/i, '').trim();
      if (!cleaned || /^(?:Flicksbar|KinoKino|FixtyFlux)$/i.test(cleaned)) continue;
      const yearMatch = cleaned.match(/\b((?:19|20)\d{2})\b/);
      const title = cleaned
        .replace(/\s*[\[(]((?:19|20)\d{2})[\])]\s*$/, '')
        .replace(/\s*[|–—-]\s*((?:19|20)\d{2})\s*$/, '')
        .trim();
      if (title) return { title, year: yearMatch ? Number(yearMatch[1]) : null };
    }
    return { title: null, year: null };
  }
  let lastPageTitle = parsePageTitle();
  const current = {
    id,
    type: kind,
    title: known?.title || lastPageTitle.title || 'Фильм №' + id,
    year: known?.year || lastPageTitle.year || null,
    group: known?.group || '',
    genre: known?.genre || ''
  };
  let history = {};
  let saved = {};
  let metadata = null;
  let player = null;
  let bridgeReady = false;
  let lastState = null;
  let ready = false;
  let lastRecorded = 0;
  let resumeOffered = false;
  let pendingResume = null;
  let suppressRecording = false;
  let manualOverride = null;
  let writeQueue = Promise.resolve();
  let pendingWrites = 0;
  let toastTimer;
  let mountObserver;
  let titleObserver;
  let handshakeTimer;
  let sourceTimer;
  let frameSrc = '';
  let originalAnchor;
  let nativeMode = false;
  let libraryView = 'continue';
  let libraryTrigger = null;
  let libraryDirty = false;
  let recommendationsExpanded = false;
  let recommendedFilms = [];
  let pendingNavigation = '';
  let switchingSource = false;
  let connection = crypto.randomUUID();
  let mediaGeneration = null;
  let closingLibrary = false;
  let resumeTimer;
  let storageAvailable = false;
  let stateObservedAt = 0;
  let lastProgressSignature = '';
  let metadataWaitStarted = 0;
  let metadataTimer;

  const icons = {
    play: '<path d="m8 5 11 7-11 7V5Z"/>',
    pause: '<path d="M9 5v14m6-14v14" stroke-width="3"/>',
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    back: '<path d="m11 7-5 5 5 5m-5-5h12"/>',
    heart: '<path d="M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 5.9l-1.2-1.2a5.4 5.4 0 1 0-7.6 7.6L12 21l8.8-8.7a5.4 5.4 0 0 0 0-7.6Z"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    fullscreen: '<path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9H4Zm12-1a6 6 0 0 1 0 8m2-11a10 10 0 0 1 0 14"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
    upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>',
    settings: '<path d="m4 8 8-5 8 5v8l-8 5-8-5V8Z"/><circle cx="12" cy="12" r="3"/>',
    trash: '<path d="M5 7h14m-12 0 1 13h8l1-13M9 7V4h6v3m-5 3v7m4-7v7"/>'
  };

  function icon(name, size = 18) {
    return '<svg aria-hidden="true" width="' + size + '" height="' + size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      (icons[name] || icons.play) + '</svg>';
  }

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function el(selector) {
    return document.querySelector('#kr-shell ' + selector);
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return '00:00';
    const amount = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(amount / 3600);
    const minutes = Math.floor((amount % 3600) / 60);
    const secs = String(amount % 60).padStart(2, '0');
    return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + secs : String(minutes).padStart(2, '0') + ':' + secs;
  }

  const stalePageTitles = new Set();

  function renderFilmMeta() {
    const type = el('#kr-film-type');
    const year = el('#kr-film-year');
    const genre = el('#kr-film-tag');
    if (type) type.textContent = kind === 'series' ? 'Сериал' : 'Фильм';
    const hasYear = Number.isFinite(Number(current.year)) && Number(current.year) > 0;
    const hasGenre = typeof current.genre === 'string' && !!current.genre.trim();
    if (year) {
      year.textContent = hasYear ? String(current.year) : '';
      year.hidden = !hasYear;
    }
    if (genre) {
      genre.textContent = hasGenre ? current.genre : '';
      genre.hidden = !hasGenre;
    }
    const firstSeparator = el('#kr-meta-separator-1');
    const secondSeparator = el('#kr-meta-separator-2');
    if (firstSeparator) firstSeparator.hidden = !(hasYear || hasGenre);
    if (secondSeparator) secondSeparator.hidden = !(hasYear && hasGenre);
  }

  function syncStoredMetadata() {
    if (!ready || !storageAvailable) return;
    const updateRecord = record => {
      if (!record || typeof record !== 'object') return null;
      const next = { ...record };
      if (current.title && (String(record.title || '').startsWith('Фильм №') || stalePageTitles.has(record.title))) {
        next.title = current.title;
      }
      if (!next.year && current.year) next.year = current.year;
      return next.title !== record.title || next.year !== record.year ? next : null;
    };
    const historyUpdate = updateRecord(history[id]);
    if (historyUpdate) {
      history[id] = historyUpdate;
      queueStore(STORAGE_HISTORY, { set: { [id]: historyUpdate } });
    }
    const savedUpdate = updateRecord(saved[id]);
    if (savedUpdate) {
      saved[id] = savedUpdate;
      queueStore(STORAGE_SAVED, { set: { [id]: savedUpdate } });
    }
    stalePageTitles.clear();
  }

  function syncFilmHeader() {
    const parsed = parsePageTitle();
    const previous = lastPageTitle;
    const titleChanged = !!parsed.title && parsed.title !== previous.title;
    if (!known?.title && titleChanged) {
      if (previous.title) stalePageTitles.add(previous.title);
      current.title = parsed.title;
    }
    if (!known?.year && parsed.year && parsed.year !== current.year) current.year = parsed.year;
    lastPageTitle = parsed;
    const title = el('#kr-current-title');
    if (title) title.textContent = current.title;
    renderFilmMeta();
    const poster = el('#kr-title-poster');
    if (poster) {
      const words = current.title.split(/\s+/).filter(Boolean);
      const initials = words.slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('ru') || 'KR';
      const fallback = poster.querySelector('.kr-title-poster-fallback');
      if (fallback) fallback.textContent = initials;
      let image = poster.querySelector('img');
      if (!image && poster.dataset.imageFailed !== 'true') {
        image = document.createElement('img');
        image.alt = '';
        image.loading = 'eager';
        image.decoding = 'async';
        image.addEventListener('error', () => {
          poster.dataset.imageFailed = 'true';
          image.remove();
        }, { once: true });
        poster.append(image);
      }
      if (image) {
        const source = 'https://st.kp.yandex.net/images/film_iphone/iphone360_' + id + '.jpg';
        if (image.getAttribute('src') !== source) image.src = source;
      }
    }
    if (ready && storageAvailable && (titleChanged || current.year)) syncStoredMetadata();
  }

  function filmUrl(film) {
    return location.origin + '/' + (film.type === 'series' ? 'series' : 'film') + '/' + film.id + '/';
  }

  function createInterface() {
    const app = node('div', 'kr-app');
    app.id = 'kr-shell';
    app.innerHTML =
      '<header class="kr-topbar"><div class="kr-topbar-inner">' +
        '<button type="button" class="kr-brand" data-action="home" aria-label="Kino Room — к просмотру">' +
          '<span class="kr-brand-mark"><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="3" y="6" width="26" height="20" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v10l9-5z" fill="currentColor"/><path d="M7 6v20M25 6v20" stroke="currentColor" stroke-width="1.2"/></svg></span><span class="kr-brand-type"><strong>Kino Room</strong></span>' +
        '</button>' +
        '<nav class="kr-nav" aria-label="Разделы">' +
          '<button type="button" class="kr-nav-item kr-nav-current" data-action="watch" aria-label="К просмотру" aria-current="page">' + icon('play') + ' <span class="kr-nav-label">К просмотру</span></button>' +
          '<button type="button" class="kr-nav-item" data-action="continue" aria-label="Продолжить просмотр">' + icon('clock') + ' <span class="kr-nav-label">Продолжить</span> <span id="kr-continue-count" class="kr-nav-count">0</span></button>' +
          '<button type="button" class="kr-nav-item" data-action="saved" aria-label="Мой список">' + icon('heart') + ' <span class="kr-nav-label">Мой список</span> <span id="kr-saved-count" class="kr-nav-count">0</span></button>' +
        '</nav>' +
      '</div></header>' +
      '<main class="kr-container">' +
        '<div class="kr-watch-layout"><section id="kr-watch" class="kr-watch" aria-labelledby="kr-current-title" tabindex="-1">' +
        '<section class="kr-titlebar" aria-labelledby="kr-current-title">' +
          '<div id="kr-title-poster" class="kr-title-poster" aria-hidden="true"><span class="kr-title-poster-fallback"></span></div>' +
          '<div class="kr-film-title"><div id="kr-film-meta" class="kr-meta"><span id="kr-film-type"></span><span id="kr-meta-separator-1" class="kr-meta-separator" hidden></span><span id="kr-film-year" hidden></span><span id="kr-meta-separator-2" class="kr-meta-separator" hidden></span><span id="kr-film-tag" hidden></span></div>' +
          '<h1 id="kr-current-title"></h1></div>' +
        '</section>' +
        '<div id="kr-resume" class="kr-resume" hidden><div><strong>Продолжить просмотр?</strong><span id="kr-resume-details"></span></div><div class="kr-resume-actions"><button type="button" data-action="start-over" class="kr-action-outline">С начала</button><button type="button" data-action="resume" class="kr-action-primary">' + icon('play') + ' Продолжить</button><button type="button" data-action="new-position" class="kr-action-outline" hidden>Сохранять текущий просмотр</button></div></div>' +
        '<div class="kr-player-card kr-no-bridge">' +
          '<div class="kr-player-slot" id="kr-player-slot"><div class="kr-loading">Подключаем видео…</div></div>' +
          '<div class="kr-seekbar"><input id="kr-seek" type="range" min="0" max="1" value="0" step="1" disabled aria-label="Позиция воспроизведения"></div>' +
          '<div class="kr-controls">' +
            '<div class="kr-control-group kr-transport">' +
              '<button type="button" data-command="skip" data-value="-10" class="kr-control" disabled aria-label="Назад на 10 секунд" title="Назад на 10 секунд (J)">' + icon('back') + '<span>10</span></button>' +
              '<button type="button" data-command="toggle" class="kr-control kr-control-strong" disabled aria-label="Воспроизвести" title="Пауза/воспроизведение (пробел)">' + icon('play') + '</button>' +
              '<button type="button" data-command="skip" data-value="10" class="kr-control" disabled aria-label="Вперёд на 10 секунд" title="Вперёд на 10 секунд (L)"><span>10</span>' + icon('arrow') + '</button>' +
              '<span id="kr-timing" class="kr-timing">— / —</span>' +
            '</div>' +
            '<div class="kr-control-group kr-control-group-right">' +
              '<button type="button" class="kr-control kr-source-button" data-action="sources" aria-label="Выбрать источник" aria-controls="kr-source-list" aria-expanded="false">' + icon('settings') + '<span class="kr-source-label">Источник</span></button>' +
              '<button type="button" class="kr-control kr-advanced-button" data-action="advanced" aria-expanded="false" hidden>Доп. управление</button>' +
              '<button type="button" data-command="mute" class="kr-control kr-icon-control" disabled aria-label="Включить или выключить звук" title="Звук">' + icon('volume') + '</button>' +
              '<label class="kr-speed-label" for="kr-speed">Скорость</label>' +
              '<select id="kr-speed" disabled aria-label="Скорость воспроизведения"><option value="0.75">0.75×</option><option value="1" selected>1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select>' +
              '<button type="button" class="kr-control kr-icon-control" data-action="fullscreen" aria-label="Полноэкранный режим" title="Полноэкранный режим (F)">' + icon('fullscreen') + '</button>' +
            '</div>' +
          '</div>' +
          '<div id="kr-source-list" class="kr-source-list" role="group" aria-label="Источники видео" hidden></div>' +
          '<div class="kr-control-hint" id="kr-control-hint" hidden>Этот источник использует отдельный плеер. Управляйте видео внутри него, а здесь можно сменить источник.</div>' +
        '</div>' +
        '<div class="kr-watch-actions"><div class="kr-title-actions"><button type="button" id="kr-save-current" class="kr-action-outline" data-action="save-current">' + icon('heart') + ' Смотреть позже</button>' +
          '<button type="button" id="kr-mark-current" class="kr-action-outline" data-action="mark-current">' + icon('check') + ' Отметить просмотренным</button></div><div class="kr-watch-feedback"><span id="kr-player-status" role="status">Подключаем плеер</span><div id="kr-toast" class="kr-toast" role="status" aria-live="polite" hidden></div></div></div>' +
        '<div class="kr-watch-tools"><button type="button" data-action="theater" aria-pressed="false">Широкий экран</button><button type="button" data-action="retry">Переподключить плеер</button><button type="button" data-action="original" title="Исходный вид может перезапустить плеер">Исходная страница</button><a href="https://www.kinopoisk.ru/' + kind + '/' + id + '/" target="_blank" rel="noopener noreferrer">О фильме на Кинопоиске ' + icon('arrow', 16) + '</a></div>' +
        '<details class="kr-shortcut-help"><summary>Управление с клавиатуры</summary><p><kbd>Пробел</kbd> пауза · <kbd>J</kbd> / <kbd>L</kbd> ±10 сек · <kbd>F</kbd> полный экран. Внутри плеера действуют его клавиши.</p></details>' +
        '</section><aside class="kr-rail" aria-label="Рекомендации">' +
          '<section id="kr-next-section" class="kr-section" hidden><div class="kr-section-heading"><h2>Следующая часть</h2></div><div id="kr-next-card"></div></section>' +
          '<section id="kr-recommend-section" class="kr-section"><div class="kr-section-heading"><div><h2 id="kr-recommend-title">Вам может понравиться</h2><p id="kr-recommend-subtitle"></p></div></div><div id="kr-recommend-cards" class="kr-film-row"></div><button type="button" class="kr-recommend-more" data-action="recommend-more" aria-expanded="false" hidden>Показать ещё</button></section>' +
        '</aside></div>' +
        '<footer class="kr-footer"><span>История и коллекция хранятся в этом браузере</span><span>Kino Room</span></footer>' +
        '<dialog id="kr-library" class="kr-library" aria-labelledby="kr-library-title">' +
          '<div class="kr-library-head"><div><h2 id="kr-library-title">Моя библиотека</h2><p id="kr-library-current"></p></div><button type="button" class="kr-action-primary" data-action="close-library">' + icon('back') + ' К просмотру</button></div>' +
          '<div class="kr-library-tabs" role="tablist" aria-label="Разделы библиотеки">' +
            '<button type="button" id="kr-tab-continue" role="tab" data-library-view="continue" aria-selected="true" aria-controls="kr-continue">' + icon('play') + ' Продолжить <span id="kr-continue-count-aside">0</span></button>' +
            '<button type="button" id="kr-tab-history" role="tab" data-library-view="history" aria-selected="false" aria-controls="kr-history">' + icon('clock') + ' История <span id="kr-stat-total">0</span></button>' +
            '<button type="button" id="kr-tab-saved" role="tab" data-library-view="saved" aria-selected="false" aria-controls="kr-saved">' + icon('heart') + ' Смотреть позже <span id="kr-saved-count-aside">0</span></button>' +
          '</div>' +
          '<div class="kr-library-tools" id="kr-library-tools"><input id="kr-library-search" type="search" placeholder="Поиск по названию" aria-label="Поиск по библиотеке"><select id="kr-history-filter" aria-label="Фильтр истории"><option value="all">Вся история</option><option value="unfinished">Не досмотрено</option><option value="completed">Просмотрено</option></select></div>' +
          '<div class="kr-library-content">' +
            '<section id="kr-continue" class="kr-section" role="tabpanel" aria-labelledby="kr-tab-continue"><div class="kr-library-summary">Фильмы, которые вы начали, но ещё не досмотрели.</div><div id="kr-continue-cards" class="kr-film-row"></div></section>' +
            '<section id="kr-history" class="kr-section" role="tabpanel" aria-labelledby="kr-tab-history" hidden><div class="kr-library-summary"><span><span id="kr-stat-finished">0</span> просмотрено</span></div><div id="kr-history-cards" class="kr-film-row"></div></section>' +
            '<section id="kr-saved" class="kr-section" role="tabpanel" aria-labelledby="kr-tab-saved" hidden><div id="kr-saved-items"></div></section>' +
          '</div>' +
          '<div id="kr-library-toast" class="kr-library-toast" role="status" hidden></div><div class="kr-library-footer"><button type="button" data-action="export" class="kr-link-action">' + icon('download', 16) + ' Экспорт</button><button type="button" data-action="import" class="kr-link-action">' + icon('upload', 16) + ' Импорт</button><button type="button" data-action="clear-history" class="kr-link-action kr-danger">' + icon('trash', 16) + ' Очистить историю</button></div>' +
        '</dialog>' +
        '<input type="file" id="kr-import-file" accept=".json,application/json" hidden>' +
      '</main>';

    document.body.prepend(app);
    document.body.classList.add('kr-active');
    syncFilmHeader();
    titleObserver = new MutationObserver(() => syncFilmHeader());
    if (document.head) titleObserver.observe(document.head, { childList: true, characterData: true, subtree: true });
    app.addEventListener('click', handleClick);
    app.addEventListener('change', handleChange);
    el('#kr-library-search').addEventListener('input', () => renderLibrary(true));
    el('#kr-seek').addEventListener('input', event => {
      const input = event.target;
      input.style.setProperty('--kr-progress', (100 * Number(input.value) / Number(input.max)) + '%');
      input.setAttribute('aria-valuetext', formatTime(Number(input.value)));
    });
    el('#kr-library').addEventListener('cancel', event => { event.preventDefault(); closeLibrary(); });
    el('#kr-library').addEventListener('focusout', () => {
      queueMicrotask(() => { if (libraryDirty && !el('#kr-library').contains(document.activeElement)) renderLibrary(true); });
    });
    window.addEventListener('popstate', syncLibraryRoute);
    window.addEventListener('hashchange', syncLibraryRoute);
    window.addEventListener('keydown', handleKeydown);
    window.addEventListener('message', handlePlayerMessage);
    window.addEventListener('pagehide', flushProgress);
    window.addEventListener('pagehide', () => {
      clearInterval(handshakeTimer);
      clearTimeout(sourceTimer);
      clearTimeout(resumeTimer);
      clearTimeout(metadataTimer);
      titleObserver?.disconnect();
    });
    window.addEventListener('pageshow', event => { if (event.persisted) { syncLibraryRoute(); scanPlayer(); startHandshake(); } });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushProgress();
    });
    document.getElementById('kr-player-slot').addEventListener('load', onFrameLoad, true);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !ready) return;
      if (changes[HISTORY_CLEARED]) {
        suppressRecording = true;
        pendingResume = null;
        manualOverride = null;
        resumeOffered = true;
        el('#kr-resume').hidden = true;
      }
      if (pendingWrites) return;
      if (changes[STORAGE_HISTORY]) {
        const next = changes[STORAGE_HISTORY].newValue || {};
        if (history[id] && !next[id]) {
          suppressRecording = true;
          pendingResume = null;
          manualOverride = null;
          el('#kr-resume').hidden = true;
        }
        history = next;
      }
      if (changes[STORAGE_SAVED]) saved = changes[STORAGE_SAVED].newValue || {};
      if (changes[STORAGE_HISTORY] || changes[STORAGE_SAVED]) renderLibrary();
    });
    syncLibraryRoute();
  }

  function setStatus(message) {
    const status = el('#kr-player-status');
    if (status.textContent !== message) status.textContent = message;
  }

  function notify(message) {
    const toast = el('#kr-library')?.open ? el('#kr-library-toast') : el('#kr-toast');
    if (!toast) return;
    clearTimeout(toastTimer);
    el('#kr-toast').hidden = true;
    el('#kr-library-toast').hidden = true;
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 3500);
  }

  function libraryRoute() {
    return /^#kr-(continue|history|saved)$/.exec(location.hash)?.[1] || null;
  }

  function setLibraryView(view) {
    libraryView = ['continue', 'history', 'saved'].includes(view) ? view : 'continue';
    el('#kr-continue').hidden = libraryView !== 'continue';
    el('#kr-history').hidden = libraryView !== 'history';
    el('#kr-saved').hidden = libraryView !== 'saved';
    el('#kr-history-filter').hidden = libraryView !== 'history';
    el('#kr-library-current').textContent = 'Сейчас открыт: ' + current.title;
    for (const button of document.querySelectorAll('#kr-shell [data-library-view]')) {
      const selected = button.dataset.libraryView === libraryView;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    renderLibrary(true);
  }

  function syncLibraryRoute() {
    const dialog = el('#kr-library');
    const route = libraryRoute();
    closingLibrary = false;
    if (route) {
      if (nativeMode) restoreRoom();
      setLibraryView(route);
      if (!dialog.open) {
        dialog.showModal();
        el('[data-action="close-library"]').focus({ preventScroll: true });
      }
    } else if (dialog.open) {
      dialog.close();
      if (libraryTrigger?.isConnected) libraryTrigger.focus({ preventScroll: true });
      else el('#kr-watch').focus({ preventScroll: true });
      libraryTrigger = null;
    }
    if (!route && pendingNavigation) {
      const destination = pendingNavigation;
      pendingNavigation = '';
      location.assign(destination);
    }
  }

  function openLibrary(view, trigger) {
    closeSources();
    if (!el('#kr-library').open) libraryTrigger = trigger || document.activeElement;
    const hash = '#kr-' + view;
    if (location.hash !== hash) {
      if (libraryRoute()) window.history.replaceState(window.history.state, '', hash);
      else window.history.pushState({ ...(window.history.state || {}), krLibrary: true }, '', hash);
    }
    syncLibraryRoute();
  }

  function closeLibrary() {
    if (closingLibrary) return;
    if (!libraryRoute()) {
      if (el('#kr-library').open) el('#kr-library').close();
      return;
    }
    if (window.history.state?.krLibrary) {
      closingLibrary = true;
      window.history.back();
    } else {
      window.history.replaceState(window.history.state, '', location.pathname + location.search);
      syncLibraryRoute();
    }
  }

  function returnToWatch() {
    closeSources();
    if (el('#kr-library').open) closeLibrary();
    el('#kr-watch').scrollIntoView({ block: 'start', behavior: 'instant' });
    if (!el('#kr-library').open) el('#kr-watch').focus({ preventScroll: true });
  }

  function closeSources(focus = false) {
    el('#kr-source-list').hidden = true;
    const button = el('[data-action="sources"]');
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({ preventScroll: true });
  }

  function mountPlayer() {
    if (nativeMode) return false;
    const slot = el('#kr-player-slot');
    if (!slot) return false;
    const outside = !getFrame() && [...document.querySelectorAll('.kinobox')].find(item => !slot.contains(item) && item.querySelector('iframe.kinobox__iframe'));
    if (outside) {
      if (!originalAnchor?.isConnected || outside.parentNode !== originalAnchor.parentNode) {
        originalAnchor?.remove();
        originalAnchor = document.createComment('Kino Room: original player location');
        outside.before(originalAnchor);
      }
      flushProgress();
      slot.replaceChildren(outside);
    }
    const kinobox = slot.querySelector('.kinobox');
    if (!kinobox) return false;
    const next = getFrame();
    if (next !== player || (next && next.getAttribute('src') !== frameSrc)) {
      player = next;
      if (next && !next.title) next.title = 'Встроенный видеоплеер';
      frameSrc = next?.getAttribute('src') || '';
      onFrameLoad();
      renderSources();
    }
    return !!next;
  }

  function scanPlayer() {
    if (nativeMode) return;
    if (!mountPlayer() && player) {
      player = null;
      frameSrc = '';
      onFrameLoad();
    }
  }

  function setBridgeReady(available) {
    bridgeReady = available;
    el('.kr-player-card').classList.toggle('kr-no-bridge', !available);
    if (!available) el('[data-action="advanced"]').hidden = true;
    for (const control of document.querySelectorAll('#kr-shell [data-command], #kr-speed, #kr-seek')) {
      control.disabled = !available;
    }
    if (!available) {
      el('#kr-timing').textContent = '— / —';
      el('#kr-seek').value = '0';
      el('#kr-seek').style.setProperty('--kr-progress', '0%');
      el('#kr-speed').value = '1';
      const toggle = el('[data-command="toggle"]');
      toggle.innerHTML = icon('play');
      toggle.setAttribute('aria-label', 'Воспроизвести');
    }
  }

  function startHandshake() {
    clearInterval(handshakeTimer);
    let attempts = 0;
    sendCommand('state');
    handshakeTimer = setInterval(() => {
      if (bridgeReady || ++attempts > 12 || !document.getElementById('kr-shell')) {
        clearInterval(handshakeTimer);
        return;
      }
      sendCommand('state');
    }, 750);
  }

  function resetPlayerState() {
    clearTimeout(sourceTimer);
    clearTimeout(resumeTimer);
    clearTimeout(metadataTimer);
    metadataWaitStarted = 0;
    clearInterval(handshakeTimer);
    connection = crypto.randomUUID();
    mediaGeneration = null;
    lastProgressSignature = '';
    setBridgeReady(false);
    lastState = null;
    resumeOffered = false;
    pendingResume = null;
    el('#kr-resume').hidden = true;
    el('#kr-control-hint').hidden = true;
    setStatus('Подключаем плеер');
  }

  function beginSourceSwitch() {
    resetPlayerState();
    switchingSource = true;
    setStatus('Переключаем источник');
    sourceTimer = setTimeout(() => {
      if (switchingSource) {
        switchingSource = false;
        onFrameLoad();
      }
    }, 4000);
  }

  function onFrameLoad(event) {
    if (nativeMode || (event && event.target !== getFrame())) return;
    if (!switchingSource) flushProgress();
    switchingSource = false;
    resetPlayerState();
    sourceTimer = setTimeout(() => {
      if (!bridgeReady) {
        setStatus(getFrame() ? 'Управление внутри плеера' : 'Плеер не найден');
        el('#kr-control-hint').hidden = false;
        const previous = history[id];
        const remembered = previous && !previous.completed && previous.position > 0 ? ' Сохранённая позиция: ' + formatTime(previous.position) + '.' : '';
        el('#kr-control-hint').textContent = getFrame()
          ? 'Управляйте видео встроенными кнопками. Дополнительное управление и сохранение позиции для этого источника недоступны.' + remembered
          : 'Плеер не загрузился. Переподключите его или откройте исходную страницу.';
        const loading = el('.kr-loading');
        if (loading && !getFrame()) loading.textContent = 'Плеер не найден. Попробуйте переподключение.';
      }
    }, 3500);
    startHandshake();
  }

  function getFrame() {
    return el('#kr-player-slot iframe.kinobox__iframe');
  }

  function sendCommand(action, value) {
    const frame = getFrame();
    if (!frame) return false;
    try {
      if (new URL(frame.src).origin !== 'https://theatre.stravers.live') return false;
      frame.contentWindow.postMessage({ channel: CHANNEL, connection, type: 'command', action, value }, 'https://theatre.stravers.live');
      return true;
    } catch (_) {
      return false;
    }
  }

  function handlePlayerMessage(event) {
    const frame = getFrame();
    if (!frame || event.source !== frame.contentWindow || event.origin !== 'https://theatre.stravers.live') return;
    if (nativeMode || switchingSource || player !== frame) return;
    try { if (new URL(frame.src).origin !== event.origin) return; } catch (_) { return; }
    const msg = event.data;
    if (msg?.channel !== CHANNEL || msg.connection !== connection) return;
    if (msg.type === 'unavailable') {
      if (bridgeReady || lastState) {
        flushProgress();
        onFrameLoad();
      }
      return;
    }
    if (msg.type === 'error') {
      if (msg.action === 'toggle') notify('Нажмите кнопку воспроизведения внутри видеоплеера.');
      else if (msg.action === 'seek' || msg.action === 'skip') {
        if (pendingResume) delete pendingResume.target;
        clearTimeout(resumeTimer);
        notify('Этот источник пока не позволяет перемотать видео.');
      }
      return;
    }
    if (msg.type !== 'state') return;
    const state = msg.data;
    if (!state || !Number.isFinite(state.time) || !Number.isFinite(state.duration)) return;
    if (mediaGeneration !== null && (mediaGeneration !== state.mediaGeneration ||
        (state.reason === 'emptied' && lastState?.duration > 0))) {
      flushProgress();
      pendingResume = null;
      resumeOffered = false;
      lastProgressSignature = '';
      clearTimeout(resumeTimer);
      el('#kr-resume').hidden = true;
    }
    mediaGeneration = state.mediaGeneration;
    if (state.failed) {
      flushProgress();
      clearTimeout(sourceTimer);
      clearTimeout(metadataTimer);
      metadataWaitStarted = 0;
      setBridgeReady(false);
      lastState = null;
      el('#kr-resume').hidden = true;
      setStatus('Ошибка воспроизведения');
      el('#kr-control-hint').hidden = false;
      el('#kr-control-hint').textContent = 'Видео не загрузилось. Выберите другой источник или переподключите плеер.';
      return;
    }
    const hasMetadata = state.duration > 0 && state.readyState >= 1 && !state.advertisementActive;
    setBridgeReady(hasMetadata);
    el('.kr-player-card').classList.toggle('kr-native-controls', state.nativeControls === true);
    el('[data-action="advanced"]').hidden = !hasMetadata || state.nativeControls !== true;
    if (!lastState || Math.abs(lastState.time - state.time) >= .5 ||
        lastState.ended !== state.ended || state.reason === 'seeked' || state.reason === 'play') {
      stateObservedAt = Date.now();
    }
    lastState = state;
    clearTimeout(sourceTimer);
    if (!hasMetadata) {
      el('#kr-resume').hidden = true;
      if (state.advertisementActive) {
        clearTimeout(metadataTimer);
        metadataWaitStarted = 0;
        setStatus('Плеер занят сторонним содержимым');
        el('#kr-control-hint').hidden = false;
        el('#kr-control-hint').textContent = 'Видеоплеер временно занят сторонним содержимым. Управление и сохранение позиции возобновятся, когда видео станет доступно.';
        return;
      }
      if (!metadataWaitStarted) {
        metadataWaitStarted = Date.now();
        metadataTimer = setTimeout(() => {
          if (lastState && !(lastState.duration > 0 && lastState.readyState >= 1)) updateWaitingHint();
        }, 12000);
      }
      updateWaitingHint();
      return;
    }
    clearTimeout(metadataTimer);
    metadataWaitStarted = 0;
    el('#kr-timing').textContent = formatTime(state.time) + ' / ' + (state.duration ? formatTime(state.duration) : '—');
    const toggle = el('[data-command="toggle"]');
    const toggleLabel = state.paused ? 'Воспроизвести' : 'Пауза';
    if (toggle.getAttribute('aria-label') !== toggleLabel) {
      toggle.innerHTML = icon(state.paused ? 'play' : 'pause');
      toggle.setAttribute('aria-label', toggleLabel);
    }
    el('[data-command="mute"]').setAttribute('aria-pressed', String(!!state.muted));
    const seek = el('#kr-seek');
    seek.disabled = !(state.duration > 0 && state.seekable);
    for (const button of document.querySelectorAll('#kr-shell [data-command="skip"]')) button.disabled = seek.disabled;
    seek.max = String(Math.max(1, Math.floor(state.duration)));
    if (document.activeElement !== seek || !seek.matches(':active')) {
      seek.value = String(Math.min(Number(seek.max), Math.floor(Math.max(0, state.time))));
    }
    seek.style.setProperty('--kr-progress', (state.duration > 0 ? Math.min(100, 100 * state.time / state.duration) : 0) + '%');
    seek.setAttribute('aria-valuetext', formatTime(state.time));
    if ([0.75, 1, 1.25, 1.5, 2].includes(state.speed)) el('#kr-speed').value = String(state.speed);
    if (ready) offerResume(state);
    if (pendingResume && pendingResume.target == null && state.reason === 'seeked' &&
        !el('[data-action="resume"]').disabled && Math.abs(state.time - pendingResume.position) < 3) {
      pendingResume.target = pendingResume.position;
    }
    if (pendingResume?.target != null && !state.seeking && Math.abs(state.time - pendingResume.target) < 3) {
      const restarted = pendingResume.target === 0;
      pendingResume = null;
      clearTimeout(resumeTimer);
      el('#kr-resume').hidden = true;
      if (restarted && ready && state.duration > 0) recordPlayback(state);
    }
    if (state.reason === 'play') {
      suppressRecording = false;
      if (manualOverride === false) manualOverride = null;
    }
    updateReadyHint(state);
    if (ready && !pendingResume && !suppressRecording && !state.seeking && state.seekable && state.duration > 0 && (state.time >= 5 || state.ended)) {
      const now = Date.now();
      if (now - lastRecorded > 9500 || state.ended || state.reason === 'seeked' || state.reason === 'pause') {
        recordPlayback(state);
        lastRecorded = now;
      }
    }
  }

  function updateWaitingHint() {
    const delayed = metadataWaitStarted && Date.now() - metadataWaitStarted >= 12000;
    setStatus(delayed ? 'Видео ещё не загрузилось' : 'Ожидаем видео');
    el('#kr-control-hint').hidden = false;
    const previous = history[id];
    const remembered = previous && !previous.completed && previous.position > 0 ? ' Сохранённая позиция: ' + formatTime(previous.position) + '.' : '';
    el('#kr-control-hint').textContent = (delayed
      ? 'Плеер пока не передал данные о видео. Попробуйте другой источник или переподключение.'
      : 'Нажмите Play внутри видеоплеера. Если видео не запускается, попробуйте другой источник.') + remembered;
  }

  function updateReadyHint(state) {
    setStatus(!storageAvailable ? 'Сохранение недоступно' : !state.seekable ? 'Перемотка недоступна' :
      pendingResume ? 'Сохранённая позиция защищена' : 'Позиция сохраняется');
    el('#kr-control-hint').hidden = storageAvailable && state.seekable;
    if (!el('#kr-control-hint').hidden) el('#kr-control-hint').textContent = storageAvailable
      ? 'Этот источник не позволяет перематывать видео. Сохранённая позиция не будет заменена.'
      : 'Локальное хранилище недоступно. Видео можно смотреть, но прогресс не сохранится.';
  }

  function offerResume(state) {
    if (!state.duration) return;
    const previous = history[id];
    if (!pendingResume && resumeOffered) return;
    if (!pendingResume) {
      if (!previous || previous.completed || previous.position < 5 ||
          (Math.abs(previous.position - state.time) < 5 && (!previous.duration ||
            Math.abs(previous.duration - state.duration) <= Math.max(30, previous.duration * .1)))) {
        resumeOffered = true;
        return;
      }
      pendingResume = { position: previous.position };
    }
    resumeOffered = true;
    const compatible = pendingResume.position < state.duration && (!previous?.duration ||
      Math.abs(previous.duration - state.duration) <= Math.max(30, previous.duration * .1));
    const canSeek = state.seekable && compatible;
    el('[data-action="resume"]').disabled = !canSeek;
    el('[data-action="start-over"]').disabled = !state.seekable;
    el('[data-action="new-position"]').hidden = canSeek || !state.seekable;
    el('#kr-resume').hidden = false;
    el('#kr-resume-details').textContent = 'Остановились на ' + formatTime(pendingResume.position) +
      (canSeek ? ' из ' + formatTime(state.duration) : '. Эта позиция пока недоступна на выбранном источнике.');
  }

  function recordPlayback(state) {
    if (!storageAvailable || pendingResume || suppressRecording || state.advertisementActive) return;
    const existing = history[id];
    if (existing?.seenAt > stateObservedAt) return;
    const done = manualOverride !== null ? manualOverride : existing?.manualCompleted === true || state.ended || state.time / state.duration >= .96;
    const signature = [Math.floor(state.time), state.duration, done].join(':');
    if (lastProgressSignature === signature) return;
    lastProgressSignature = signature;
    history[id] = {
      id, type: kind, title: current.title, year: current.year,
      position: done ? 0 : Math.max(0, Math.min(state.duration, state.time)),
      duration: state.duration,
      completed: !!done,
      manualCompleted: manualOverride === true || (manualOverride === null && existing?.manualCompleted === true),
      seenAt: stateObservedAt || Date.now()
    };
    queueStore(STORAGE_HISTORY, { playback: true, set: { [id]: history[id] } }).then(ok => {
      if (!ok && lastProgressSignature === signature) lastProgressSignature = '';
    });
    renderLibrary();
  }

  function flushProgress() {
    if (!ready || !lastState || !lastState.seekable || lastState.advertisementActive || lastState.seeking || pendingResume || suppressRecording || lastState.duration <= 0 ||
        (lastState.time < 5 && !lastState.ended)) return;
    recordPlayback(lastState);
  }

  function queueStore(key, mutation) {
    if (!storageAvailable) return Promise.resolve(false);
    const snapshot = JSON.parse(JSON.stringify(mutation));
    pendingWrites++;
    writeQueue = writeQueue.catch(() => {}).then(async () => {
      const response = await chrome.runtime.sendMessage({ type: 'kr:store', key, mutation: snapshot });
      if (!response?.ok) throw new Error('Storage write failed');
      return true;
    }).catch(() => { notify('Не удалось сохранить коллекцию.'); return false; }).finally(async () => {
      pendingWrites--;
      if (!pendingWrites) {
        try {
          const result = await chrome.storage.local.get([STORAGE_HISTORY, STORAGE_SAVED]);
          if (!pendingWrites) {
            history = result[STORAGE_HISTORY] || {};
            saved = result[STORAGE_SAVED] || {};
            renderLibrary();
          }
        } catch (_) {}
      }
    });
    return writeQueue;
  }

  function updateControls() {
    const savedNow = !!saved[id];
    const saveButton = el('#kr-save-current');
    saveButton.classList.toggle('kr-selected', savedNow);
    saveButton.innerHTML = icon(savedNow ? 'check' : 'heart') + (savedNow ? ' Сохранено' : ' Смотреть позже');
    saveButton.setAttribute('aria-pressed', String(savedNow));
    const done = !!history[id]?.completed;
    const mark = el('#kr-mark-current');
    saveButton.disabled = !storageAvailable;
    mark.disabled = !storageAvailable;
    mark.classList.toggle('kr-selected', done);
    mark.innerHTML = icon('check') + (done ? ' Просмотрено' : ' Отметить просмотренным');
    mark.setAttribute('aria-pressed', String(done));
  }

  function makeCard(film, options = {}) {
    const record = history[film.id];
    const link = node('a', 'kr-film-card');
    link.href = filmUrl(film);
    if (options.targetBlank) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    link.dataset.filmId = film.id;
    if (film.id === id) link.setAttribute('aria-label', 'Вернуться к текущему фильму: ' + film.title);
    link.title = 'Открыть «' + film.title + '»';
    const poster = node('div', 'kr-poster');
    const backdrop = node('div', 'kr-poster-fallback');
    backdrop.textContent = (film.title || '?').split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
    const img = document.createElement('img');
    img.src = 'https://st.kp.yandex.net/images/film_iphone/iphone360_' + film.id + '.jpg';
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => { img.remove(); });
    poster.append(backdrop, img);
    if (record?.completed) poster.append(node('span', 'kr-poster-badge', 'Просмотрено'));
    if (record?.duration > 0 && !record.completed && record.position > 0) {
      const bar = node('span', 'kr-poster-progress');
      const fill = node('span');
      fill.style.width = Math.min(100, 100 * record.position / record.duration) + '%';
      bar.append(fill);
      poster.append(bar);
    }
    const copy = node('div', 'kr-card-text');
    copy.append(node('strong', '', film.title));
    const continuing = !!record && !record.completed && record.position > 0;
    const detail = record?.completed ? 'Просмотрено' : continuing ? 'Продолжить с ' + formatTime(record.position) : options.note || film.genre;
    copy.append(node('span', continuing ? 'kr-card-action' : '', [film.year, detail].filter(Boolean).join(' · ') || 'Фильм'));
    if (film.id === id) copy.append(node('span', 'kr-now-playing', 'Текущий фильм'));
    link.append(poster, copy);
    return link;
  }

  function fillCards(selector, films, note, options = {}) {
    const target = el(selector);
    if (!target) return;
    target.replaceChildren();
    if (!films.length) {
      const empty = node('p', 'kr-empty', note || 'Здесь появятся фильмы после первого просмотра.');
      target.append(empty);
      return;
    }
    for (const film of films) target.append(makeCard(film, options));
  }

  function uniqueFilms(films) {
    const map = new Map();
    for (const film of films) if (film?.id && /^\d{1,9}$/.test(film.id) && !map.has(film.id)) map.set(film.id, film);
    return [...map.values()];
  }

  function nextFilm() {
    const family = current.group && CATALOG.catalog.filter(film => film.group === current.group);
    if (family?.length) {
      const currentIndex = family.findIndex(film => film.id === id);
      if (currentIndex >= 0) return family[currentIndex + 1] || null;
    }
    return metadata?.next && metadata.next.id !== id
      ? { ...metadata.next, year: metadata.series?.find(film => film.id === metadata.next.id)?.year }
      : null;
  }

  function recommendations(next) {
    const series = metadata?.series || [];
    const sameFamily = current.group ? CATALOG.catalog.filter(film => film.group === current.group) : [];
    const similarFamily = (CATALOG.affinities[current.group] || []).flatMap(group =>
      CATALOG.catalog.filter(film => film.group === group));
    const recentlySeen = Object.values(history).sort((a, b) => b.seenAt - a.seenAt);
    const fromHistory = recentlySeen.flatMap(film => {
      const group = CATALOG.byId[film.id]?.group;
      return group ? CATALOG.catalog.filter(candidate => (CATALOG.affinities[group] || []).includes(candidate.group)) : [];
    });
    const available = uniqueFilms([...sameFamily, ...series, ...similarFamily, ...(metadata?.related || []), ...fromHistory])
      .filter(film => film.id !== id && film.id !== next?.id);
    if (available.length) {
      const sorted = [...available.filter(film => !history[film.id]?.completed), ...available.filter(film => history[film.id]?.completed)];
      return { films: sorted.slice(0, 12), personal: true };
    }
    return {
      films: CATALOG.catalog.filter(film => !history[film.id] && film.id !== id).filter((_, index) => index % 2 === 0).slice(0, 8),
      personal: false
    };
  }

  function renderRecommendations() {
    const next = nextFilm();
    const nextSection = el('#kr-next-section');
    nextSection.hidden = !next;
    if (next) {
      const target = el('#kr-next-card');
      target.replaceChildren();
      const link = node('a', 'kr-next-feature');
      link.href = filmUrl(next);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.dataset.filmId = next.id;
      const image = node('div', 'kr-next-art');
      const img = document.createElement('img');
      img.src = 'https://st.kp.yandex.net/images/film_iphone/iphone360_' + next.id + '.jpg';
      img.alt = '';
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      image.append(img);
      const details = node('div', 'kr-next-info');
      details.append(node('strong', '', next.title));
      details.append(node('p', '', [next.year, 'Продолжение'].filter(Boolean).join(' · ')));
      const action = node('span', 'kr-next-link', 'Смотреть →');
      details.append(action);
      link.append(image, details);
      target.append(link);
    }
    const result = recommendations(next);
    el('#kr-recommend-title').textContent = result.personal ? 'Вам может понравиться' : 'Другие фильмы';
    el('#kr-recommend-subtitle').textContent = result.personal
      ? 'По франшизе, жанру и вашей истории'
      : 'Подборка фэнтези и приключений';
    recommendedFilms = result.films;
    renderRecommendationCards();
  }

  function renderRecommendationCards() {
    fillCards('#kr-recommend-cards', recommendationsExpanded ? recommendedFilms : recommendedFilms.slice(0, 6), '', { targetBlank: true });
    const button = el('[data-action="recommend-more"]');
    button.hidden = recommendedFilms.length <= 6;
    button.textContent = recommendationsExpanded ? 'Свернуть' : 'Показать ещё ' + (recommendedFilms.length - 6);
    button.setAttribute('aria-expanded', String(recommendationsExpanded));
  }

  function renderLibrary(force = false) {
    if (!ready) return;
    const records = Object.values(history)
      .filter(record => record && /^\d{1,9}$/.test(record.id) && typeof record.title === 'string')
      .sort((a, b) => b.seenAt - a.seenAt);
    const unfinished = records.filter(record => !record.completed && Number(record.position) > 0);
    el('#kr-stat-total').textContent = records.length;
    el('#kr-stat-finished').textContent = records.filter(record => record.completed).length;
    el('#kr-continue-count').textContent = unfinished.length;
    el('#kr-continue-count-aside').textContent = unfinished.length;
    const savedItems = Object.values(saved).filter(record => record && /^\d{1,9}$/.test(record.id) && typeof record.title === 'string').sort((a, b) => b.addedAt - a.addedAt);
    el('#kr-saved-count').textContent = savedItems.length;
    el('#kr-saved-count-aside').textContent = savedItems.length;
    updateControls();
    const dialog = el('#kr-library');
    if (!force && (!dialog.open || document.activeElement?.closest('#kr-continue-cards, #kr-history-cards, #kr-saved-items'))) {
      libraryDirty = true;
      return;
    }
    libraryDirty = false;
    const query = el('#kr-library-search').value.trim().toLocaleLowerCase('ru');
    const filter = el('#kr-history-filter').value;
    const matches = film => !query || film.title.toLocaleLowerCase('ru').includes(query);
    const visibleContinue = unfinished.filter(matches);
    fillCards('#kr-continue-cards', visibleContinue, query
      ? 'Нет фильмов по этому запросу.'
      : unfinished.length
        ? 'Нет незавершённых фильмов по этому запросу.'
        : 'Здесь появятся фильмы, которые вы начали, но не досмотрели. Сохранённая позиция будет показана, если источник поддерживает перемотку.');
    const visibleHistory = records.filter(record => matches(record) &&
      (filter === 'all' || (filter === 'completed' ? record.completed : !record.completed)));
    fillCards('#kr-history-cards', visibleHistory, records.length
      ? 'Нет фильмов по этому запросу.'
      : 'История пока пуста. Фильмы появятся после начала просмотра.');
    const container = el('#kr-saved-items');
    container.replaceChildren();
    const visibleSaved = savedItems.filter(matches);
    if (!visibleSaved.length) {
      container.append(node('p', 'kr-empty', savedItems.length ? 'Нет фильмов по этому запросу.' : 'Добавляйте фильмы в список «Смотреть позже».'));
    } else {
      for (const film of visibleSaved) {
        const row = node('div', 'kr-saved-item');
        const link = makeCard(film);
        const remove = node('button', '', '×');
        remove.type = 'button';
        remove.dataset.removeSaved = film.id;
        remove.setAttribute('aria-label', 'Убрать «' + film.title + '» из списка');
        row.append(link, remove);
        container.append(row);
      }
    }
  }

  function sourceLabel(item) {
    const raw = item?.getAttribute('title') || item?.textContent || '';
    return raw.replace(/^\s*\d+\s*::\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Источник видео';
  }

  function renderSources() {
    const sourceList = el('#kr-source-list');
    if (!sourceList) return;
    const focusedIndex = sourceList.contains(document.activeElement) ? document.activeElement.dataset.sourceIndex : undefined;
    sourceList.replaceChildren();
    const sources = getSourceItems();
    const active = sources.findIndex(item => item.classList.contains('kinobox__menuItem--active'));
    const sourceButton = el('[data-action="sources"]');
    const label = active >= 0 ? sourceLabel(sources[active]) : 'Выбрать источник';
    sourceButton.innerHTML = icon('settings');
    sourceButton.append(node('span', 'kr-source-label', label));
    sourceButton.title = label;
    sourceButton.setAttribute('aria-label', label + '. Выбрать источник');
    if (!sources.length) {
      sourceList.append(node('p', 'kr-empty', 'Другие источники на этой странице не найдены.'));
      if (focusedIndex !== undefined) sourceButton.focus({ preventScroll: true });
      return;
    }
    sourceList.append(node('strong', 'kr-source-heading', 'Выберите источник видео'));
    for (let index = 0; index < sources.length; index++) {
      const original = sources[index];
      const button = node('button', 'kr-source-choice');
      button.type = 'button';
      button.dataset.sourceIndex = String(index);
      const selected = original.classList.contains('kinobox__menuItem--active');
      if (selected) button.classList.add('kr-source-active');
      button.setAttribute('aria-pressed', String(selected));
      button.append(node('span', '', 'Источник ' + (index + 1)), node('small', '', sourceLabel(original)));
      if (selected) button.append(node('span', 'kr-source-check', '✓'));
      sourceList.append(button);
    }
    if (focusedIndex !== undefined && !sourceList.hidden) {
      ([...sourceList.querySelectorAll('[data-source-index]')].find(button => button.dataset.sourceIndex === focusedIndex) || sourceButton).focus({ preventScroll: true });
    }
  }

  function getSourceItems() {
    return [...(el('#kr-player-slot .kinobox')?.querySelectorAll('.kinobox__menuItem') || [])].slice(0, 20);
  }

  function setAdvanced(expanded) {
    el('.kr-player-card').classList.toggle('kr-advanced-controls', expanded);
    const button = el('[data-action="advanced"]');
    button.textContent = expanded ? 'Свернуть управление' : 'Доп. управление';
    button.setAttribute('aria-expanded', String(expanded));
  }

  function setTheater(enabled) {
    document.getElementById('kr-shell').classList.toggle('kr-theater', enabled);
    const button = el('[data-action="theater"]');
    button.textContent = enabled ? 'Обычный экран' : 'Широкий экран';
    button.setAttribute('aria-pressed', String(enabled));
  }

  function handleClick(event) {
    const libraryTab = event.target.closest('[data-library-view]');
    if (libraryTab) {
      openLibrary(libraryTab.dataset.libraryView, libraryTab);
      return;
    }
    const filmLink = event.target.closest('a[data-film-id]');
    if (filmLink && filmLink.dataset.filmId === id && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      returnToWatch();
      return;
    }
    if (filmLink) {
      if (closingLibrary) { event.preventDefault(); return; }
      flushProgress();
      if (el('#kr-library').open && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        pendingNavigation = filmLink.href;
        closeLibrary();
        return;
      }
    }
    const remove = event.target.closest('[data-remove-saved]');
    if (remove) {
      if (!ready || !storageAvailable) return;
      delete saved[remove.dataset.removeSaved];
      queueStore(STORAGE_SAVED, { remove: [remove.dataset.removeSaved] }).then(ok => {
        if (ok) notify('Фильм удалён из списка');
      });
      renderLibrary(true);
      el('#kr-library-search').focus();
      return;
    }
    const source = event.target.closest('[data-source-index]');
    if (source) {
      const target = getSourceItems()[Number(source.dataset.sourceIndex)];
      if (target) {
        if (!target.classList.contains('kinobox__menuItem--active')) {
          flushProgress();
          beginSourceSwitch();
          target.click();
          scanPlayer();
        }
        closeSources(true);
        setTimeout(renderSources, 400);
      }
      return;
    }
    const command = event.target.closest('[data-command]');
    if (command) {
      const action = command.dataset.command;
      if (!bridgeReady || !sendCommand(action, Number(command.dataset.value))) {
        notify('Для этого источника используйте управление внутри плеера.');
      }
      return;
    }
    const action = event.target.closest('[data-action]')?.dataset.action;
    switch (action) {
      case 'home':
      case 'watch':
        returnToWatch();
        break;
      case 'close-library':
        closeLibrary();
        break;
      case 'advanced': {
        setAdvanced(!el('.kr-player-card').classList.contains('kr-advanced-controls'));
        break;
      }
      case 'recommend-more':
        recommendationsExpanded = !recommendationsExpanded;
        renderRecommendationCards();
        if (!recommendationsExpanded) el('#kr-recommend-section').scrollIntoView({ block: 'start' });
        break;
      case 'theater': {
        setTheater(!document.getElementById('kr-shell').classList.contains('kr-theater'));
        returnToWatch();
        break;
      }
      case 'retry':
        flushProgress();
        if (getFrame()) {
          beginSourceSwitch();
          const frame = getFrame();
          frame.src = frame.src;
        } else { onFrameLoad(); scanPlayer(); if (!getFrame()) location.reload(); }
        returnToWatch();
        break;
      case 'original':
        showOriginal();
        break;
      case 'sources': {
        const list = el('#kr-source-list');
        renderSources();
        list.hidden = !list.hidden;
        el('[data-action="sources"]').setAttribute('aria-expanded', String(!list.hidden));
        break;
      }
      case 'fullscreen': {
        const frame = el('.kr-player-card');
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else frame.requestFullscreen?.().catch(() => notify('Полный экран недоступен для этого плеера.'));
        break;
      }
      case 'resume': {
        const savedTime = pendingResume?.position;
        if (bridgeReady && Number.isFinite(savedTime) && sendCommand('seek', savedTime)) {
          pendingResume.target = savedTime;
          clearTimeout(resumeTimer);
          resumeTimer = setTimeout(() => {
            if (pendingResume?.target === savedTime) {
              delete pendingResume.target;
              notify('Не удалось перейти к сохранённой позиции. Попробуйте ещё раз.');
            }
          }, 3500);
        }
        break;
      }
      case 'start-over':
        if (bridgeReady && pendingResume && sendCommand('seek', 0)) {
          pendingResume.target = 0;
          clearTimeout(resumeTimer);
          resumeTimer = setTimeout(() => {
            if (pendingResume?.target === 0) {
              delete pendingResume.target;
              notify('Не удалось начать заново. Сохранённая позиция не изменена.');
            }
          }, 3500);
        }
        break;
      case 'new-position':
        if (pendingResume && lastState?.duration > 0 && window.confirm('Заменить сохранённую позицию текущим просмотром?')) {
          pendingResume = null;
          resumeOffered = true;
          el('#kr-resume').hidden = true;
          if (lastState.seekable) recordPlayback(lastState);
          updateReadyHint(lastState);
        }
        break;
      case 'save-current': {
        if (!ready || !storageAvailable) return;
        if (saved[id]) {
          delete saved[id];
          queueStore(STORAGE_SAVED, { remove: [id] }).then(ok => {
            if (ok) notify('Удалено из списка «Смотреть позже»');
          });
        } else {
          saved[id] = { id, type: kind, title: current.title, year: current.year, addedAt: Date.now() };
          queueStore(STORAGE_SAVED, { set: { [id]: saved[id] } }).then(ok => {
            if (ok) notify('Добавлено в список «Смотреть позже»');
          });
        }
        renderLibrary(true);
        break;
      }
      case 'mark-current': {
        if (!ready || !storageAvailable) return;
        const completed = !history[id]?.completed;
        manualOverride = completed;
        suppressRecording = false;
        pendingResume = null;
        el('#kr-resume').hidden = true;
        history[id] = {
          id, type: kind, title: current.title, year: current.year, seenAt: Date.now(),
          position: completed ? 0 : (lastState?.time || 0),
          duration: lastState?.duration || history[id]?.duration || 0,
          completed, manualCompleted: completed
        };
        queueStore(STORAGE_HISTORY, { set: { [id]: history[id] } }).then(ok => {
          if (ok) notify(completed ? 'Фильм отмечен как просмотренный' : 'Отметка о просмотре снята');
        });
        renderLibrary(true);
        break;
      }
      case 'continue':
        openLibrary('continue', event.target.closest('button'));
        break;
      case 'saved':
        openLibrary('saved', event.target.closest('button'));
        break;
      case 'export':
        exportData();
        break;
      case 'import':
        el('#kr-import-file').click();
        break;
      case 'clear-history':
        if (storageAvailable && Object.keys(history).length && window.confirm('Удалить всю историю просмотра? Список «Смотреть позже» останется.')) {
          suppressRecording = true;
          manualOverride = null;
          pendingResume = null;
          resumeOffered = true;
          el('#kr-resume').hidden = true;
          history = {};
          queueStore(STORAGE_HISTORY, { clear: true }).then(ok => {
            if (ok) notify('История просмотра очищена');
          });
          renderLibrary(true);
        }
        break;
    }
  }

  function handleChange(event) {
    if (event.target.id === 'kr-history-filter') renderLibrary(true);
    if (event.target.id === 'kr-seek' && bridgeReady) {
      const time = Number(event.target.value);
      if (Number.isFinite(time) && lastState?.seekable && sendCommand('seek', time)) {
        if (pendingResume) {
          pendingResume.target = time;
          clearTimeout(resumeTimer);
          resumeTimer = setTimeout(() => {
            if (pendingResume?.target === time) {
              delete pendingResume.target;
              notify('Не удалось перемотать видео. Сохранённая позиция не изменена.');
            }
          }, 3500);
        }
      }
    }
    if (event.target.id === 'kr-speed') {
      if (!bridgeReady || !sendCommand('speed', Number(event.target.value))) {
        event.target.value = '1';
        notify('Скорость этого источника настраивается внутри плеера.');
      }
    }
    if (event.target.id === 'kr-import-file') {
      importData(event.target.files?.[0]);
      event.target.value = '';
    }
  }

  function handleKeydown(event) {
    if (event.key === 'Escape' && !el('#kr-source-list').hidden && !el('#kr-library').open) {
      closeSources(true);
      event.preventDefault();
      return;
    }
    if (el('#kr-library').open) {
      const tabs = [...el('#kr-library').querySelectorAll('[role="tab"]')];
      const currentIndex = tabs.indexOf(document.activeElement);
      if (currentIndex >= 0 && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
          (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        const next = tabs[nextIndex];
        event.preventDefault();
        openLibrary(next.dataset.libraryView, next);
        next.focus({ preventScroll: true });
      }
      return;
    }
    if (nativeMode || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat ||
        event.target?.closest?.('a, summary, [role="button"]') ||
        /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(event.target?.tagName || '') || event.target?.isContentEditable) return;
    let action;
    let value;
    if (event.code === 'Space') action = 'toggle';
    else if (event.key.toLowerCase() === 'j') { action = 'skip'; value = -10; }
    else if (event.key.toLowerCase() === 'l') { action = 'skip'; value = 10; }
    else if (event.key.toLowerCase() === 'f') {
      el('[data-action="fullscreen"]').click();
      event.preventDefault();
      return;
    }
    if (action && bridgeReady && (action !== 'skip' || lastState?.seekable)) {
      event.preventDefault();
      sendCommand(action, value);
    }
  }

  function exportData() {
    const payload = JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), history, saved }, null, 2);
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kino-room-collection.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Коллекция выгружена в JSON');
  }

  function showOriginal() {
    flushProgress();
    nativeMode = true;
    clearInterval(handshakeTimer);
    clearTimeout(sourceTimer);
    clearTimeout(metadataTimer);
    const kinobox = el('#kr-player-slot .kinobox');
    if (kinobox && originalAnchor?.isConnected) originalAnchor.after(kinobox);
    else if (kinobox) document.body.append(kinobox);
    document.body.classList.remove('kr-active');
    document.getElementById('kr-shell').hidden = true;
    let restore = document.getElementById('kr-restore');
    if (!restore) {
      restore = node('button', '', 'Вернуться в Kino Room');
      restore.id = 'kr-restore';
      restore.type = 'button';
      restore.addEventListener('click', restoreRoom);
      document.body.append(restore);
    }
    restore.hidden = false;
    restore.focus();
  }

  function restoreRoom() {
    if (!nativeMode) return;
    document.getElementById('kr-restore').hidden = true;
    nativeMode = false;
    player = null;
    frameSrc = '';
    document.getElementById('kr-shell').hidden = false;
    document.body.classList.add('kr-active');
    scanPlayer();
    if (!libraryRoute()) returnToWatch();
  }

  function sanitizeRecord(record, key, savedRecord) {
    if (!record || typeof record !== 'object' || !/^\d{1,9}$/.test(key) ||
        typeof record.title !== 'string' || record.title.length > 200) return null;
    const base = {
      id: key,
      type: record.type === 'series' ? 'series' : 'film',
      title: record.title.slice(0, 200),
      year: Number(record.year) || null
    };
    if (savedRecord) return { ...base, addedAt: Number(record.addedAt) || Date.now() };
    return {
      ...base,
      seenAt: Number(record.seenAt) || Date.now(),
      position: Number.isFinite(record.position) && record.position >= 0 ? Math.min(record.position, 100000) : 0,
      duration: Number.isFinite(record.duration) && record.duration >= 0 ? Math.min(record.duration, 100000) : 0,
      completed: record.completed === true,
      manualCompleted: record.manualCompleted === true
    };
  }

  async function importData(file) {
    if (!file || !storageAvailable) return;
    if (file.size > 2_000_000) {
      notify('Файл слишком большой для импорта.');
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      if (data.version !== 2 || typeof data.history !== 'object' || typeof data.saved !== 'object' ||
          !data.history || !data.saved || Array.isArray(data.history) || Array.isArray(data.saved)) {
        throw new Error('Формат файла не поддерживается.');
      }
      const importedHistory = {};
      const importedSaved = {};
      for (const [key, record] of Object.entries(data.history)) {
        const valid = sanitizeRecord(record, key, false);
        if (valid) importedHistory[key] = valid;
      }
      for (const [key, record] of Object.entries(data.saved)) {
        const valid = sanitizeRecord(record, key, true);
        if (valid) importedSaved[key] = valid;
      }
      history = { ...history, ...importedHistory };
      saved = { ...saved, ...importedSaved };
      const firstWrite = queueStore(STORAGE_HISTORY, { set: importedHistory });
      const secondWrite = queueStore(STORAGE_SAVED, { set: importedSaved });
      renderLibrary(true);
      renderRecommendations();
      const results = await Promise.all([firstWrite, secondWrite]);
      notify(results.every(Boolean) ? 'Коллекция импортирована' : 'Не все записи удалось сохранить. Проверьте коллекцию.');
    } catch (_) {
      notify('Не удалось прочитать файл коллекции.');
    }
  }

  async function initializeData() {
    try {
      const result = await chrome.storage.local.get([STORAGE_HISTORY, STORAGE_SAVED, STORAGE_SETTINGS]);
      setTheater(result[STORAGE_SETTINGS]?.theater === true);
      setAdvanced(result[STORAGE_SETTINGS]?.advanced === true);
      history = result[STORAGE_HISTORY] && typeof result[STORAGE_HISTORY] === 'object' ? result[STORAGE_HISTORY] : {};
      saved = result[STORAGE_SAVED] && typeof result[STORAGE_SAVED] === 'object' ? result[STORAGE_SAVED] : {};
      storageAvailable = true;
    } catch (_) {
      notify('Локальное хранилище недоступно.');
    }
    ready = true;
    syncStoredMetadata();
    renderLibrary(true);
    renderRecommendations();
    if (lastState && bridgeReady) {
      offerResume(lastState);
      updateReadyHint(lastState);
    } else if (lastState && !lastState.advertisementActive) updateWaitingHint();
    chrome.runtime.sendMessage({ type: 'kr:metadata', id }, response => {
      if (chrome.runtime.lastError || !response?.ok || !response.data) return;
      metadata = response.data;
      if (!known && metadata.title && current.title.startsWith('Фильм №')) {
        current.title = metadata.title;
        syncFilmHeader();
        syncStoredMetadata();
      }
      renderRecommendations();
    });
  }

  if (!document.body) return;
  createInterface();
  mountPlayer();
  if (!player) onFrameLoad();
  let scanScheduled = false;
  mountObserver = new MutationObserver(() => {
    if (scanScheduled || nativeMode) return;
    scanScheduled = true;
    requestAnimationFrame(() => { scanScheduled = false; scanPlayer(); });
  });
  mountObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  initializeData();
})();
