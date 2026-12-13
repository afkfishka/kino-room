'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function main() {
  const file = fs.readFileSync(path.resolve(__dirname, '../background.js'), 'utf8');
  const storage = {};
  const queries = [];
  let failRelated = false;
  let failWrite = false;
  let handler;
  const context = {
    chrome: {
      runtime: { onMessage: { addListener: fn => { handler = fn; } } },
      storage: {
        local: {
          get: async key => ({ [key]: structuredClone(storage[key]) }),
          set: async values => {
            if (failWrite) { failWrite = false; throw new Error('quota'); }
            Object.assign(storage, structuredClone(values));
          }
        }
      }
    },
    fetch: async url => {
      const query = new URL(url).searchParams.get('query');
      queries.push(query);
      assert.match(query, /wdt:P2603 "\d{1,9}"/);
      if (failRelated && query.includes('COUNT(DISTINCT')) throw new Error('offline');
      const isSeries = query.includes('SELECT ?otherId');
      const bindings = isSeries
        ? [
            { otherId: { value: '4374' }, otherLabel: { value: 'Начало истории' }, released: { value: '2003-01-01T00:00:00Z' } },
            { otherId: { value: '63991' }, otherLabel: { value: 'Продолжение истории' }, released: { value: '2006-01-01T00:00:00Z' } },
            { otherId: { value: 'not-an-id' }, otherLabel: { value: 'Некорректная запись' } }
          ]
        : [{
            title: { value: 'Начало истории' },
            nextId: { value: '63991' },
            nextTitle: { value: 'Продолжение истории' }
          }];
      return { ok: true, json: async () => ({ results: { bindings } }) };
    },
    setTimeout,
    clearTimeout,
    URL,
    AbortController
  };
  vm.runInNewContext(file, context, { filename: 'background.js' });
  assert.equal(typeof handler, 'function');

  const request = (id, url) => new Promise(resolve => {
    const active = handler(
      { type: 'kr:metadata', id },
      { url },
      resolve
    );
    if (!active) resolve({ rejected: true });
  });

  const url = 'https://fixtyflux.cfd/film/4374/';
  const initial = await request('4374', url);
  assert.equal(initial.ok, true);
  assert.equal(initial.data.title, 'Начало истории');
  assert.equal(initial.data.next.id, '63991');
  assert.equal(initial.data.series.length, 1, 'exclude current and invalid IDs');
  assert.equal(initial.data.related.length, 1, 'similar films parsed');
  assert.equal(queries.length, 3, 'three Wikidata requests for a cold cache');

  const cached = await request('4374', url);
  assert.equal(cached.data.next.id, '63991');
  assert.equal(queries.length, 3, 'reuse the seven-day metadata cache');

  assert.equal((await request('4374', 'https://untrusted.example/')).rejected, true);
  assert.equal((await request('4374 OR something', url)).rejected, true);
  assert.equal(queries.length, 3, 'reject untrusted origins and unsafe IDs');
  await Promise.all([request('123', url), request('456', url), request('123', url)]);
  assert.equal(queries.length, 9, 'same-ID concurrent requests deduplicated');
  assert.ok(storage['kr-wikidata-cache-v3']['123']);
  assert.ok(storage['kr-wikidata-cache-v3']['456'], 'parallel cache writes retained');
  failRelated = true;
  assert.equal((await request('789', url)).ok, true);
  assert.equal(storage['kr-wikidata-cache-v3']['789'], undefined);
  failRelated = false;
  assert.equal((await request('789', url)).data.related.length, 2);
  assert.ok(storage['kr-wikidata-cache-v3']['789']);
  failWrite = true;
  assert.equal((await request('999', url)).ok, true, 'cache write failure does not hide metadata');

  const store = (mutation, key = 'kr-history-v2') => new Promise(resolve => {
    if (!handler({ type: 'kr:store', key, mutation }, { url }, resolve)) resolve({ rejected: true });
  });
  const large = Object.fromEntries(Array.from({ length: 1500 }, (_, i) =>
    [String(i + 10000), { title: 'Film ' + i, seenAt: 100 }]));
  assert.equal((await store({ set: large })).ok, true);
  assert.equal(Object.keys(storage['kr-history-v2']).length, 1500);
  await Promise.all([
    store({ set: { '1': { title: 'New', seenAt: 200 }, '2': { title: 'Other', seenAt: 100 } } }),
    store({ set: { '1': { title: 'Old', seenAt: 100 }, '3': { title: 'Third', seenAt: 100 } } })
  ]);
  assert.equal(storage['kr-history-v2']['1'].title, 'New');
  assert.equal(Object.keys(storage['kr-history-v2']).length, 1503);
  await store({ set: { '1': { title: 'Newer', seenAt: 300 } } });
  assert.equal(storage['kr-history-v2']['1'].title, 'Newer');
  await store({ set: { '1': { title: 'Saved', addedAt: 200 } } }, 'kr-saved-v2');
  await store({ set: { '1': { title: 'Old saved', addedAt: 100 } } }, 'kr-saved-v2');
  assert.equal(storage['kr-saved-v2']['1'].title, 'Saved');
  failWrite = true;
  assert.equal((await store({ clear: true })).ok, false);
  assert.equal(Object.keys(storage['kr-history-v2']).length, 1503);
  assert.equal((await store({ remove: ['2'] })).ok, true, 'queue recovers after failure');
  assert.equal(storage['kr-history-v2']['2'], undefined);
  await store({ set: { '1': { title: 'Manual', seenAt: 400, completed: true, manualCompleted: true } } });
  await store({ playback: true, set: { '1': { title: 'Playing', seenAt: 500, position: 30, duration: 100 } } });
  assert.equal(storage['kr-history-v2']['1'].completed, true, 'automatic progress preserves manual completion');
  await store({ clear: true });
  await store({ playback: true, set: { '1': { title: 'Stale', seenAt: 600, position: 30, duration: 100 } } });
  assert.equal(Object.keys(storage['kr-history-v2']).length, 0, 'old progress cannot recreate cleared history');
  await store({ set: { '1': { title: 'Imported', seenAt: 600 } } });
  assert.equal(storage['kr-history-v2']['1'].title, 'Imported', 'explicit import can restore cleared history');
  console.log('PASS: concurrent cache/library writes, retry, quota failure, large import and timestamp conflict');
  console.log('PASS: generic Wikidata metadata, sequel, series, cache and origin/ID validation');
}

main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
