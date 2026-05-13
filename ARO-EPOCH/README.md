# ARO-EPOCH

Clean export containing only the Aro browser extension and bot services.

## Contents

- `vault-extension/` - Chrome/Chromium extension files.
- `bot-service/` - FastAPI WhatsApp bot API for Railway/local bot runtime.
- `whatsapp-service/` - Node.js Baileys WhatsApp bridge.
- `Dockerfile`, `start.sh`, `railway.toml` - Railway/container deployment files for the bot services.
- `.env.example` - example bot environment variables.

## Excluded On Purpose

- Desktop app shell files such as `app.py`, `api.py`, `pill_widget.py`.
- The `backend/` desktop database/watch/workspace modules.
- Frontend React app files.
- WhatsApp session credentials from `whatsapp-service/auth_info/`.
- Python bytecode, local virtual environments, runtime databases, and partial downloads.

