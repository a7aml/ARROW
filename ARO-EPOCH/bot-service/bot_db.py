"""
bot_db.py — DB layer for the standalone Aro bot service.
All state lives under DATA_DIR (env var, default /data).
"""
import aiosqlite
import json
import os
import time
from pathlib import Path

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
_DB      = str(DATA_DIR / "bot.db")


def _state(filename: str) -> str:
    return str(DATA_DIR / filename)


async def init_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    async with aiosqlite.connect(_DB) as db:
        await db.execute("PRAGMA journal_mode=WAL")
        await db.execute("PRAGMA busy_timeout=3000")
        await db.executescript("""
            CREATE TABLE IF NOT EXISTS ulearn_events (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id    TEXT    UNIQUE NOT NULL,
                name        TEXT    NOT NULL,
                course_name TEXT    DEFAULT '',
                course_id   INTEGER DEFAULT 0,
                due_date    INTEGER DEFAULT 0,
                url         TEXT    DEFAULT '',
                event_type  TEXT    DEFAULT '',
                fetched_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS student_courses (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                course_code TEXT    NOT NULL DEFAULT '',
                day         TEXT    NOT NULL,
                time_slot   TEXT    NOT NULL,
                lines       TEXT    NOT NULL,
                created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS reminder_log (
                event_id    TEXT    NOT NULL,
                threshold_h INTEGER NOT NULL,
                sent_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (event_id, threshold_h)
            );
            CREATE TABLE IF NOT EXISTS user_reminders (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                chat_jid   TEXT    NOT NULL,
                message    TEXT    NOT NULL DEFAULT '',
                due_at     INTEGER NOT NULL,
                sent       INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        await db.commit()


# ── uLearn events ──────────────────────────────────────────────────────────────

async def get_ulearn_events() -> list:
    async with aiosqlite.connect(_DB) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT * FROM ulearn_events WHERE due_date >= ? ORDER BY due_date",
            (int(time.time()),)
        )
        return [dict(r) for r in await cur.fetchall()]


async def get_overdue_events() -> list:
    async with aiosqlite.connect(_DB) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT * FROM ulearn_events WHERE due_date > 0 AND due_date < ? ORDER BY due_date DESC",
            (int(time.time()),)
        )
        return [dict(r) for r in await cur.fetchall()]


async def upsert_ulearn_events(events: list):
    async with aiosqlite.connect(_DB) as db:
        for e in events:
            await db.execute("""
                INSERT INTO ulearn_events (event_id, name, course_name, course_id, due_date, url, event_type)
                VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(event_id) DO UPDATE SET
                    name=excluded.name, course_name=excluded.course_name,
                    due_date=excluded.due_date, url=excluded.url,
                    event_type=excluded.event_type, fetched_at=CURRENT_TIMESTAMP
            """, (e["event_id"], e["name"], e.get("course_name", ""),
                  e.get("course_id", 0), e.get("due_date", 0),
                  e.get("url", ""), e.get("event_type", "")))
        await db.commit()


# ── Student courses ────────────────────────────────────────────────────────────

async def get_student_courses() -> list:
    async with aiosqlite.connect(_DB) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT id, course_code, day, time_slot, lines, created_at "
            "FROM student_courses ORDER BY created_at"
        )
        rows = await cur.fetchall()
    return [
        {"id": r["id"], "course_code": r["course_code"], "day": r["day"],
         "time_slot": r["time_slot"], "lines": json.loads(r["lines"]),
         "created_at": r["created_at"]}
        for r in rows
    ]


async def add_student_courses(courses: list):
    async with aiosqlite.connect(_DB) as db:
        for c in courses:
            cur = await db.execute(
                "SELECT id FROM student_courses WHERE course_code=? AND day=? AND time_slot=?",
                (c.get("course_code", ""), c["day"], c["time_slot"]),
            )
            if await cur.fetchone() is None:
                await db.execute(
                    "INSERT INTO student_courses (course_code, day, time_slot, lines) VALUES (?,?,?,?)",
                    (c.get("course_code", ""), c["day"], c["time_slot"], json.dumps(c.get("lines", []))),
                )
        await db.commit()


async def delete_student_course(course_id: int):
    async with aiosqlite.connect(_DB) as db:
        await db.execute("DELETE FROM student_courses WHERE id=?", (course_id,))
        await db.commit()


async def clear_student_courses():
    async with aiosqlite.connect(_DB) as db:
        await db.execute("DELETE FROM student_courses")
        await db.commit()


# ── Reminder log ───────────────────────────────────────────────────────────────

async def check_reminder_sent(event_id: str, threshold_h: int) -> bool:
    async with aiosqlite.connect(_DB) as db:
        cur = await db.execute(
            "SELECT 1 FROM reminder_log WHERE event_id=? AND threshold_h=?",
            (event_id, threshold_h)
        )
        return await cur.fetchone() is not None


async def mark_reminder_sent(event_id: str, threshold_h: int):
    async with aiosqlite.connect(_DB) as db:
        await db.execute(
            "INSERT OR IGNORE INTO reminder_log (event_id, threshold_h) VALUES (?,?)",
            (event_id, threshold_h)
        )
        await db.commit()


async def clear_old_reminder_logs():
    async with aiosqlite.connect(_DB) as db:
        await db.execute(
            "DELETE FROM reminder_log WHERE event_id NOT IN "
            "(SELECT event_id FROM ulearn_events)"
        )
        await db.commit()


# ── User reminders ─────────────────────────────────────────────────────────────

async def create_user_reminder(chat_jid: str, message: str, due_at: int) -> int:
    async with aiosqlite.connect(_DB) as db:
        cur = await db.execute(
            "INSERT INTO user_reminders (chat_jid, message, due_at) VALUES (?,?,?)",
            (chat_jid, message, due_at)
        )
        await db.commit()
        return cur.lastrowid


async def get_pending_user_reminders() -> list:
    async with aiosqlite.connect(_DB) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT * FROM user_reminders WHERE sent=0 AND due_at <= ?",
            (int(time.time()),)
        )
        return [dict(r) for r in await cur.fetchall()]


async def mark_user_reminder_sent(reminder_id: int):
    async with aiosqlite.connect(_DB) as db:
        await db.execute("UPDATE user_reminders SET sent=1 WHERE id=?", (reminder_id,))
        await db.commit()


# ── WhatsApp contacts (whatsapp.json) ──────────────────────────────────────────

async def get_whatsapp_settings() -> dict:
    p = _state("whatsapp.json")
    if os.path.exists(p):
        with open(p) as f:
            return json.load(f)
    return {"contacts": [], "active_id": ""}


async def save_whatsapp_settings(cfg: dict):
    with open(_state("whatsapp.json"), "w") as f:
        json.dump(cfg, f, indent=2)


# ── Bot config (bot_config.json) ───────────────────────────────────────────────

_BOT_CONFIG_DEFAULTS = {
    "enabled":      False,
    "watched_jids": [],
    "mention_only": True,
    "shortcuts":    {"1": "events", "2": "today", "3": ""},
    "reminders": {
        "enabled":     False,
        "thresholds":  [24, 3],
        "quiet_start": 22,
        "quiet_end":   8,
    },
}


async def get_bot_config() -> dict:
    p = _state("bot_config.json")
    defaults = json.loads(json.dumps(_BOT_CONFIG_DEFAULTS))
    if os.path.exists(p):
        saved = json.load(open(p))
        defaults.update(saved)
        merged_rem = dict(_BOT_CONFIG_DEFAULTS["reminders"])
        merged_rem.update(saved.get("reminders", {}))
        defaults["reminders"] = merged_rem
    return defaults


async def save_bot_config(cfg: dict):
    with open(_state("bot_config.json"), "w") as f:
        json.dump(cfg, f, indent=2)


# ── User names (user_names.json) ───────────────────────────────────────────────

async def get_user_name(jid_key: str) -> "str | None":
    p = _state("user_names.json")
    if not os.path.exists(p):
        return None
    with open(p) as f:
        return json.load(f).get(jid_key)


async def save_user_name(jid_key: str, name: str):
    p = _state("user_names.json")
    names = {}
    if os.path.exists(p):
        with open(p) as f:
            names = json.load(f)
    names[jid_key] = name
    with open(p, "w") as f:
        json.dump(names, f, indent=2)
