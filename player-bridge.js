(() => {
  'use strict';
  if (window === window.top || document.documentElement.dataset.krBridge) return;
  document.documentElement.dataset.krBridge = '1';

  const CHANNEL = 'kino-room-player-v1';
  const PARENTS = new Set([
    'https://fixtyflux.cfd',
    'https://kinokino.win',
    'https://www.kinokino.win'
  ]);
  let parentOrigin = '';
  try {
    const referrerOrigin = new URL(document.referrer).origin;
    if (PARENTS.has(referrerOrigin)) parentOrigin = referrerOrigin;
  } catch (_) { /* A missing referrer is handled by the trusted parent handshake. */ }
  let attachedVideo;
  let attachedListeners;
  let lastSent = 0;
  let connection = '';
  let mediaGeneration = 0;
  let lastOtherActive = false;

  function getVideo() {
    const main = document.querySelector('video#player.allplay__video, video.allplay__video');
    if (main) return main;
    if (document.querySelector('#allplay')) return null;
    return [...document.querySelectorAll('video')].filter(video =>
      !video.closest('[class*="ad-vast"], [class*="advertisement"], [class*="ad-container"]') &&
      video.getBoundingClientRect().width > 0 && video.getBoundingClientRect().height > 0
    ).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  }

  function send(type, data = {}) {
    if (parentOrigin && connection) window.parent.postMessage({
      channel: CHANNEL, connection, type, ...data
    }, parentOrigin);
  }

  function otherMediaActive(video) {
    return [...document.querySelectorAll('video')].some(other => other !== video &&
      other.getBoundingClientRect().width > 0 && other.getBoundingClientRect().height > 0 && !other.paused && !other.ended);
  }

  function report(force = false, reason = '') {
    const video = getVideo();
    if (!parentOrigin || !connection) return;
    if (!video) { send('unavailable'); return; }
    const now = Date.now();
    if (!force && now - lastSent < 950) return;
    lastSent = now;
    lastOtherActive = otherMediaActive(video);
    send('state', {
      data: {
        time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        paused: video.paused,
        ended: video.ended,
        muted: video.muted,
        volume: video.volume,
        speed: video.playbackRate,
        nativeControls: video.controls || !!document.querySelector('.allplay__controls'),
        mediaGeneration,
        readyState: video.readyState,
        networkState: video.networkState,
        advertisementActive: lastOtherActive,
        seeking: video.seeking,
        failed: !!video.error,
        seekable: video.seekable.length > 0,
        reason
      }
    });
  }

  function attachVideo() {
    const video = getVideo();
    if (video === attachedVideo) return;
    attachedListeners?.abort();
    attachedVideo = video;
    mediaGeneration++;
    if (!video) { send('unavailable'); return; }
    attachedListeners = new AbortController();
    for (const event of ['timeupdate', 'durationchange', 'loadedmetadata', 'play', 'pause', 'ended', 'volumechange', 'ratechange', 'seeking', 'seeked', 'error', 'emptied', 'waiting', 'playing']) {
      video.addEventListener(event, () => report(event !== 'timeupdate', event), { signal: attachedListeners.signal });
    }
    report(true);
  }

  window.addEventListener('message', async event => {
    const msg = event.data;
    if (event.source !== window.parent || !PARENTS.has(event.origin) ||
        !msg || msg.channel !== CHANNEL || msg.type !== 'command') return;
    if (typeof msg.connection !== 'string' || !/^[a-f0-9-]{36}$/.test(msg.connection)) return;
    if (msg.action === 'state') connection = msg.connection;
    else if (msg.connection !== connection) return;
    parentOrigin = event.origin;

    attachVideo();
    const video = getVideo();
    if (!video) { send('unavailable'); return; }
    const requestConnection = connection;
    function fail() {
      if (requestConnection === connection) send('error', { action: msg.action });
    }
    switch (msg.action) {
      case 'state':
        break;
      case 'toggle':
        if (video.paused) {
          try { await video.play(); } catch (_) { fail(); }
        } else video.pause();
        break;
      case 'seek':
        if (Number.isFinite(msg.value) && Number.isFinite(video.duration) && video.duration > 0 && video.seekable.length > 0) {
          try { video.currentTime = Math.max(0, Math.min(msg.value, video.duration - 0.1)); }
          catch (_) { fail(); }
        } else fail();
        break;
      case 'skip':
        if (Number.isFinite(msg.value) && Math.abs(msg.value) <= 60 &&
            Number.isFinite(video.duration) && video.duration > 0 && video.seekable.length > 0) {
          try { video.currentTime = Math.max(0, Math.min(video.currentTime + msg.value, video.duration - 0.1)); }
          catch (_) { fail(); }
        } else fail();
        break;
      case 'mute':
        video.muted = !video.muted;
        break;
      case 'speed':
        if ([0.75, 1, 1.25, 1.5, 2].includes(msg.value)) video.playbackRate = msg.value;
        break;
      default:
        return;
    }
    if (requestConnection === connection) report(true);
  });

  new MutationObserver(() => {
    attachVideo();
    if (attachedVideo && otherMediaActive(attachedVideo) !== lastOtherActive) report(true, 'media-activity');
  }).observe(document.documentElement, { childList: true, subtree: true });
  for (const event of ['play', 'pause', 'ended', 'emptied']) {
    document.addEventListener(event, e => {
      if (e.target instanceof HTMLVideoElement && e.target !== attachedVideo) report(true, event);
    }, true);
  }
  attachVideo();
})();
