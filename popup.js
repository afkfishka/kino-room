'use strict';
const HISTORY = 'kr-history-v2';
const SAVED = 'kr-saved-v2';
let history = {};
let saved = {};
let view = 'history';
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
  const watched = valid(history).sort((a, b) => b.seenAt - a.seenAt);
  const queued = valid(saved).sort((a, b) => b.addedAt - a.addedAt);
  document.getElementById('history-count').textContent = watched.length;
  document.getElementById('saved-count').textContent = queued.length;
  const query = search.value.trim().toLocaleLowerCase('ru');
  const items = (view === 'history' ? [...watched.filter(f => !f.completed), ...watched.filter(f => f.completed)] : queued)
    .filter(f => !query || f.title.toLocaleLowerCase('ru').includes(query));
  collection.replaceChildren();
  if (!items.length) {
    collection.append(node('p', 'empty', query ? 'Ничего не найдено.' : view === 'history'
      ? 'После просмотра фильма здесь появится история.' : 'Сохраняйте фильмы, чтобы вернуться к ним позже.'));
    return;
  }
  for (const film of items) {
    const record = history[film.id];
    const anchor = node('a', 'entry');
    anchor.href = 'https://www.kinokino.win/' + (film.type === 'series' ? 'series' : 'film') + '/' + film.id + '/';
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    const poster = node('div', 'poster');
    poster.append(node('span', 'poster-fallback', film.title.trim().slice(0, 1).toUpperCase() || 'К'));
    const image = node('img');
    image.src = 'https://st.kp.yandex.net/images/film_iphone/iphone360_' + film.id + '.jpg';
    image.alt = '';
    image.loading = 'lazy';
    image.addEventListener('error', () => image.remove());
    poster.append(image);
    if (record?.duration > 0 && record.position > 0 && !record.completed) {
      const progress = node('div', 'progress');
      const fill = node('span');
      fill.style.width = Math.min(100, 100 * record.position / record.duration) + '%';
      progress.append(fill);
      poster.append(progress);
    }
    const copy = node('div', 'copy');
    copy.append(node('strong', '', film.title));
    const details = [film.year, record?.completed ? 'Просмотрено' : record?.position > 0 ? 'Продолжить с ' + formatTime(record.position) : 'Смотреть'];
    copy.append(node('span', record?.position > 0 && !record.completed ? 'resume' : '', details.filter(Boolean).join(' · ')));
    anchor.append(poster, copy);
    collection.append(anchor);
  }
}

document.querySelector('nav').addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (!button) return;
  view = button.dataset.view;
  for (const item of document.querySelectorAll('[data-view]')) item.setAttribute('aria-pressed', String(item === button));
  render();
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
