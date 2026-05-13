"""
bot_service.py — Standalone Aro WhatsApp Bot Service.
Deploy on Railway; controlled from the local Aro desktop app via proxy.
"""
import asyncio
import json
import os
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

import bot_db as db

# ── Config ────────────────────────────────────────────────────────────────────
WA_SERVICE_URL = os.environ.get("WA_SERVICE_URL", "http://127.0.0.1:3001").rstrip("/")
BOT_API_KEY    = os.environ.get("BOT_API_KEY", "")


# ── Lifespan ──────────────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.init_db()
    asyncio.create_task(_reminder_loop())
    yield


app = FastAPI(lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── API key guard ─────────────────────────────────────────────────────────────
@app.middleware("http")
async def api_key_gate(request: Request, call_next):
    if request.url.path == "/health":
        return await call_next(request)
    if BOT_API_KEY:
        if request.headers.get("X-API-Key") != BOT_API_KEY:
            return JSONResponse({"error": "unauthorized"}, status_code=401)
    return await call_next(request)


# ── Health ────────────────────────────────────────────────────────────────────
@app.get("/health")
async def health():
    return {"ok": True}


# ── Contacts helpers ──────────────────────────────────────────────────────────

async def _wa_load() -> tuple:
    cfg       = await db.get_whatsapp_settings()
    contacts  = cfg.get("contacts", [])
    active_id = cfg.get("active_id", "")
    # Migrate old single-phone format
    if not contacts and cfg.get("phone"):
        raw  = cfg["phone"].strip().lstrip("+")
        jid  = raw + "@s.whatsapp.net"
        new  = {"id": str(uuid.uuid4()), "name": "My Phone", "jid": jid, "type": "phone"}
        contacts  = [new]
        active_id = new["id"]
        await _wa_persist(contacts, active_id, cfg)
    return contacts, active_id


async def _wa_persist(contacts: list, active_id: str, cfg: dict = None):
    if cfg is None:
        cfg = await db.get_whatsapp_settings()
    cfg["contacts"]  = contacts
    cfg["active_id"] = active_id
    cfg.pop("phone", None)
    await db.save_whatsapp_settings(cfg)


def _active_jid(contacts: list, active_id: str):
    c = next((x for x in contacts if x["id"] == active_id), None)
    return c["jid"] if c else None


async def _wa_send(jid: str, message: str):
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(f"{WA_SERVICE_URL}/send", json={"phone": jid, "message": message})
            if r.status_code == 503:
                raise HTTPException(503, r.json().get("error", "WhatsApp not connected"))
            r.raise_for_status()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, str(e))


# ── Contacts endpoints ────────────────────────────────────────────────────────

@app.get("/api/whatsapp/contacts")
async def get_wa_contacts():
    contacts, active_id = await _wa_load()
    return {"contacts": contacts, "active_id": active_id}


class WaContactIn(BaseModel):
    name: str
    jid:  str
    type: str = "phone"


@app.post("/api/whatsapp/contacts")
async def add_wa_contact(body: WaContactIn):
    contacts, active_id = await _wa_load()
    jid = body.jid.strip()
    if body.type == "phone" and "@" not in jid:
        jid = jid.lstrip("+").replace(" ", "").replace("-", "") + "@s.whatsapp.net"
    new = {"id": str(uuid.uuid4()), "name": body.name.strip(), "jid": jid, "type": body.type}
    contacts.append(new)
    if not active_id:
        active_id = new["id"]
    await _wa_persist(contacts, active_id)
    return new


@app.delete("/api/whatsapp/contacts/{contact_id}")
async def delete_wa_contact(contact_id: str):
    contacts, active_id = await _wa_load()
    contacts  = [c for c in contacts if c["id"] != contact_id]
    if active_id == contact_id:
        active_id = contacts[0]["id"] if contacts else ""
    await _wa_persist(contacts, active_id)
    return {"ok": True, "active_id": active_id}


@app.post("/api/whatsapp/contacts/{contact_id}/activate")
async def activate_wa_contact(contact_id: str):
    contacts, _ = await _wa_load()
    if not any(c["id"] == contact_id for c in contacts):
        raise HTTPException(404, "Contact not found")
    await _wa_persist(contacts, contact_id)
    return {"ok": True, "active_id": contact_id}


# ── Status / QR / Logout / Groups ─────────────────────────────────────────────

@app.get("/api/whatsapp/status")
async def get_whatsapp_status():
    try:
        async with httpx.AsyncClient(timeout=4) as client:
            return (await client.get(f"{WA_SERVICE_URL}/status")).json()
    except Exception:
        return {"status": "service_offline"}


@app.get("/api/whatsapp/qr")
async def get_whatsapp_qr():
    try:
        async with httpx.AsyncClient(timeout=6) as client:
            return (await client.get(f"{WA_SERVICE_URL}/qr")).json()
    except Exception:
        return {"qr": None, "status": "service_offline"}


@app.get("/api/whatsapp/groups")
async def get_whatsapp_groups():
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.get(f"{WA_SERVICE_URL}/groups")
            if r.status_code == 503:
                raise HTTPException(503, "WhatsApp not connected")
            r.raise_for_status()
            return r.json()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, str(e))


@app.post("/api/whatsapp/logout")
async def whatsapp_logout():
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            return (await client.post(f"{WA_SERVICE_URL}/logout")).json()
    except Exception as e:
        raise HTTPException(502, str(e))


# ── Send ──────────────────────────────────────────────────────────────────────

class WhatsAppSendIn(BaseModel):
    message:    str
    contact_id: str = ""


@app.post("/api/whatsapp/send")
async def whatsapp_send(body: WhatsAppSendIn):
    contacts, active_id = await _wa_load()
    jid = _active_jid(contacts, body.contact_id or active_id)
    if not jid:
        raise HTTPException(400, "No recipient selected")
    await _wa_send(jid, body.message)
    return {"ok": True}


class WhatsAppSendEventsIn(BaseModel):
    contact_id: str = ""


@app.post("/api/whatsapp/send-events")
async def whatsapp_send_events(body: WhatsAppSendEventsIn = WhatsAppSendEventsIn()):
    contacts, active_id = await _wa_load()
    jid = _active_jid(contacts, body.contact_id or active_id)
    if not jid:
        raise HTTPException(400, "No recipient selected")
    events = await db.get_ulearn_events()
    if not events:
        return {"ok": True, "sent": 0, "message": "No upcoming events"}
    message = _format_wa_events(events)
    await _wa_send(jid, message)
    return {"ok": True, "sent": len(events), "message": message}


# ── Data sync endpoints (local Aro app pushes data here) ──────────────────────

class ULearnEventsIn(BaseModel):
    events: list


class StudentCoursesIn(BaseModel):
    courses: list


@app.get("/api/ulearn/events")
async def get_events():
    return await db.get_ulearn_events()


@app.post("/api/ulearn/events")
async def sync_events(body: ULearnEventsIn):
    await db.upsert_ulearn_events(body.events)
    return {"synced": len(body.events)}


@app.get("/api/student/courses")
async def get_courses():
    return await db.get_student_courses()


@app.post("/api/student/courses")
async def sync_courses(body: StudentCoursesIn):
    await db.add_student_courses(body.courses)
    return {"added": len(body.courses)}


@app.delete("/api/student/courses/all")
async def clear_courses():
    await db.clear_student_courses()
    return {"cleared": True}


@app.delete("/api/student/courses/{course_id}")
async def delete_course(course_id: int):
    await db.delete_student_course(course_id)
    return {"deleted": course_id}


# ── Bot config ────────────────────────────────────────────────────────────────

class ReminderConfig(BaseModel):
    enabled:     bool      = False
    thresholds:  list      = [24, 3]
    quiet_start: int       = 22
    quiet_end:   int       = 8


class BotConfigIn(BaseModel):
    enabled:      bool          = False
    watched_jids: list          = []
    mention_only: bool          = True
    shortcuts:    dict          = {"1": "events", "2": "today", "3": ""}
    reminders:    ReminderConfig = ReminderConfig()


@app.get("/api/whatsapp/bot/config")
async def get_bot_config():
    return await db.get_bot_config()


@app.post("/api/whatsapp/bot/config")
async def save_bot_config(body: BotConfigIn):
    await db.save_bot_config({
        "enabled":      body.enabled,
        "watched_jids": body.watched_jids,
        "mention_only": body.mention_only,
        "shortcuts":    body.shortcuts,
        "reminders":    body.reminders.dict(),
    })
    return {"ok": True}


# ── JID helpers ───────────────────────────────────────────────────────────────

def _jid_local(jid: str) -> str:
    local, _, _ = jid.partition("@")
    return local.split(":")[0]


def _jid_domain(jid: str) -> str:
    _, _, domain = jid.partition("@")
    return domain


def _jid_matches(incoming: str, stored_list: list) -> bool:
    inc_local  = _jid_local(incoming)
    inc_domain = _jid_domain(incoming)
    if inc_domain == "lid":
        return any(_jid_domain(j) == "s.whatsapp.net" for j in stored_list)
    for j in stored_list:
        j_local  = _jid_local(j)
        j_domain = _jid_domain(j)
        if inc_domain != j_domain:
            continue
        if inc_local == j_local:
            return True
        if inc_domain == "s.whatsapp.net":
            inc_digits = re.sub(r'\D', '', inc_local)
            j_digits   = re.sub(r'\D', '', j_local)
            if len(inc_digits) >= 7 and len(j_digits) >= 7:
                if inc_digits.endswith(j_digits) or j_digits.endswith(inc_digits):
                    return True
    return False


def _jid_name_key(jid: str) -> str:
    local  = _jid_local(jid)
    domain = _jid_domain(jid)
    if domain == "s.whatsapp.net":
        digits = re.sub(r'\D', '', local)
        return digits[-4:] if len(digits) >= 4 else digits
    return local


# ── Formatters ────────────────────────────────────────────────────────────────

def _format_wa_events(events: list) -> str:
    ICONS = {"assign": "📝", "quiz": "🧪", "forum": "💬",
             "workshop": "🔨", "resource": "📄", "url": "🔗"}
    now = time.time()

    def countdown(due):
        diff = due - now
        d, h = diff / 86400, diff / 3600
        if diff <= 0:  return "Overdue", True
        if h < 24:     return f"{int(h)}h left", True
        if d < 2:      return "Tomorrow", True
        if d <= 3:     return f"{int(d)} days left", True
        return f"{int(d)} days left", False

    def fmt_date(due):
        return datetime.fromtimestamp(due).strftime("%a, %d %b · %I:%M %p").lstrip("0")

    grouped: dict = {}
    for ev in events[:20]:
        grouped.setdefault(ev.get("course_name") or "General", []).append(ev)
    sorted_courses = sorted(grouped.items(), key=lambda kv: min(e["due_date"] for e in kv[1]))

    blocks = ["📅 *Upcoming Events*"]
    for course, evs in sorted_courses:
        section = [f"\n*{course}*"]
        for ev in sorted(evs, key=lambda e: e["due_date"]):
            icon          = ICONS.get(ev.get("event_type", ""), "📌")
            label, urgent = countdown(ev["due_date"])
            name          = f"*{ev['name']}*" if urgent else ev["name"]
            urgency       = f"⚠️ {label}" if urgent else label
            section.append(f"\n{icon} {name}\n_{fmt_date(ev['due_date'])}_ · {urgency}")
        blocks.append("\n".join(section))

    total = sum(len(v) for v in grouped.values())
    n_c   = len(sorted_courses)
    blocks.append(f"\n_{total} event{'s' if total != 1 else ''} · {n_c} course{'s' if n_c != 1 else ''}_")
    return "\n\n".join(blocks)


async def _format_today_schedule() -> str:
    day     = datetime.now().strftime("%A")
    courses = await db.get_student_courses()
    today   = sorted([c for c in courses if c["day"].lower() == day.lower()], key=lambda c: c["time_slot"])
    if not today:
        return f"No classes today ({day}) 🎉"
    lines = [f"📚 *{day} Schedule*\n"]
    for c in today:
        name = c["lines"][0] if c.get("lines") else c.get("course_code", "")
        lines.append(f"🕐 *{c['time_slot']}*  {name}")
    return "\n".join(lines)


async def _format_tomorrow_schedule() -> str:
    tomorrow = datetime.now() + timedelta(days=1)
    day      = tomorrow.strftime("%A")
    courses  = await db.get_student_courses()
    classes  = sorted([c for c in courses if c["day"].lower() == day.lower()], key=lambda c: c["time_slot"])
    if not classes:
        return f"No classes tomorrow ({day}) 🎉"
    lines = [f"📚 *Tomorrow — {day}*\n"]
    for c in classes:
        name = c["lines"][0] if c.get("lines") else c.get("course_code", "")
        lines.append(f"🕐 *{c['time_slot']}*  {name}")
    return "\n".join(lines)


async def _format_week_schedule() -> str:
    now     = datetime.now()
    monday  = now - timedelta(days=now.weekday())
    courses = await db.get_student_courses()
    lines   = ["📅 *This Week's Schedule*\n"]
    has_any = False
    for i in range(7):
        day_dt   = monday + timedelta(days=i)
        day_name = day_dt.strftime("%A")
        classes  = sorted([c for c in courses if c["day"].lower() == day_name.lower()], key=lambda c: c["time_slot"])
        if not classes:
            continue
        has_any = True
        label   = day_dt.strftime("%A, %d %b")
        if day_dt.date() == now.date():
            label += " _(today)_"
        elif day_dt.date() == (now + timedelta(days=1)).date():
            label += " _(tomorrow)_"
        lines.append(f"*{label}*")
        for c in classes:
            name = c["lines"][0] if c.get("lines") else c.get("course_code", "")
            lines.append(f"  🕐 {c['time_slot']}  {name}")
        lines.append("")
    if not has_any:
        return "No classes this week 🎉"
    return "\n".join(lines).rstrip()


async def _format_overdue() -> str:
    events = await db.get_overdue_events()
    if not events:
        return "No overdue assignments ✅"
    by_course: dict = {}
    for e in events:
        by_course.setdefault(e.get("course_name") or "Uncategorized", []).append(e)
    lines = [f"⚠️ *Overdue ({len(events)})*\n"]
    for course, evts in sorted(by_course.items()):
        lines.append(f"*{course}*")
        for e in evts:
            lines.append(f"  ❌ {e.get('name', 'Unknown')}")
            lines.append(f"      _was due {datetime.fromtimestamp(e['due_date']).strftime('%d %b')}_")
        lines.append("")
    return "\n".join(lines).rstrip()


def _build_help(shortcuts: dict) -> str:
    BUILT_IN = {
        "events":   "📅 Upcoming uLearn events",
        "today":    "📚 Today's class schedule",
        "tomorrow": "📚 Tomorrow's class schedule",
        "week":     "📅 This week's full schedule",
        "overdue":  "⚠️ Overdue assignments",
        "remind":   "⏰ remind <min> [note]  — set a reminder",
        "myname":   "✏️ myname <name>  — change your name",
        "help":     "📋 Show this menu",
        "ping":     "✅ Check bot status",
    }
    lines = ["📋 *Aro Bot Commands*\n", "*Keywords*"]
    for kw, desc in BUILT_IN.items():
        lines.append(f"  _{kw}_ — {desc}")
    active = {k: v for k, v in shortcuts.items() if v}
    if active:
        lines.append("\n*Shortcuts*")
        for num, act in active.items():
            lines.append(f"  _{num}_ → {BUILT_IN.get(act, act)}")
    return "\n".join(lines)


def _format_reminder_msg(event: dict, threshold_h: int) -> str:
    name    = event.get("name", "Unknown")
    course  = event.get("course_name", "")
    due_str = datetime.fromtimestamp(event["due_date"]).strftime("%A, %d %b at %I:%M %p")
    if threshold_h >= 48:
        urgency = f"{threshold_h // 24} days"
    elif threshold_h == 24:
        urgency = "1 day"
    elif threshold_h == 1:
        urgency = "1 hour"
    else:
        urgency = f"{threshold_h} hours"
    lines = [f"⏰ *Deadline in {urgency}*", "", f"*{name}*"]
    if course:
        lines.append(f"_{course}_")
    lines += ["", f"📅 {due_str}"]
    return "\n".join(lines)


# ── Proactive reminders loop ──────────────────────────────────────────────────

async def _check_and_send_reminders():
    cfg = await db.get_bot_config()
    if not cfg.get("enabled"):
        return
    rem = cfg.get("reminders", {})
    if not rem.get("enabled"):
        return

    thresholds: list = rem.get("thresholds", [24, 3])
    watched:    list = cfg.get("watched_jids", [])
    if not watched or not thresholds:
        return

    hour        = datetime.now().hour
    quiet_start = int(rem.get("quiet_start", 22))
    quiet_end   = int(rem.get("quiet_end",   8))
    in_quiet = (hour >= quiet_start or hour < quiet_end) if quiet_start > quiet_end \
               else (quiet_start <= hour < quiet_end)
    if in_quiet:
        return

    now    = time.time()
    events = await db.get_ulearn_events()

    for th in thresholds:
        window_end   = now + th * 3600
        window_start = now + max(0, th * 3600 - 90)
        for ev in events:
            due = ev.get("due_date", 0)
            if not (window_start <= due <= window_end):
                continue
            if await db.check_reminder_sent(ev["event_id"], th):
                continue
            msg = _format_reminder_msg(ev, th)
            for jid in watched:
                try:
                    async with httpx.AsyncClient(timeout=10) as client:
                        await client.post(f"{WA_SERVICE_URL}/send",
                                          json={"phone": jid, "message": msg})
                    print(f"[Reminder] Sent '{ev['name']}' ({th}h) → {jid}")
                except Exception as e:
                    print(f"[Reminder] Send failed → {jid}: {e}")
            await db.mark_reminder_sent(ev["event_id"], th)

    await db.clear_old_reminder_logs()

    pending = await db.get_pending_user_reminders()
    for r in pending:
        msg = "⏰ *Reminder*" + (f"\n\n{r['message']}" if r["message"] else "!")
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(f"{WA_SERVICE_URL}/send",
                                  json={"phone": r["chat_jid"], "message": msg})
            print(f"[Reminder] User reminder #{r['id']} fired → {r['chat_jid']}")
        except Exception as e:
            print(f"[Reminder] User reminder failed → {r['chat_jid']}: {e}")
        await db.mark_user_reminder_sent(r["id"])


async def _reminder_loop():
    await asyncio.sleep(60)
    while True:
        try:
            await _check_and_send_reminders()
        except Exception as e:
            print(f"[Reminder] Loop error: {e}")
        await asyncio.sleep(60)


# ── Bot handle ────────────────────────────────────────────────────────────────

class BotHandleIn(BaseModel):
    chat_jid:      str
    text:          str
    raw_text:      str  = ""
    mentioned_bot: bool = False


_pending_names: set = set()


@app.post("/api/whatsapp/bot/handle")
async def bot_handle(body: BotHandleIn):
    cfg = await db.get_bot_config()
    if not cfg.get("enabled"):
        return {"reply": None, "reason": "bot_disabled"}

    watched = cfg.get("watched_jids", [])
    if not _jid_matches(body.chat_jid, watched):
        return {"reply": None, "reason": f"not_watched ({body.chat_jid!r} vs {watched})"}

    if _jid_domain(body.chat_jid) == "g.us" and cfg.get("mention_only", True) and not body.mentioned_bot:
        return {"reply": None, "reason": "mention_required"}

    cmd       = body.text.strip().lower()
    shortcuts = cfg.get("shortcuts", {})
    action    = shortcuts.get(cmd, cmd)

    _KNOWN_CMDS = {"events", "today", "tomorrow", "week", "overdue", "help", "ping", "remind", "myname"}
    is_command  = (action.split()[0] in _KNOWN_CMDS) or (cmd in shortcuts)

    jid_key    = _jid_name_key(body.chat_jid)
    known_name = await db.get_user_name(jid_key)

    if jid_key in _pending_names and not is_command:
        name = (body.raw_text or body.text).strip()
        if name == name.lower():
            name = name.title()
        await db.save_user_name(jid_key, name)
        _pending_names.discard(jid_key)
        return {"reply": f"Got it! I'll call you *{name}* from now on 👋"}

    if known_name is None and not is_command:
        _pending_names.add(jid_key)
        return {"reply": "Hey! 👋 I don't think we've met yet.\nWhat should I call you?"}

    if action == "events":
        events = await db.get_ulearn_events()
        if not events:
            return {"reply": "No upcoming events 📭"}
        return {"reply": _format_wa_events(events)}

    if action == "today":
        return {"reply": await _format_today_schedule()}

    if action == "tomorrow":
        return {"reply": await _format_tomorrow_schedule()}

    if action == "week":
        return {"reply": await _format_week_schedule()}

    if action == "overdue":
        return {"reply": await _format_overdue()}

    if action in ("help", "menu"):
        return {"reply": _build_help(shortcuts)}

    if action in ("ping", "status"):
        greeting = f"Hey {known_name}! " if known_name else ""
        return {"reply": f"{greeting}✅ Aro bot is running"}

    if action.startswith("remind"):
        parts = action.split(None, 2)
        if len(parts) < 2 or not parts[1].isdigit():
            return {"reply": "Usage: *remind <minutes> [message]*\nExample: remind 30 study chapter 4\nMinimum: 1 minute"}
        minutes = int(parts[1])
        if minutes < 1:
            return {"reply": "⚠️ Minimum reminder time is *1 minute*"}
        note   = parts[2].strip() if len(parts) > 2 else ""
        due_at = int(time.time()) + minutes * 60
        due_str = datetime.fromtimestamp(due_at).strftime("%I:%M %p")
        await db.create_user_reminder(body.chat_jid, note, due_at)
        label = f" _{note}_" if note else ""
        return {"reply": f"✅ Reminder set for *{due_str}* (in {minutes} min){label}"}

    if action.startswith("myname"):
        parts = action.split(None, 1)
        if len(parts) < 2 or not parts[1].strip():
            current = known_name or "unknown"
            return {"reply": f"Your current name is *{current}*\nTo change it: *myname YourNewName*"}
        new_name = (body.raw_text or body.text).split(None, 1)[-1].strip()
        if new_name.lower() == new_name:
            new_name = new_name.title()
        await db.save_user_name(jid_key, new_name)
        return {"reply": f"Done! I'll call you *{new_name}* from now on ✅"}

    return {"reply": None, "reason": f"unknown_command ({cmd!r})"}
