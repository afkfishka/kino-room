'use strict';

const ID_PATTERN = /^\d{1,9}$/;
const CACHE_KEY = 'kr-wikidata-cache-v3';
const CACHE_AGE = 7 * 24 * 60 * 60 * 1000;
const LIBRARY_KEYS = new Set(['kr-history-v2', 'kr-saved-v2']);
const HISTORY_CLEARED = 'kr-history-cleared-at';
let storageQueue = Promise.resolve();
const pendingLookups = new Map();

function enqueueStorage(task) {
  const operation = storageQueue.catch(() => {}).then(task);
  storageQueue = operation;
  return operation;
}

function validRecord(id, record, key) {
  if (!ID_PATTERN.test(id) || !record || typeof record !== 'object' ||
      typeof record.title !== 'string' || record.title.length > 200) return null;
  const clean = {
    id,
    title: record.title,
    type: record.type === 'series' ? 'series' : 'film',
    year: Number.isFinite(record.year) ? record.year : null
  };
  if (key === 'kr-saved-v2') {
    clean.addedAt = Number.isFinite(record.addedAt) ? record.addedAt : Date.now();
  } else {
    clean.seenAt = Number.isFinite(record.seenAt) ? record.seenAt : Date.now();
    clean.duration = Number.isFinite(record.duration) ? Math.min(100000, Math.max(0, record.duration)) : 0;
    clean.position = Number.isFinite(record.position) ? Math.min(clean.duration || 100000, Math.max(0, record.position)) : 0;
    clean.completed = record.completed === true;
    clean.manualCompleted = record.manualCompleted === true;
  }
  return clean;
}

function mutateLibrary(key, mutation) {
  return enqueueStorage(async () => {
    const stored = await chrome.storage.local.get(key);
    const isHistory = key === 'kr-history-v2';
    const clearState = isHistory ? await chrome.storage.local.get(HISTORY_CLEARED) : {};
    const clearedAt = Number(clearState[HISTORY_CLEARED]) || 0;
    const records = mutation.clear === true ? {} : { ...(stored[key] || {}) };
    if (Array.isArray(mutation.remove)) {
      for (const id of mutation.remove) if (ID_PATTERN.test(id)) delete records[id];
    }
    if (mutation.set && typeof mutation.set === 'object' && !Array.isArray(mutation.set)) {
      const timestamp = key === 'kr-saved-v2' ? 'addedAt' : 'seenAt';
      for (const [id, record] of Object.entries(mutation.set)) {
        const valid = validRecord(id, record, key);
        if (!valid || records[id]?.[timestamp] > valid[timestamp]) continue;
        if (isHistory && mutation.playback === true) {
          if (valid.seenAt <= clearedAt) continue;
          if (records[id]?.manualCompleted === true) {
            valid.manualCompleted = true;
            valid.completed = true;
            valid.position = 0;
          } else valid.manualCompleted = false;
        }
        records[id] = valid;
      }
    }
    const changes = { [key]: records };
    if (isHistory && mutation.clear === true) changes[HISTORY_CLEARED] = Date.now();
    await chrome.storage.local.set(changes);
  });
}

function queryForTitle(id) {
  return 'SELECT ?title ?nextId ?nextTitle WHERE { ' +
    '?film wdt:P2603 "' + id + '". ' +
    'OPTIONAL { ?film rdfs:label ?title. FILTER(LANG(?title)="ru") } ' +
    'OPTIONAL { ?film wdt:P156 ?next. ?next wdt:P2603 ?nextId. ' +
    'OPTIONAL { ?next rdfs:label ?nextTitle. FILTER(LANG(?nextTitle)="ru") } } ' +
    '} LIMIT 1';
}

function queryForSeries(id) {
  return 'SELECT ?otherId ?otherLabel (MIN(?release) AS ?released) WHERE { ' +
    '?film wdt:P2603 "' + id + '"; wdt:P179 ?series. ' +
    '?other wdt:P179 ?series; wdt:P2603 ?otherId; rdfs:label ?otherLabel. ' +
    'FILTER(LANG(?otherLabel)="ru") ' +
    'OPTIONAL { ?other wdt:P577 ?release } ' +
    '} GROUP BY ?otherId ?otherLabel ORDER BY ?released LIMIT 30';
}

function queryForRelated(id) {
  return 'SELECT ?otherId ?otherLabel (MIN(?release) AS ?released) (COUNT(DISTINCT ?genre) AS ?score) WHERE { ' +
    '?film wdt:P2603 "' + id + '"; wdt:P57 ?director; wdt:P136 ?genre. ' +
    '?other wdt:P57 ?director; wdt:P136 ?genre; wdt:P2603 ?otherId; rdfs:label ?otherLabel. ' +
    'FILTER(?other != ?film && LANG(?otherLabel)="ru") ' +
    'OPTIONAL { ?other wdt:P577 ?release } ' +
    '} GROUP BY ?otherId ?otherLabel ORDER BY DESC(?score) DESC(?released) LIMIT 16';
}

async function sparql(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);
  try {
    const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query);
    const response = await fetch(url, {
      headers: { Accept: 'application/sparql-results+json' },
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw new Error('Wikidata HTTP ' + response.status);
    const json = await response.json();
    if (!Array.isArray(json?.results?.bindings)) throw new Error('Invalid Wikidata response');
    return json.results.bindings;
  } finally {
    clearTimeout(timeout);
  }
}

function value(binding, name) {
  return typeof binding?.[name]?.value === 'string' ? binding[name].value : '';
}

function lookup(id) {
  id = String(id);
  if (pendingLookups.has(id)) return pendingLookups.get(id);
  const operation = fetchMetadata(id).finally(() => pendingLookups.delete(id));
  pendingLookups.set(id, operation);
  return operation;
}

async function fetchMetadata(id) {
  const stored = await chrome.storage.local.get(CACHE_KEY);
  const cache = stored[CACHE_KEY] || {};
  if (cache[id]?.data && Date.now() - cache[id].timestamp >= 0 &&
      Date.now() - cache[id].timestamp < CACHE_AGE) return cache[id].data;

  const [detailResult, seriesResult, relatedResult] = await Promise.allSettled([
    sparql(queryForTitle(id)),
    sparql(queryForSeries(id)),
    sparql(queryForRelated(id))
  ]);
  if ([detailResult, seriesResult, relatedResult].every(result => result.status === 'rejected')) {
    throw new Error('Каталог Wikidata сейчас недоступен');
  }

  const detail = detailResult.status === 'fulfilled' ? detailResult.value[0] : null;
  function parseFilms(result) {
    const byId = new Map();
    for (const binding of result.status === 'fulfilled' ? result.value : []) {
    const filmId = value(binding, 'otherId');
    const title = value(binding, 'otherLabel');
    if (!ID_PATTERN.test(filmId) || !title || filmId === id) continue;
    byId.set(filmId, {
      id: filmId,
      title: title.slice(0, 180),
      year: Number(value(binding, 'released').slice(0, 4)) || null
    });
    }
    return [...byId.values()];
  }
  const nextId = value(detail, 'nextId');
  const data = {
    title: value(detail, 'title').slice(0, 180),
    next: ID_PATTERN.test(nextId) && nextId !== id
      ? { id: nextId, title: value(detail, 'nextTitle').slice(0, 180) || 'Следующая часть' }
      : null,
    series: parseFilms(seriesResult).slice(0, 28),
    related: parseFilms(relatedResult).slice(0, 16)
  };
  if ([detailResult, seriesResult, relatedResult].every(result => result.status === 'fulfilled')) {
    // Cache failure must not discard successfully retrieved metadata.
    await enqueueStorage(async () => {
      const latest = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] || {};
      latest[id] = { timestamp: Date.now(), data };
      const entries = Object.entries(latest)
        .filter(([, entry]) => Number.isFinite(entry?.timestamp) && entry.data)
        .sort((a, b) => b[1].timestamp - a[1].timestamp).slice(0, 80);
      await chrome.storage.local.set({ [CACHE_KEY]: Object.fromEntries(entries) });
    }).catch(() => {});
  }
  return data;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const origin = (() => {
    try { return new URL(sender.url || '').origin; } catch (_) { return ''; }
  })();
  if (!['https://fixtyflux.cfd', 'https://kinokino.win', 'https://www.kinokino.win'].includes(origin)) return false;
  if (message?.type === 'kr:store' && LIBRARY_KEYS.has(message.key) &&
      message.mutation && typeof message.mutation === 'object') {
    mutateLibrary(message.key, message.mutation)
      .then(() => sendResponse({ ok: true }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message?.type !== 'kr:metadata' || !ID_PATTERN.test(message.id)) return false;

  lookup(message.id)
    .then(data => sendResponse({ ok: true, data }))
    .catch(error => sendResponse({ ok: false, error: error.message }));
  return true;
});
