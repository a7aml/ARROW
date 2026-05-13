const ARO_URL_ENDPOINT     = 'http://127.0.0.1:8000/api/browser-url'
const ARO_CONTEXT_ENDPOINT = 'http://127.0.0.1:8000/api/browser-context'

// ── Detect which browser is running the extension ─────────────────────────────
async function detectBrowser() {
  // Check Brave first — its UA is identical to Chrome so must use the API
  try {
    if (typeof navigator !== 'undefined' && navigator.brave && await navigator.brave.isBrave())
      return 'brave'
  } catch {}
  const ua = (typeof navigator !== 'undefined') ? navigator.userAgent : ''
  if (ua.includes('Edg/'))     return 'edge'
  if (ua.includes('OPR/'))     return 'opera'
  if (ua.includes('Vivaldi'))  return 'vivaldi'
  if (ua.includes('Chromium')) return 'chromium'
  return 'chrome'
}

detectBrowser().then(b => chrome.storage.local.set({ aroBrowser: b }))

// ── Persistent WebSocket — tracks download progress ───────────────────────────
let aroWs = null

function connectAroWs() {
  try {
    aroWs = new WebSocket('ws://127.0.0.1:8000/ws')

    aroWs.onmessage = (e) => {
      try {
        const d = JSON.parse(e.data)

        if (d.event === 'yt_download_started') {
          chrome.storage.local.set({ ytDownloadState: {
            status: 'downloading', title: d.title || d.url, url: d.url, percent: 0, speed: '', eta: ''
          }})

        } else if (d.event === 'yt_download_progress') {
          chrome.storage.local.get('ytDownloadState', (data) => {
            const prev = data.ytDownloadState || {}
            chrome.storage.local.set({ ytDownloadState: {
              ...prev, status: 'downloading',
              percent: d.percent, speed: d.speed, eta: d.eta
            }})
          })

        } else if (d.event === 'yt_download_done') {
          chrome.storage.local.set({ ytDownloadState: {
            status: 'done', title: d.title || d.url, url: d.url, percent: 100, speed: '', eta: ''
          }})
          setTimeout(() => chrome.storage.local.remove('ytDownloadState'), 6000)

        } else if (d.event === 'yt_download_error') {
          chrome.storage.local.set({ ytDownloadState: {
            status: 'error', title: d.title || d.url, url: d.url, error: d.error
          }})
          setTimeout(() => chrome.storage.local.remove('ytDownloadState'), 6000)
        }
      } catch {}
    }

    aroWs.onclose = () => { aroWs = null; setTimeout(connectAroWs, 4000) }
    aroWs.onerror = () => {}
  } catch {
    setTimeout(connectAroWs, 4000)
  }
}

connectAroWs()


const SKIP = ['chrome://', 'chrome-extension://', 'about:', 'edge://', 'moz-extension://']

// ── Subfolder keyword matching ────────────────────────────────────────────────
// Applied to the section name from the course page DOM.
// Order matters — first match wins.
const SECTION_RULES = [
  { words: ['lab', 'practical', 'prac'],                               sub: 'Labs'        },
  { words: ['tutorial', 'tuto'],                                        sub: 'Labs'        },
  { words: ['lecture', 'lect', 'slide', 'week', 'chapter', 'topic'],  sub: 'Lectures'    },
  { words: ['assignment', 'assign', 'task', 'homework'],               sub: 'Assignments' },
  { words: ['exam', 'test', 'quiz', 'midterm', 'final'],               sub: 'Exams'       },
  { words: ['project', 'proj'],                                         sub: 'Projects'    },
  { words: ['material', 'note', 'reference', 'ref', 'resource'],       sub: 'Materials'   },
]

// Fallback: infer from /mod/{type}/ when section name gives no match
const MOD_FALLBACK = {
  assign:   'Assignments',
  quiz:     'Exams',
  workshop: 'Projects',
  folder:   'Materials',
  page:     'Lectures',
  book:     'Lectures',
}

function resolveSubfolder(sectionName, modType) {
  if (sectionName) {
    const lower = sectionName.toLowerCase()
    for (const { words, sub } of SECTION_RULES) {
      if (words.some(w => lower.includes(w))) return { subfolder: sub, source: 'section' }
    }
  }
  const fb = MOD_FALLBACK[modType]
  if (fb) return { subfolder: fb, source: 'mod_type' }
  return null
}

// ── Course auto-switch ────────────────────────────────────────────────────────
function skip(url) {
  return !url || SKIP.some(p => url.startsWith(p))
}

async function sendUrl(url) {
  if (skip(url)) return

  const prev = await chrome.storage.local.get('lastSentUrl')
  if (prev.lastSentUrl === url) return

  try {
    const res = await fetch(ARO_URL_ENDPOINT, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ url }),
    })
    if (res.ok) {
      const data = await res.json()
      const update = { aroStatus: 'connected', lastSentUrl: url, lastChecked: Date.now() }
      if (data.switched)             update.lastSwitched = data.course
      if (data.course_id)            update.lastCourseId = data.course_id
      await chrome.storage.local.set(update)
    }
  } catch {
    await chrome.storage.local.set({ aroStatus: 'offline', lastChecked: Date.now() })
  }
}

// ── Activity context detection ────────────────────────────────────────────────
async function handleActivityUrl(url) {
  // Match /mod/{type}/view.php?id={cmid}
  const modMatch = url.match(/\/mod\/(\w+)\/view\.php[^?]*\?[^#]*[?&]id=(\d+)/)
  if (!modMatch) return

  const modType = modMatch[1]
  const cmid    = modMatch[2]

  // Get current course ID (set when the course auto-switch fired)
  const stored   = await chrome.storage.local.get('lastCourseId')
  const courseId = stored.lastCourseId
  if (!courseId) return

  // Look up section name from the map built by content.js
  const mapKey  = `sectionMap_${courseId}`
  const mapData = await chrome.storage.local.get(mapKey)
  const map     = mapData[mapKey] || {}
  const section = map[cmid] || null

  const resolved = resolveSubfolder(section, modType)
  if (!resolved) return

  const { subfolder } = resolved

  // Cache locally for popup display
  await chrome.storage.local.set({
    lastContext: { courseId, subfolder, section, modType, url, at: Date.now() }
  })

  // Send resolved subfolder to Aro
  try {
    await fetch(ARO_CONTEXT_ENDPOINT, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ course_id: parseInt(courseId), subfolder, section: section || '' }),
    })
  } catch {}
}

// ── Content script injection ──────────────────────────────────────────────────
const injectedTabs = new Set()

async function injectContentScript(tabId, url) {
  if (!url || injectedTabs.has(tabId)) return
  const isCourse    = url.includes('/course/view.php')
  const isMyCourses = url.includes('/courses/my') || url.includes('/hub/courses')
  const isYouTube   = url.includes('youtube.com')
  if (!isCourse && !isMyCourses && !isYouTube) return
  try {
    const file = isYouTube ? 'youtube.js' : 'content.js'
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] })
    injectedTabs.add(tabId)
  } catch (e) {
    console.log('[Aro] Could not inject script:', e.message)
  }
}

// Clear injected state when tab navigates away
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') injectedTabs.delete(tabId)
})

// ── uLearn upcoming events ────────────────────────────────────────────────────
let _lastULearnFetch = 0

async function fetchULearnEvents(url) {
  // Extract Moodle base URL: https://host/subpath
  const m = url.match(/^(https?:\/\/[^/]+\/[^/]+)/)
  if (!m) return
  const base = m[1]
  // Persist so we can sync from any page later
  chrome.storage.local.set({ uLearnBase: base })

  try {
    // Get sesskey from dashboard (proves user is logged in)
    const dashRes = await fetch(`${base}/my/`, { credentials: 'include' })
    if (!dashRes.ok) return
    const html = await dashRes.text()
    const sm = html.match(/"sesskey"\s*:\s*"([^"]+)"/)
    if (!sm) return  // not logged in
    const sesskey = sm[1]

    // Call Moodle calendar AJAX API
    const now = Math.floor(Date.now() / 1000)
    const aj = await fetch(
      `${base}/lib/ajax/service.php?sesskey=${sesskey}&info=core_calendar_get_action_events_by_timesort`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify([{
          index: 0,
          methodname: 'core_calendar_get_action_events_by_timesort',
          args: { limitnum: 50, timesortfrom: now, limittononsuspendedevents: true }
        }])
      }
    )
    const data = await aj.json()
    const events = data[0]?.data?.events
    if (!Array.isArray(events)) return

    const payload = events.map(e => ({
      event_id:    String(e.id),
      name:        e.name || '',
      course_name: e.course?.fullname || '',
      course_id:   e.course?.id || 0,
      due_date:    e.timesort || 0,
      url:         e.url || '',
      event_type:  e.modulename || '',
    }))

    await fetch('http://127.0.0.1:8000/api/ulearn/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: payload }),
    })

    _lastULearnFetch = Date.now()
    chrome.storage.local.set({ uLearnEventCount: payload.length, uLearnSyncedAt: Date.now() })
  } catch {}
}

async function maybeRefreshULearnEvents(url) {
  if (!url.includes('utem.edu.my') && !url.includes('ulearn')) return
  if (Date.now() - _lastULearnFetch < 5 * 60 * 1000) return  // throttle: 5 min
  await fetchULearnEvents(url)
}

async function resolveULearnUrl() {
  // 1. Any open uLearn tab
  try {
    const tabs = await chrome.tabs.query({ url: '*://*.utem.edu.my/*' })
    if (tabs.length) return tabs[0].url
  } catch {}
  // 2. Stored base URL from last successful sync
  const s = await chrome.storage.local.get('uLearnBase')
  if (s.uLearnBase) return s.uLearnBase + '/my/'
  return null
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (msg.type === 'syncULearnEvents') {
    ;(async () => {
      const url = await resolveULearnUrl()
      if (url) await fetchULearnEvents(url)
      chrome.storage.local.get(['uLearnEventCount', 'uLearnSyncedAt'], respond)
    })()
    return true  // async response
  }
})

// ── Tab listeners ─────────────────────────────────────────────────────────────
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId)
    if (!tab?.url) return
    await sendUrl(tab.url)
    await handleActivityUrl(tab.url)
    await injectContentScript(tabId, tab.url)
    await maybeRefreshULearnEvents(tab.url)
  } catch {}
})

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.active || !tab.url) return
  await sendUrl(tab.url)
  await handleActivityUrl(tab.url)
  await injectContentScript(tabId, tab.url)
  await maybeRefreshULearnEvents(tab.url)
})
