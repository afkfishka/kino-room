'use strict';
const KEY = 'kr-view-settings-v1';
const form = document.querySelector('form');
const theater = document.getElementById('theater');
const advanced = document.getElementById('advanced');
const save = form.querySelector('button');
const status = document.getElementById('status');
function disabled(value) {
  for (const control of [theater, advanced, save]) control.disabled = value;
}
chrome.storage.local.get(KEY).then(data => {
  theater.checked = data[KEY]?.theater === true;
  advanced.checked = data[KEY]?.advanced === true;
  status.textContent = '';
  disabled(false);
}).catch(() => { status.textContent = 'Не удалось прочитать настройки. Обновите страницу.'; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  disabled(true);
  try {
    await chrome.storage.local.set({ [KEY]: { theater: theater.checked, advanced: advanced.checked } });
    status.textContent = 'Настройки сохранены';
  } catch (_) {
    status.textContent = 'Не удалось сохранить настройки. Попробуйте ещё раз.';
  } finally { disabled(false); }
});
