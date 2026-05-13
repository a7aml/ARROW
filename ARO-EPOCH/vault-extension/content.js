/**
 * content.js — injected on uLearn course pages by background.js.
 * • Adds live subfolder badges + hover tooltips on activity links
 * • Auto-detects courses on My Courses pages (all pages via MutationObserver)
 * • Silently registers new courses (folders are set up later in the Aro desktop app)
 */

var SECTION_RULES = [
  { words: ['lab', 'practical', 'prac'],                              sub: 'Labs'        },
  { words: ['tutorial', 'tuto'],                                      sub: 'Labs'        },
  { words: ['lecture', 'lect', 'slide', 'week', 'chapter', 'topic'], sub: 'Lectures'    },
  { words: ['assignment', 'assign', 'task', 'homework'],              sub: 'Assignments' },
  { words: ['exam', 'test', 'quiz', 'midterm', 'final'],              sub: 'Exams'       },
  { words: ['project', 'proj'],                                       sub: 'Projects'    },
  { words: ['material', 'note', 'reference', 'ref', 'resource'],     sub: 'Materials'   },
]

var MOD_FALLBACK = {
  assign:   'Assignments',
  quiz:     'Exams',
  workshop: 'Projects',
  folder:   'Materials',
  page:     'Lectures',
  book:     'Lectures',
  resource: 'Materials',
  url:      'Materials',
  forum:    'Materials',
}

var COLORS = {
  Labs:        '#3b82f6',
  Lectures:    '#8b5cf6',
  Assignments: '#f59e0b',
  Exams:       '#ef4444',
  Projects:    '#10b981',
  Materials:   '#6b7280',
}

var LABELS = {
  Labs:        'Lab',
  Lectures:    'Lecture',
  Assignments: 'Assignment',
  Exams:       'Exam',
  Projects:    'Project',
  Materials:   'Material',
}

var GENERIC_SECTION = /^(week|topic|chapter|unit|module|part|session)\s*\d+$/i

var ARO = 'http://127.0.0.1:8000'

// ── Keyword matching ───────────────────────────────────────────────────────────
function matchKeywords(text) {
  if (!text) return null
  var lower = text.toLowerCase()
  for (var i = 0; i < SECTION_RULES.length; i++) {
    var rule = SECTION_RULES[i]
    for (var j = 0; j < rule.words.length; j++) {
      if (lower.indexOf(rule.words[j]) !== -1) return rule.sub
    }
  }
  return null
}

function resolveSubfolder(linkText, modType, sectionName) {
  var fromLink = matchKeywords(linkText)
  if (fromLink) return { subfolder: fromLink, source: 'link' }

  if (modType && MOD_FALLBACK[modType]) return { subfolder: MOD_FALLBACK[modType], source: 'type' }

  if (sectionName && !GENERIC_SECTION.test(sectionName.trim())) {
    var fromSection = matchKeywords(sectionName)
    if (fromSection) return { subfolder: fromSection, source: 'section' }
  }

  return null
}

// ── Badge styles ───────────────────────────────────────────────────────────────
function injectStyles() {
  if (document.getElementById('aro-styles')) return
  var s = document.createElement('style')
  s.id = 'aro-styles'
  s.textContent =
    '.aro-badge{display:inline-block!important;margin-left:7px!important;padding:2px 8px!important;' +
    'border-radius:10px!important;font-size:10px!important;font-weight:700!important;' +
    'font-family:system-ui,sans-serif!important;color:#fff!important;vertical-align:middle!important;' +
    'line-height:1.8!important;pointer-events:none!important;letter-spacing:0.02em!important;}' +
    '#aro-tip{position:fixed!important;z-index:2147483647!important;display:none;' +
    'padding:5px 14px!important;border-radius:20px!important;font-size:12px!important;' +
    'font-weight:700!important;font-family:system-ui,sans-serif!important;color:#fff!important;' +
    'box-shadow:0 4px 14px rgba(0,0,0,0.25)!important;white-space:nowrap!important;pointer-events:none!important;}'
  document.head.appendChild(s)
}

// ── Tooltip ────────────────────────────────────────────────────────────────────
var aroTip = null

function getTip() {
  if (aroTip && document.body.contains(aroTip)) return aroTip
  aroTip = document.createElement('div')
  aroTip.id = 'aro-tip'
  document.body.appendChild(aroTip)
  return aroTip
}

function showTip(x, y, subfolder, _source, sectionName) {
  var t     = getTip()
  var color = COLORS[subfolder] || '#555'
  var note  = sectionName ? ' \u2022 ' + sectionName : ''
  t.style.background = color
  t.style.display    = 'block'
  t.textContent      = subfolder + note
  var tw = t.offsetWidth  || 140
  var th = t.offsetHeight || 28
  var lx = x + 14, ly = y - th - 10
  if (lx + tw > window.innerWidth - 8) lx = x - tw - 14
  if (ly < 8) ly = y + 22
  t.style.left = lx + 'px'
  t.style.top  = ly + 'px'
}

function hideTip() { if (aroTip) aroTip.style.display = 'none' }

// ── Section + mod maps ─────────────────────────────────────────────────────────
function buildMaps() {
  var sectionMap = {}, modMap = {}
  var sections = document.querySelectorAll('[id^="section-"]')
  for (var si = 0; si < sections.length; si++) {
    var sec    = sections[si]
    var nameEl = sec.querySelector('.sectionname') ||
                 sec.querySelector('[class*="section-title"]') ||
                 sec.querySelector('[class*="sectionname"]') ||
                 sec.querySelector('h3') || sec.querySelector('h2')
    var sectionName = nameEl ? nameEl.textContent.trim() : ''
    var links = sec.querySelectorAll('a[href]')
    for (var li = 0; li < links.length; li++) {
      var m = links[li].href.match(/\/mod\/(\w+)\/view\.php.*?[?&]id=(\d+)/)
      if (!m) continue
      modMap[m[2]] = m[1]
      if (sectionName) sectionMap[m[2]] = sectionName
    }
  }
  var all = document.querySelectorAll('a[href]')
  for (var ai = 0; ai < all.length; ai++) {
    var am = all[ai].href.match(/\/mod\/(\w+)\/view\.php.*?[?&]id=(\d+)/)
    if (am && !modMap[am[2]]) modMap[am[2]] = am[1]
  }
  return { sectionMap: sectionMap, modMap: modMap }
}

function attachBadges(sectionMap, _modMap) {
  var count = 0
  var all   = document.querySelectorAll('a[href]')
  for (var i = 0; i < all.length; i++) {
    var link = all[i]
    if (link.getAttribute('data-aro')) continue
    var m = link.href.match(/\/mod\/(\w+)\/view\.php.*?[?&]id=(\d+)/)
    if (!m) continue
    var modType     = m[1], cmid = m[2]
    var sectionName = sectionMap[cmid] || null
    var linkText    = link.textContent.trim()
    var resolved    = resolveSubfolder(linkText, modType, sectionName)
    if (!resolved) continue
    var subfolder = resolved.subfolder
    var color     = COLORS[subfolder] || '#555'
    var label     = LABELS[subfolder] || subfolder
    link.setAttribute('data-aro', subfolder)
    var badge = document.createElement('span')
    badge.className = 'aro-badge'
    badge.style.background = color
    badge.textContent = label
    link.insertAdjacentElement('afterend', badge)
    var addHover = function(el, sf, src, sn) {
      el.addEventListener('mouseenter', function(e) { showTip(e.clientX, e.clientY, sf, src, sn) })
      el.addEventListener('mousemove',  function(e) { showTip(e.clientX, e.clientY, sf, src, sn) })
      el.addEventListener('mouseleave', hideTip)
    }
    addHover(link, subfolder, resolved.source, sectionName)
    count++
  }
  if (count) console.log('[Aro] Badges attached: ' + count)
}

function saveSectionMap(sectionMap) {
  var cm = location.href.match(/[?&]id=(\d+)/)
  if (!cm || Object.keys(sectionMap).length === 0) return
  var obj = {}
  obj['sectionMap_' + cm[1]] = sectionMap
  chrome.storage.local.set(obj)
}


// ── Toast notification ─────────────────────────────────────────────────────────
function showToast(msg) {
  var t = document.createElement('div')
  t.style.cssText = [
    'position:fixed', 'bottom:24px', 'right:24px', 'z-index:2147483647',
    'background:#0D0D1A', 'border:1px solid rgba(124,106,247,0.35)',
    'border-radius:12px', 'padding:12px 18px',
    'display:flex', 'align-items:center', 'gap:10px',
    'box-shadow:0 8px 32px rgba(0,0,0,0.5)',
    'font-family:Segoe UI,system-ui,sans-serif',
    'font-size:13px', 'color:#E2E8F0',
    'opacity:0', 'transform:translateY(10px)',
    'transition:opacity 0.25s,transform 0.25s'
  ].join(';')
  var logo = document.createElement('span')
  logo.style.cssText = [
    'width:22px', 'height:22px', 'border-radius:6px', 'flex-shrink:0',
    'background:rgba(124,106,247,0.2)', 'border:1px solid rgba(124,106,247,0.4)',
    'display:inline-flex', 'align-items:center', 'justify-content:center',
    'font-weight:800', 'font-size:11px', 'color:#7C6AF7'
  ].join(';')
  logo.textContent = 'A'
  var text = document.createElement('span')
  text.textContent = msg
  t.appendChild(logo)
  t.appendChild(text)
  document.body.appendChild(t)
  requestAnimationFrame(function() {
    t.style.opacity = '1'; t.style.transform = 'translateY(0)'
  })
  setTimeout(function() {
    t.style.opacity = '0'; t.style.transform = 'translateY(10px)'
    setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t) }, 300)
  }, 4000)
}

// ── Detect courses on the My Courses page ─────────────────────────────────────
var _detectRunning = false

function detectMyCourses() {
  if (_detectRunning) return
  _detectRunning = true

  var links   = document.querySelectorAll('a[href*="/course/view.php"]')
  var seen    = {}
  var courses = []

  for (var i = 0; i < links.length; i++) {
    var link = links[i]
    var m    = link.href.match(/\/course\/view\.php.*?[?&]id=(\d+)/)
    if (!m) continue
    var courseId = m[1]
    if (seen[courseId]) continue
    seen[courseId] = true

    var name = link.textContent.trim()
    if (!name) {
      var par = link.closest('[class*="course"]')
      name = par ? par.textContent.trim() : ''
    }
    if (!name) continue

    var codeMatch = name.match(/\b([A-Z]{2,6}\d{3,5})\b/)
    var code      = codeMatch ? codeMatch[1] : ''
    var cleanName = code ? name.replace(code, '').replace(/^[\s\-\u2013\u2014:·]+/, '').trim() : name
    if (!cleanName) cleanName = name

    courses.push({ name: cleanName, course_id: courseId, code: code })
  }

  if (!courses.length) { _detectRunning = false; return }

  console.log('[Aro] Detected ' + courses.length + ' course(s) on this page')

  fetch(ARO + '/api/courses/detect', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ courses: courses }),
  })
  .then(function(r) { return r.json() })
  .then(function(d) {
    _detectRunning = false
    if (d.created > 0) {
      var n = d.created
      showToast(n + ' new course' + (n > 1 ? 's' : '') + ' added to Aro \u2014 set up folders in the app')
    }
  })
  .catch(function() { _detectRunning = false })
}

// ── Pagination watcher ─────────────────────────────────────────────────────────
// Re-detect whenever the course list DOM changes (AJAX page load on Next/Prev)
function watchPagination() {
  var lastCount    = document.querySelectorAll('a[href*="/course/view.php"]').length
  var debounceTimer = null

  var obs = new MutationObserver(function() {
    var current = document.querySelectorAll('a[href*="/course/view.php"]').length
    if (current === lastCount) return
    lastCount = current
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(detectMyCourses, 600)
  })

  obs.observe(document.body, { childList: true, subtree: true })
}

// ── Run ────────────────────────────────────────────────────────────────────────
var isMyCourses = location.href.indexOf('/courses/my') !== -1 ||
                  location.href.indexOf('/hub/courses')  !== -1

if (isMyCourses) {
  // Detect courses on the visible page, then watch for pagination changes
  detectMyCourses()
  watchPagination()
} else {
  injectStyles()
  var maps = buildMaps()
  saveSectionMap(maps.sectionMap)
  attachBadges(maps.sectionMap, maps.modMap)

  // Watch for collapsed accordion sections expanding
  var observer = new MutationObserver(function() {
    var fresh = buildMaps()
    for (var k in fresh.sectionMap) maps.sectionMap[k] = fresh.sectionMap[k]
    for (var k in fresh.modMap)     maps.modMap[k]     = fresh.modMap[k]
    attachBadges(maps.sectionMap, maps.modMap)
  })
  observer.observe(document.body, { childList: true, subtree: true })
}
