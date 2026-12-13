(() => {
  'use strict';

  const HOST_ID = 'kinokino-link-extension';
  const FILM_PATH = /^\/(film|series)\/(\d{1,9})(?:\/|$)/;
  if (globalThis.__kinoRoomKinopoiskButton) return;
  globalThis.__kinoRoomKinopoiskButton = true;
  let host;
  let link;

  function destination() {
    const match = window.location.pathname.match(FILM_PATH);
    return match ? `https://www.kinokino.win/${match[1]}/${match[2]}/` : null;
  }

  function createButton() {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;right:24px;bottom:24px;z-index:2147483647;pointer-events:auto;';

    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        a {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          min-height: 52px;
          padding: 12px 19px;
          border: 1px solid rgba(255,255,255,.16);
          border-radius: 999px;
          background: linear-gradient(135deg,#24232b 0%,#111116 100%);
          box-shadow: 0 7px 28px rgba(0,0,0,.32),0 0 0 1px rgba(0,0,0,.06);
          color: #fff;
          font: 700 14px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;
          letter-spacing: .01em;
          text-decoration: none;
          cursor: pointer;
          transition: transform .15s ease, box-shadow .15s ease;
          white-space: nowrap;
        }
        a:hover { transform: translateY(-2px); box-shadow: 0 10px 32px rgba(0,0,0,.4); }
        a:active { transform: translateY(0); }
        a:focus-visible { outline: 3px solid #ff8b38; outline-offset: 3px; }
        @media (prefers-reduced-motion: reduce) { a { transition: none; } }
        svg { flex: 0 0 auto; }
        .play { color: #ff8336; }
        .external { opacity: .7; }
        @media (max-width: 650px) {
          a { padding: 12px 14px; min-height: 48px; font-size: 13px; }
        }
      </style>
      <a id="open-kinokino" target="_blank" rel="noopener noreferrer" aria-label="Смотреть на KinoKino (откроется новая вкладка)" title="Открыть эту карточку на KinoKino в новой вкладке">
        <svg class="play" width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 5.5V18.5L19 12L8 5.5Z" fill="currentColor"/></svg>
        Смотреть на KinoKino
        <svg class="external" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9"/><path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/></svg>
      </a>
    `;

    link = shadow.getElementById('open-kinokino');
    link.addEventListener('click', event => {
      const url = destination();
      if (!url) event.preventDefault();
      else link.href = url;
    });
    document.body.appendChild(host);
  }

  function refresh() {
    if (!document.body) return;
    const url = destination();
    if (!host && !url) return;
    if (!host) createButton();
    if (!document.body.contains(host)) document.body.appendChild(host);
    host.hidden = !url;
    if (url && link.getAttribute('href') !== url) link.href = url;
  }

  refresh();
  window.addEventListener('popstate', refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('visibilitychange', refresh);
  // The navigation API is not universal; polling also detects Kinopoisk's SPA route changes.
  window.navigation?.addEventListener('currententrychange', refresh);
  window.setInterval(refresh, 500);
})();
