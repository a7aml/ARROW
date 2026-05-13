/**
 * youtube.js — injected on youtube.com/watch and /shorts by background.js.
 * Auto-replays the video when it ends (if enabled via the popup toggle).
 * Writes playback state to chrome.storage.local for the popup.
 */

;(function() {
  'use strict'

  var _api = (typeof browser !== 'undefined') ? browser
           : (typeof chrome  !== 'undefined') ? chrome
           : null

  var video = null

  // ── Context guard — stops all activity if extension is reloaded ────────────
  function ctxOk() {
    try { return !!_api && !!_api.runtime.id } catch(e) { return false }
  }

  // Stop all observers/listeners the moment context dies
  var _dead = false
  function alive() {
    if (_dead) return false
    if (!ctxOk()) { _dead = true; titleObs && titleObs.disconnect(); return false }
    return true
  }

  // ── Storage helpers ────────────────────────────────────────────────────────
  function saveState(patch) {
    if (!alive()) return
    try {
      _api.storage.local.get('ytState', function(data) {
        if (!alive()) return
        var prev = data.ytState || {}
        var next = {}
        for (var k in prev) next[k] = prev[k]
        for (var k in patch) next[k] = patch[k]
        try { _api.storage.local.set({ ytState: next }) } catch(e) {}
      })
    } catch(e) {}
  }

  function readTitle() {
    return document.title.replace(/\s*[-–]\s*YouTube\s*$/, '').trim() || 'YouTube'
  }

  // ── Video event handlers ───────────────────────────────────────────────────
  function onEnded() {
    if (!alive()) return
    saveState({ ended: true, playing: false })
    try {
      _api.storage.local.get('ytAutoReplay', function(data) {
        if (!alive()) return
        if (data.ytAutoReplay && video) {
          video.currentTime = 0
          video.play()
          saveState({ ended: false, playing: true })
        }
      })
    } catch(e) {}
  }

  function onPlay()  { saveState({ ended: false, playing: true, title: readTitle(), url: location.href }) }
  function onPause() { saveState({ playing: false }) }

  // ── Attach to <video> ──────────────────────────────────────────────────────
  function attachToVideo(v) {
    if (video === v) return
    if (video) {
      video.removeEventListener('ended',  onEnded)
      video.removeEventListener('play',   onPlay)
      video.removeEventListener('pause',  onPause)
    }
    video = v
    video.addEventListener('ended',  onEnded)
    video.addEventListener('play',   onPlay)
    video.addEventListener('pause',  onPause)
    saveState({ title: readTitle(), ended: false, playing: !video.paused, url: location.href })
  }

  function findAndAttach() {
    var v = document.querySelector('video')
    if (v) {
      attachToVideo(v)
    } else {
      var obs = new MutationObserver(function() {
        var v2 = document.querySelector('video')
        if (v2) { obs.disconnect(); attachToVideo(v2) }
      })
      obs.observe(document.body, { childList: true, subtree: true })
    }
  }

  // ── Title observer ─────────────────────────────────────────────────────────
  var titleObs = new MutationObserver(function() {
    if (!alive()) return
    var t = readTitle()
    if (t && t !== 'YouTube') saveState({ title: t })
  })
  var titleTag = document.querySelector('title')
  if (titleTag) titleObs.observe(titleTag, { childList: true, characterData: true, subtree: true })

  // ── SPA navigation ─────────────────────────────────────────────────────────
  document.addEventListener('yt-navigate-finish', function() {
    if (!alive()) return
    var isVideo = location.pathname.startsWith('/watch') || location.pathname.startsWith('/shorts/')
    saveState({ title: readTitle(), ended: false, playing: false, url: location.href })
    try { if (!isVideo) _api.storage.local.remove('ytDownloadState') } catch(e) {}
    findAndAttach()
  })

  // ── Keyboard shortcut: D = download current video ─────────────────────────
  document.addEventListener('keydown', function(e) {
    if (!alive()) return
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
    if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!location.pathname.startsWith('/watch') && !location.pathname.startsWith('/shorts/')) return
      if (!_api.cookies) return
      try {
        _api.storage.local.get(['ytQuality', 'aroBrowser'], function(stored) {
          if (!alive()) return
          var quality = stored.ytQuality  || 'best'
          var browser = stored.aroBrowser || 'chrome'
          Promise.all([
            new Promise(function(r) { _api.cookies.getAll({ domain: '.youtube.com' }, r) }),
            new Promise(function(r) { _api.cookies.getAll({ domain: '.google.com'  }, r) }),
          ]).then(function(results) {
            fetch('http://127.0.0.1:8000/api/youtube/download', {
              method:  'POST',
              headers: { 'Content-Type': 'application/json' },
              body:    JSON.stringify({
                url:     location.href,
                quality: quality,
                browser: browser,
                cookies: [].concat(results[0] || [], results[1] || []),
              }),
            }).catch(function() {})
          })
        })
      } catch(e) {}
    }
  })

  // ── Init ───────────────────────────────────────────────────────────────────
  findAndAttach()
})()
