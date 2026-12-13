'use strict';
const HISTORY = 'kr-history-v2';
const SAVED = 'kr-saved-v2';
let history = {};
let saved = {};
let view = 'continue';
const collection = document.getElementById('collection');
const search = document.getElementById('search');

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function formatTime(seconds) {
  const value = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value % 3600 / 60);
  return (hours ? hours + ':' : '') + String(minutes).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0');
}

function valid(records) {
  return Object.values(records || {}).filter(item => item && /^\d{1,9}$/.test(item.id) && typeof item.title === 'string');
}

function render() {
  const focusedId = document.activeElement?.closest('.entry')?.dataset.filmId;
  const watched = valid(history).sort((a, b) => b.seenAt - a.seenAt);
  const unfinished = watched.filter(film => !film.completed && Number(film.position) > 0);
  const queued = valid(saved).sort((a, b) => b.addedAt - a.addedAt);
  document.getElementById('continue-count').textContent = unfinished.length;
  document.getElementById('history-count').textContent = watched.length;
  document.getElementById('saved-count').textContent = queued.length;
  const query = search.value.trim().toLocaleLowerCase('ru');
  const items = (view === 'continue' ? unfinished : view === 'history' ? watched : queued)
    .filter(f => !query || f.title.toLocaleLowerCase('ru').includes(query));
  const tab = document.querySelector('[data-view="' + view + '"]');
  collection.setAttribute('aria-labelledby', tab?.id || '');
  collection.replaceChildren();
  if (!items.length) {
    const empty = query ? 'Ничего не найдено.' : view === 'continue'
      ? 'Здесь появятся фильмы, которые вы начали, но ещё не досмотрели.'
      : view === 'history' ? 'После начала просмотра здесь появится история.'
        : 'Сохраняйте фильмы, чтобы вернуться к ним позже.';
    collection.append(node('p', 'empty', empty));
    if (focusedId) collection.focus({ preventScroll: true });
    return;
  }
  for (const film of items) {
    const record = history[film.id];
    const continuing = !!record && !record.completed && Number(record.position) > 0;
    const anchor = node('a', 'entry');
    anchor.href = 'https://www.kinokino.win/' + (film.type === 'series' ? 'series' : 'film') + '/' + film.id + '/';
    anchor.dataset.filmId = film.id;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.setAttribute('aria-label', (continuing ? 'Продолжить ' : 'Открыть ') + film.title + (continuing ? ' с ' + formatTime(record.position) : ''));
    const poster = node('div', 'poster');
    poster.append(node('span', 'poster-fallback', film.title.trim().slice(0, 1).toUpperCase() || 'К'));
    const image = node('img');
    image.src = 'https://st.kp.yandex.net/images/film_iphone/iphone360_' + film.id + '.jpg';
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.remove());
    poster.append(image);
    if (record?.duration > 0 && continuing) {
      const progress = node('div', 'progress');
      const fill = node('span');
      fill.style.width = Math.min(100, 100 * record.position / record.duration) + '%';
      progress.append(fill);
      poster.append(progress);
    }
    const copy = node('div', 'copy');
    copy.append(node('strong', '', film.title));
    const detail = view === 'saved' ? 'В списке' : record?.completed ? 'Просмотрено' : continuing ? 'Продолжить с ' + formatTime(record.position) : 'Открыть';
    const details = [film.year, detail];
    copy.append(node('span', continuing && view !== 'saved' ? 'resume' : '', details.filter(Boolean).join(' · ')));
    anchor.append(poster, copy);
    collection.append(anchor);
  }
  if (focusedId) {
    const next = [...collection.querySelectorAll('.entry')].find(entry => entry.dataset.filmId === focusedId);
    (next || collection).focus({ preventScroll: true });
  }
}

document.querySelector('nav').addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (!button) return;
  view = button.dataset.view;
  for (const item of document.querySelectorAll('[data-view]')) {
    item.setAttribute('aria-selected', String(item === button));
    item.tabIndex = item === button ? 0 : -1;
  }
  render();
});
document.querySelector('nav').addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const tabs = [...document.querySelectorAll('[data-view]')];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0) return;
  event.preventDefault();
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
    (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  const next = tabs[index];
  next.focus();
  next.click();
});
search.addEventListener('input', render);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[HISTORY]) history = changes[HISTORY].newValue || {};
  if (changes[SAVED]) saved = changes[SAVED].newValue || {};
  if (changes[HISTORY] || changes[SAVED]) render();
});
chrome.storage.local.get([HISTORY, SAVED]).then(data => {
  history = data[HISTORY] || {};
  saved = data[SAVED] || {};
  render();
}).catch(() => collection.replaceChildren(node('p', 'empty', 'Не удалось прочитать локальную библиотеку.')));
