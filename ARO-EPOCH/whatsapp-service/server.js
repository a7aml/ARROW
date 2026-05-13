/**
 * Aro WhatsApp Service — port 3001
 * Uses Baileys (self-hosted WhatsApp Web multi-device).
 * Exposes a small HTTP API that the Python backend proxies.
 */
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys'
import express from 'express'
import qrcode  from 'qrcode'
import pino    from 'pino'
import { rmSync, existsSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname        = dirname(fileURLToPath(import.meta.url))
const AUTH_DIR         = process.env.WA_AUTH_DIR || join(__dirname, 'auth_info')
const PORT             = 3001
const PYTHON_HANDLE_URL = (process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:8000') + '/api/whatsapp/bot/handle'

// ── State ────────────────────────────────────────────────────────────────────
let sock      = null
let qrDataUrl = null
let status    = 'disconnected'

// ── LID → phone JID map ───────────────────────────────────────────────────────
// WhatsApp multi-device sends messages with @lid JIDs (internal device IDs)
// instead of phone numbers. We build a map from contacts events.
const lidMap = new Map()   // lid_number → "60123456789@s.whatsapp.net"

function _indexContacts(contacts) {
  for (const c of contacts) {
    if (c.id && c.lid) {
      // c.lid: "276565929795594@lid" or "276565929795594:0@lid"
      // c.id:  "60123456789@s.whatsapp.net"
      const lidNum = c.lid.split(':')[0].split('@')[0]
      const phone  = c.id.split(':')[0]   // strip device suffix from phone too
      lidMap.set(lidNum, phone)
      // Also store the reverse (in case messages come with phone suffix variants)
    }
  }
}

function resolveJid(jid) {
  if (!jid) return jid
  const [local, , domain] = jid.split(/(@)/)
  if (domain !== 'lid') return jid
  const num   = local.split(':')[0]
  const phone = lidMap.get(num)
  if (phone) {
    const resolved = phone + '@s.whatsapp.net'
    console.log(`[Aro] LID ${jid} → ${resolved}`)
    return resolved
  }
  // Can't resolve yet — return original; Python's suffix matcher may still match
  console.log(`[Aro] LID ${jid} not yet resolved (contacts not fully synced)`)
  return jid
}

// ── Express ──────────────────────────────────────────────────────────────────
const app = express()
app.use(express.json())

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.sendStatus(200)
  next()
})

// ── Baileys connection ────────────────────────────────────────────────────────
async function connectWA() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR)
  const { version }          = await fetchLatestBaileysVersion()

  sock = makeWASocket({
    version,
    auth:                state,
    printQRInTerminal:   false,
    logger:              pino({ level: 'silent' }),
    browser:             ['Aro', 'Chrome', '126.0.6478.127'],
    connectTimeoutMs:    30_000,
    keepAliveIntervalMs: 15_000,
  })

  sock.ev.on('creds.update', saveCreds)

  // Build LID map from contacts
  sock.ev.on('contacts.upsert', _indexContacts)
  sock.ev.on('contacts.update', _indexContacts)

  // ── Bot: listen for incoming messages ──────────────────────────────────────
  const _botReplies = new Set()

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return
    for (const msg of messages) {
      if (_botReplies.has(msg.key.id)) { _botReplies.delete(msg.key.id); continue }

      // Resolve @lid → phone JID before anything else
      const rawJid = msg.key.remoteJid
      const chat   = resolveJid(rawJid)
      const myNum  = (sock.user?.id || '').split(':')[0].split('@')[0]

      // Allow self-chat; skip other fromMe messages
      if (msg.key.fromMe) {
        const chatNum = chat?.split('@')[0].split(':')[0]
        if (!myNum || chatNum !== myNum) continue
      }

      const rawText = (
        msg.message?.conversation              ||
        msg.message?.extendedTextMessage?.text ||
        msg.message?.imageMessage?.caption     || ''
      ).trim()
      if (!rawText) continue

      const mentions  = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
      const mentioned = mentions.some(m => m.split(':')[0].split('@')[0] === myNum)
      const text      = rawText.replace(/@\d+/g, '').trim().toLowerCase()

      console.log(`[Aro Bot] chat=${chat} | "${text}" | mentioned=${mentioned}`)

      try {
        const res = await fetch(PYTHON_HANDLE_URL, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ chat_jid: chat, text, raw_text: rawText.replace(/@\d+/g, '').trim(), mentioned_bot: mentioned }),
          // URL: PYTHON_HANDLE_URL (env-configured, default localhost:8000)
        })
        const data = await res.json()
        if (data.reply) {
          // Reply to the original JID (Baileys needs the exact JID it received from)
          const sent = await sock.sendMessage(rawJid, { text: data.reply }, { quoted: msg })
          if (sent?.key?.id) {
            _botReplies.add(sent.key.id)
            setTimeout(() => _botReplies.delete(sent.key.id), 60_000)
          }
        } else {
          console.log(`[Aro Bot] No reply — reason: ${data.reason || 'unmatched'}`)
        }
      } catch (e) {
        console.error('[Aro Bot] Error:', e.message)
      }
    }
  })

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      qrDataUrl = await qrcode.toDataURL(qr)
      status    = 'qr_pending'
      console.log('[Aro WA] QR code ready — scan with WhatsApp')
    }

    if (connection === 'connecting') {
      status = 'connecting'
    }

    if (connection === 'open') {
      qrDataUrl = null
      status    = 'connected'
      console.log('[Aro WA] Connected!')
    }

    if (connection === 'close') {
      const code        = lastDisconnect?.error?.output?.statusCode
      const shouldRecon = code !== DisconnectReason.loggedOut
      status    = shouldRecon ? 'disconnected' : 'logged_out'
      qrDataUrl = null
      console.log(`[Aro WA] Disconnected (code=${code}), reconnect=${shouldRecon}`)
      if (shouldRecon) setTimeout(connectWA, 3000)
    }
  })
}

// ── Routes ───────────────────────────────────────────────────────────────────

app.get('/status', (req, res) => {
  res.json({ status })
})

app.get('/qr', (req, res) => {
  res.json({ qr: qrDataUrl, status })
})

app.post('/send', async (req, res) => {
  const { phone, message } = req.body
  if (!phone || !message)
    return res.status(400).json({ error: 'Missing phone or message' })
  if (status !== 'connected')
    return res.status(503).json({ error: 'WhatsApp not connected', status })
  try {
    const jid = phone.includes('@') ? phone : `${phone.replace(/^\+/, '')}@s.whatsapp.net`
    await sock.sendMessage(jid, { text: message })
    res.json({ ok: true })
  } catch (e) {
    console.error('[Aro WA] Send error:', e.message)
    res.status(500).json({ error: e.message })
  }
})

app.get('/groups', async (req, res) => {
  if (status !== 'connected')
    return res.status(503).json({ error: 'Not connected', status })
  try {
    const groups = await sock.groupFetchAllParticipating()
    const list = Object.entries(groups)
      .map(([jid, g]) => ({ jid, name: g.subject || jid, participants: g.participants?.length || 0 }))
      .sort((a, b) => a.name.localeCompare(b.name))
    res.json({ groups: list })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

app.post('/logout', async (req, res) => {
  try { await sock?.logout() } catch {}
  try { if (existsSync(AUTH_DIR)) rmSync(AUTH_DIR, { recursive: true, force: true }) } catch {}
  lidMap.clear()
  status    = 'disconnected'
  qrDataUrl = null
  setTimeout(connectWA, 500)
  res.json({ ok: true })
})

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, '127.0.0.1', () => {
  console.log(`[Aro WA] Service listening on port ${PORT}`)
  connectWA()
})
