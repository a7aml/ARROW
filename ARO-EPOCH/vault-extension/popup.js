const body     = document.getElementById('body')
const subtitle = document.getElementById('subtitle')
const logo     = document.getElementById('logo')
const accent   = document.getElementById('accent')

function card(labelText, valueText, valueStyle) {
  const el = document.createElement('div')
  el.className = 'card'
  el.innerHTML =
    '<div class="card-label">' + labelText + '</div>' +
    '<div class="card-value" style="' + (valueStyle || '') + '">' + valueText + '</div>'
  return el
}

function statusRow(dotClass, text, textColor) {
  const el = document.createElement('div')
  el.className = 'card status-row'
  el.innerHTML =
    '<div class="dot ' + dotClass + '"></div>' +
    '<div class="card-value" style="color:' + textColor + '">' + text + '</div>'
  return el
}

// ── YouTube popup ──────────────────────────────────────────────────────────────
async function renderYouTube(ytState, isWatch) {
  // Theme: YouTube red
  accent.style.background = 'linear-gradient(90deg,transparent,rgba(255,0,0,0.7),transparent)'
  logo.style.background   = 'rgba(255,0,0,0.12)'
  logo.style.border       = '1px solid rgba(255,80,80,0.35)'
  logo.style.color        = '#ff4444'
  subtitle.textContent    = 'YouTube'

  const state   = ytState || {}
  const title   = state.title   || 'Unknown video'
  const playing = state.playing || false
  const ended   = state.ended   || false

  // Read current auto-replay setting + download state + quality + extract metadata
  const stored          = await chrome.storage.local.get(['ytAutoReplay', 'ytDownloadState', 'ytQuality', 'aroBrowser', 'ytExtract', 'ytTranscribeState'])
  const dlState         = stored.ytDownloadState || null
  const ytExtract       = (stored.ytExtract?.url === state.url) ? stored.ytExtract : null
  let transcribeState = stored.ytTranscribeState || null
  // Clear stale 'running' state — older than 20 min means something silently failed
  if (transcribeState?.status === 'running') {
    const age = Date.now() - (transcribeState.startedAt || 0)
    if (age > 20 * 60 * 1000) {
      chrome.storage.local.remove('ytTranscribeState')
      transcribeState = null
    }
  }

  // Live download progress card
  if (dlState && dlState.status !== 'idle') {
    const pc   = document.createElement('div')
    pc.className = 'progress-card'
    pc.id = 'yt-progress-card'

    if (dlState.status === 'downloading') {
      const pct = dlState.percent || 0
      pc.innerHTML =
        '<div class="card-label">Downloading</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div class="progress-bar-track"><div class="progress-bar-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="progress-meta">' +
          '<span>' + pct.toFixed(1) + '%</span>' +
          '<span>' + escHtml(dlState.speed || '') + '</span>' +
          '<span>ETA ' + escHtml(dlState.eta || '…') + '</span>' +
        '</div>'
    } else if (dlState.status === 'done') {
      pc.style.borderColor = 'rgba(52,211,153,0.3)'
      pc.innerHTML =
        '<div class="card-label" style="color:rgba(52,211,153,0.7)">Download complete</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div class="progress-bar-track"><div class="progress-bar-fill" style="width:100%;background:#34D399"></div></div>'
    } else if (dlState.status === 'error') {
      pc.style.borderColor = 'rgba(248,113,113,0.3)'
      pc.innerHTML =
        '<div class="card-label" style="color:rgba(248,113,113,0.7)">Download failed</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div style="font-size:10px;font-family:monospace;color:rgba(248,113,113,0.8);margin-top:4px;word-break:break-word">' +
          escHtml(dlState.error || 'Unknown error') + '</div>'
    }

    body.appendChild(pc)
  }

  const autoReplay  = stored.ytAutoReplay !== false  // default ON
  let   quality     = stored.ytQuality  || 'best'
  const browser     = stored.aroBrowser || 'chrome'

  if (isWatch) {
    // Video title
    const titleEl = document.createElement('div')
    titleEl.className = 'card'
    titleEl.id = 'yt-title-card'
    const displayTitle = (ytExtract && ytExtract.title) ? ytExtract.title : title
    const durationSec  = ytExtract?.duration || 0
    const durationStr  = durationSec ? Math.floor(durationSec / 60) + ':' + String(durationSec % 60).padStart(2, '0') : ''
    titleEl.innerHTML =
      '<div class="card-label">Now watching</div>' +
      '<div id="yt-title-text" style="font-size:12px;font-weight:600;line-height:1.4;word-break:break-word">' +
        escHtml(displayTitle) +
      '</div>' +
      (durationStr ? '<div style="font-size:10px;font-family:monospace;color:rgba(255,255,255,0.3);margin-top:3px">' + durationStr + '</div>' : '')
    body.appendChild(titleEl)

    // Playback state badge
    const stateEl = document.createElement('div')
    stateEl.className = 'card'
    let badgeClass, badgeText
    if (ended)        { badgeClass = 'ended';   badgeText = 'Ended'   }
    else if (playing) { badgeClass = 'playing'; badgeText = 'Playing' }
    else              { badgeClass = 'paused';  badgeText = 'Paused'  }
    stateEl.innerHTML =
      '<div class="card-label">Playback</div>' +
      '<span id="yt-badge" class="yt-badge ' + badgeClass + '">' + badgeText + '</span>'
    body.appendChild(stateEl)
  } else {
    const browseEl = document.createElement('div')
    browseEl.className = 'card'
    browseEl.innerHTML =
      '<div class="card-label">Browsing YouTube</div>' +
      '<div style="font-size:11px;color:rgba(255,255,255,0.45);margin-top:2px">Open a video to see playback controls</div>'
    body.appendChild(browseEl)
  }

  // Auto-replay toggle
  const toggleRow = document.createElement('div')
  toggleRow.className = 'toggle-row'
  toggleRow.innerHTML =
    '<div>' +
      '<div class="toggle-label">Auto-replay</div>' +
      '<div class="toggle-sub">Restart video automatically when it ends</div>' +
    '</div>' +
    '<label class="switch">' +
      '<input type="checkbox" id="arToggle"' + (autoReplay ? ' checked' : '') + '>' +
      '<span class="slider"></span>' +
    '</label>'

  toggleRow.addEventListener('click', async function() {
    const cb  = document.getElementById('arToggle')
    const val = !cb.checked   // we read before the DOM updates
    cb.checked = val
    await chrome.storage.local.set({ ytAutoReplay: val })
  })

  body.appendChild(toggleRow)

  // ── Quality selector ──────────────────────────────────────────────────────
  const QUALITIES = [
    { key: 'best',  label: 'Best',  sub: 'auto'  },
    { key: '1080',  label: '1080p', sub: 'FHD'   },
    { key: '720',   label: '720p',  sub: 'HD'    },
    { key: '480',   label: '480p',  sub: 'SD'    },
    { key: '360',   label: '360p',  sub: 'low'   },
    { key: 'audio', label: 'Audio', sub: 'MP3'   },
  ]
  const available = ytExtract?.available || null  // null = not yet fetched, show all

  const qCard = document.createElement('div')
  qCard.className = 'card'
  qCard.innerHTML = '<div class="card-label" style="margin-bottom:7px">Quality / Format</div>'

  const qGrid = document.createElement('div')
  qGrid.className = 'quality-grid'

  const qBtns = {}
  QUALITIES.forEach(function(q) {
    const isAvailable = !available || available.includes(q.key)
    const btn = document.createElement('button')
    btn.className = 'q-btn' + (quality === q.key ? ' active' : '') + (isAvailable ? '' : ' unavailable')
    btn.disabled  = !isAvailable
    btn.title     = isAvailable ? '' : 'Not available for this video'
    btn.innerHTML = q.label + '<div class="q-sub">' + q.sub + '</div>'
    btn.addEventListener('click', function() {
      if (!isAvailable) return
      quality = q.key
      Object.values(qBtns).forEach(function(b) { b.classList.remove('active') })
      btn.classList.add('active')
      chrome.storage.local.set({ ytQuality: q.key })
    })
    qBtns[q.key] = btn
    qGrid.appendChild(btn)
  })

  qCard.appendChild(qGrid)
  body.appendChild(qCard)

  // ── Download button ───────────────────────────────────────────────────────
  const dlStatus = document.createElement('div')
  dlStatus.className = 'dl-status'

  const dlBtn = document.createElement('button')
  dlBtn.className   = 'dl-btn'
  dlBtn.textContent = '\u2B07 Download'
  dlBtn.addEventListener('click', async function() {
    dlBtn.disabled    = true
    dlBtn.textContent = 'Sending to Aro\u2026'
    dlStatus.textContent = ''
    try {
      const [ytCookies, gCookies] = await Promise.all([
        chrome.cookies.getAll({ domain: '.youtube.com' }),
        chrome.cookies.getAll({ domain: '.google.com'  }),
      ])
      const res = await fetch('http://127.0.0.1:8000/api/youtube/download', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          url:     state.url || '',
          quality: quality,
          browser: browser,
          cookies: [...ytCookies, ...gCookies],
        }),
      })
      if (res.ok) {
        const data = await res.json()
        // Store download_id so the cancel button can use it
        chrome.storage.local.get('ytDownloadState', function(s) {
          chrome.storage.local.set({ ytDownloadState: { ...(s.ytDownloadState || {}), download_id: data.download_id } })
        })
        dlBtn.textContent    = '\u2713 Download started'
        dlStatus.textContent = 'Will be moved to active course when done'
      } else {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.detail || 'Server error')
      }
    } catch (err) {
      dlBtn.disabled    = false
      dlBtn.textContent = '\u2B07 Download'
      dlStatus.textContent = err.message || 'Could not reach Aro'
    }
  })

  if (isWatch) {
    body.appendChild(dlBtn)
    body.appendChild(dlStatus)

    // ── Transcribe button ────────────────────────────────────────────────
    const txBtn = document.createElement('button')
    txBtn.className   = 'tx-btn'
    txBtn.id          = 'yt-tx-btn'
    txBtn.textContent = '🎙 Transcribe to Text'

    txBtn.addEventListener('click', async function() {
      txBtn.disabled    = true
      txBtn.textContent = 'Starting…'
      try {
        const [ytCookies, gCookies] = await Promise.all([
          chrome.cookies.getAll({ domain: '.youtube.com' }),
          chrome.cookies.getAll({ domain: '.google.com'  }),
        ])
        const res = await fetch('http://127.0.0.1:8000/api/youtube/transcribe', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({
            url:     state.url || '',
            browser: browser,
            cookies: [...ytCookies, ...gCookies],
          }),
        })
        if (!res.ok) {
          const j = await res.json().catch(() => ({}))
          throw new Error(j.detail || 'Server error')
        }
      } catch (err) {
        txBtn.disabled    = false
        txBtn.textContent = '🎙 Transcribe to Text'
        const txStatus = document.getElementById('yt-tx-status')
        if (txStatus) txStatus.textContent = err.message || 'Could not reach Aro'
      }
    })

    const txStatus = document.createElement('div')
    txStatus.className = 'dl-status'
    txStatus.id        = 'yt-tx-status'

    body.appendChild(txBtn)
    body.appendChild(txStatus)

    // ── Transcript result card ───────────────────────────────────────────
    if (transcribeState) {
      body.appendChild(buildTranscriptCard(transcribeState))
    }
  }
}

function buildTranscriptCard(ts) {
  const card = document.createElement('div')
  card.className = 'card'
  card.id        = 'yt-transcript-card'

  if (ts.status === 'running') {
    const pct        = ts.stage === 'transcribing' ? (ts.percent || 0) : 0
    const stageLabel = ts.stage === 'loading_model' ? 'Loading model…'
                     : ts.stage === 'downloading'   ? 'Downloading audio…'
                     : `Transcribing… ${pct}%`
    const partialHtml = (ts.partial_text)
      ? '<div class="transcript-box" id="yt-transcript-partial">' + escHtml(ts.partial_text) + '</div>'
      : ''
    card.innerHTML =
      '<div class="card-label">Transcribing</div>' +
      '<div style="font-size:11px;color:rgba(255,255,255,0.5);margin-bottom:6px">' + escHtml(stageLabel) + '</div>' +
      '<div class="progress-bar-track" style="margin-bottom:' + (partialHtml ? '8px' : '0') + '"><div class="progress-bar-fill" style="width:' + pct + '%"></div></div>' +
      partialHtml
  } else if (ts.status === 'done') {
    card.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
        '<div class="card-label" style="color:rgba(52,211,153,0.7)">Transcript</div>' +
        '<button class="cancel-btn" id="yt-copy-btn">Copy</button>' +
      '</div>' +
      '<div class="transcript-box" id="yt-transcript-text">' + escHtml(ts.text || '') + '</div>'
    // Copy handler added after insert via delegation in startLiveUpdates
  } else if (ts.status === 'error') {
    card.innerHTML =
      '<div class="card-label" style="color:rgba(248,113,113,0.7)">Transcription failed</div>' +
      '<div style="font-size:10px;font-family:monospace;color:rgba(248,113,113,0.8);margin-top:4px;word-break:break-word">' +
        escHtml(ts.error || 'Unknown error') + '</div>'
  }
  return card
}

// ── Aro popup ─────────────────────────────────────────────────────────────────
async function renderULearn() {
  accent.style.background = 'linear-gradient(90deg,transparent,rgba(34,197,94,0.7),transparent)'
  logo.style.background   = 'rgba(34,197,94,0.12)'
  logo.style.border       = '1px solid rgba(34,197,94,0.3)'
  logo.style.color        = '#22c55e'
  subtitle.textContent    = 'uLearn'

  const stored    = await chrome.storage.local.get(['uLearnEventCount', 'uLearnSyncedAt'])
  const count     = stored.uLearnEventCount ?? null
  const syncedAt  = stored.uLearnSyncedAt  || 0
  const syncedAgo = syncedAt
    ? (Date.now() - syncedAt < 60000
        ? 'just now'
        : Math.round((Date.now() - syncedAt) / 60000) + ' min ago')
    : 'never'

  if (count !== null) {
    body.appendChild(card('Upcoming Events', count + ' event' + (count !== 1 ? 's' : '') + ' synced'))
  } else {
    body.appendChild(card('Upcoming Events',
      'Not synced yet', 'color:rgba(255,255,255,0.4)'))
  }
  body.appendChild(card('Last Sync', syncedAgo,
    'font-family:monospace;font-size:10px;color:rgba(255,255,255,0.4)'))

  const syncBtn = document.createElement('button')
  syncBtn.className   = 'tx-btn'
  syncBtn.textContent = 'Sync Events from uLearn'
  syncBtn.onclick = async () => {
    syncBtn.disabled    = true
    syncBtn.textContent = 'Syncing…'
    const result = await chrome.runtime.sendMessage({ type: 'syncULearnEvents' })
    const n = result?.uLearnEventCount
    syncBtn.textContent = n != null ? n + ' events synced!' : 'Sync failed — check login'
    setTimeout(() => {
      syncBtn.disabled    = false
      syncBtn.textContent = 'Sync Events from uLearn'
    }, 3000)
  }
  body.appendChild(syncBtn)
}

async function renderAro() {
  subtitle.textContent = 'Course Auto-Switch'

  let live = false, liveCourse = null
  try {
    const r = await fetchWithTimeout('http://127.0.0.1:8000/api/focus', 1500)
    if (r.ok) { live = true; const f = await r.json(); liveCourse = f?.name || null }
  } catch {}

  if (live) {
    body.appendChild(statusRow('on', 'Aro is running', '#34D399'))
  } else {
    body.appendChild(statusRow('off', 'Aro is not running', '#f87171'))
  }

  if (live && liveCourse) {
    body.appendChild(card('Active Course', escHtml(liveCourse)))
  }

  const data = await chrome.storage.local.get(['lastSentUrl', 'lastSwitched', 'uLearnEventCount', 'uLearnSyncedAt'])
  if (data.lastSentUrl) {
    const u = data.lastSentUrl
    body.appendChild(card('Last URL', escHtml(u.length > 60 ? u.slice(0, 60) + '…' : u),
      'font-family:monospace;font-size:10px;font-weight:400;color:rgba(255,255,255,0.4)'))
  }
  if (data.lastSwitched) {
    const sw = document.createElement('div')
    sw.style.cssText = 'font-family:monospace;font-size:9px;color:rgba(52,211,153,0.65);padding:2px 4px'
    sw.textContent = '\u21b3 Last switched to: ' + data.lastSwitched
    body.appendChild(sw)
  }

  // uLearn events sync button — works from any page
  const divider = document.createElement('div')
  divider.style.cssText = 'border-top:1px solid rgba(255,255,255,0.06);margin:4px 0'
  body.appendChild(divider)

  const evCount   = data.uLearnEventCount ?? null
  const syncedAt  = data.uLearnSyncedAt || 0
  const syncedAgo = syncedAt
    ? (Date.now() - syncedAt < 60000 ? 'just now' : Math.round((Date.now() - syncedAt) / 60000) + 'm ago')
    : 'never'
  body.appendChild(card(
    'uLearn Events',
    evCount !== null ? evCount + ' upcoming · synced ' + syncedAgo : 'Not synced yet — click below',
    'font-size:11px;color:rgba(255,255,255,0.45)'
  ))

  const syncBtn = document.createElement('button')
  syncBtn.className   = 'tx-btn'
  syncBtn.textContent = 'Sync uLearn Events'
  syncBtn.onclick = async () => {
    syncBtn.disabled = true; syncBtn.textContent = 'Syncing…'
    const result = await chrome.runtime.sendMessage({ type: 'syncULearnEvents' })
    const n = result?.uLearnEventCount
    syncBtn.textContent = n != null ? n + ' events synced!' : 'Open uLearn first'
    setTimeout(() => { syncBtn.disabled = false; syncBtn.textContent = 'Sync uLearn Events' }, 3000)
  }
  body.appendChild(syncBtn)
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function fetchWithTimeout(url, ms) {
  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  return fetch(url, { signal: ctrl.signal }).finally(() => clearTimeout(timer))
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ── Live update polling (runs after initial render) ────────────────────────────
function buildProgressHtml(dlState) {
  if (!dlState || dlState.status === 'idle') return null
  if (dlState.status === 'downloading') {
    const pct  = dlState.percent || 0
    const dlId = dlState.download_id ? ' data-dlid="' + escHtml(dlState.download_id) + '"' : ''
    return {
      border: '',
      inner:
        '<div style="display:flex;justify-content:space-between;align-items:center">' +
          '<div class="card-label">Downloading</div>' +
          (dlState.download_id ? '<button class="cancel-btn"' + dlId + '>✕ Cancel</button>' : '') +
        '</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div class="progress-bar-track"><div class="progress-bar-fill" style="width:' + pct + '%"></div></div>' +
        '<div class="progress-meta">' +
          '<span>' + pct.toFixed(1) + '%</span>' +
          '<span>' + escHtml(dlState.speed || '') + '</span>' +
          '<span>ETA ' + escHtml(dlState.eta || '…') + '</span>' +
        '</div>',
    }
  }
  if (dlState.status === 'done') {
    return {
      border: 'rgba(52,211,153,0.3)',
      inner:
        '<div class="card-label" style="color:rgba(52,211,153,0.7)">Download complete — moving to course…</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div class="progress-bar-track"><div class="progress-bar-fill" style="width:100%;background:#34D399"></div></div>',
    }
  }
  if (dlState.status === 'cancelled') {
    return {
      border: 'rgba(251,191,36,0.3)',
      inner:
        '<div class="card-label" style="color:rgba(251,191,36,0.7)">Download cancelled</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>',
    }
  }
  if (dlState.status === 'error') {
    return {
      border: 'rgba(248,113,113,0.3)',
      inner:
        '<div class="card-label" style="color:rgba(248,113,113,0.7)">Download failed</div>' +
        '<div class="progress-title">' + escHtml(dlState.title || '') + '</div>' +
        '<div style="font-size:10px;font-family:monospace;color:rgba(248,113,113,0.8);margin-top:4px;word-break:break-word">' +
          escHtml(dlState.error || 'Unknown error') + '</div>',
    }
  }
  return null
}

function startLiveUpdates() {
  setInterval(async function() {
    const data = await chrome.storage.local.get(['ytState', 'ytDownloadState', 'ytTranscribeState'])
    const st   = data.ytState || {}

    // Update title
    const titleEl = document.getElementById('yt-title-text')
    if (titleEl && st.title) titleEl.textContent = st.title

    // Update playback badge
    const badge = document.getElementById('yt-badge')
    if (badge) {
      const ended   = st.ended   || false
      const playing = st.playing || false
      let cls, txt
      if (ended)        { cls = 'ended';   txt = 'Ended'   }
      else if (playing) { cls = 'playing'; txt = 'Playing' }
      else              { cls = 'paused';  txt = 'Paused'  }
      badge.className   = 'yt-badge ' + cls
      badge.textContent = txt
    }

    // Update download progress
    const dlState = data.ytDownloadState || null
    let pc = document.getElementById('yt-progress-card')
    const html = buildProgressHtml(dlState)

    if (html && !pc) {
      // Insert a new progress card before the title card
      pc = document.createElement('div')
      pc.className = 'progress-card'
      pc.id = 'yt-progress-card'
      const titleCard = document.getElementById('yt-title-card')
      body.insertBefore(pc, titleCard || body.firstChild)
    }
    if (html && pc) {
      pc.style.borderColor = html.border || ''
      pc.innerHTML = html.inner
      // Wire cancel button
      const cancelBtn = pc.querySelector('.cancel-btn')
      if (cancelBtn) {
        cancelBtn.addEventListener('click', async function() {
          const dlId = this.dataset.dlid
          if (!dlId) return
          this.disabled = true
          this.textContent = 'Cancelling…'
          try {
            await fetch('http://127.0.0.1:8000/api/youtube/download/' + dlId, { method: 'DELETE' })
          } catch {}
        })
      }
    } else if (!html && pc) {
      pc.remove()
    }

    // Update transcript card — auto-clear stale running state
    let ts = data.ytTranscribeState || null
    if (ts?.status === 'running' && Date.now() - (ts.startedAt || 0) > 20 * 60 * 1000) {
      chrome.storage.local.remove('ytTranscribeState')
      ts = null
    }
    const txCard  = document.getElementById('yt-transcript-card')
    const txBtn   = document.getElementById('yt-tx-btn')

    if (ts && ts.status !== 'idle') {
      if (!txCard) {
        const newCard = buildTranscriptCard(ts)
        body.appendChild(newCard)
      } else {
        const updated = buildTranscriptCard(ts)
        txCard.innerHTML = updated.innerHTML
      }

      // Wire copy button
      const copyBtn = document.getElementById('yt-copy-btn')
      if (copyBtn && !copyBtn._wired) {
        copyBtn._wired = true
        copyBtn.addEventListener('click', function() {
          const txt = document.getElementById('yt-transcript-text')
          if (txt) navigator.clipboard.writeText(txt.textContent).then(() => {
            copyBtn.textContent = 'Copied!'
            setTimeout(() => { copyBtn.textContent = 'Copy' }, 2000)
          })
        })
      }

      // Re-enable transcribe button when done or error
      if (txBtn && (ts.status === 'done' || ts.status === 'error')) {
        txBtn.disabled    = false
        txBtn.textContent = '🎙 Transcribe again'
      } else if (txBtn && ts.status === 'running') {
        txBtn.disabled    = true
        txBtn.textContent = 'Transcribing…'
      }
    } else if (!ts && txCard) {
      txCard.remove()
      if (txBtn) {
        txBtn.disabled    = false
        txBtn.textContent = '🎙 Transcribe to Text'
      }
    }
  }, 1000)
}

// ── Entry point ────────────────────────────────────────────────────────────────
async function render() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    const url   = tab?.url || ''

    if (url.includes('youtube.com')) {
      const data = await chrome.storage.local.get('ytState')
      const isWatch = url.includes('youtube.com/watch') || url.includes('youtube.com/shorts/')
      await renderYouTube(data.ytState || null, isWatch)
      if (isWatch) startLiveUpdates()
    } else if (url.includes('utem.edu.my') || url.includes('ulearn')) {
      await renderULearn()
    } else {
      await renderAro()
    }
  } catch (e) {
    subtitle.textContent = 'error'
    body.textContent = e.message
  }
}

render()
