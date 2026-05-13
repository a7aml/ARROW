#!/bin/sh
set -e

mkdir -p "${DATA_DIR:-/data}/wa-auth"

echo "[start] Launching Baileys (Node.js)..."
node /app/whatsapp-service/server.js &
NODE_PID=$!

# Wait up to 15s for Baileys to be ready
i=0
until curl -sf http://127.0.0.1:3001/status > /dev/null 2>&1 || [ $i -ge 15 ]; do
    sleep 1
    i=$((i + 1))
done
echo "[start] Baileys ready (${i}s)"

echo "[start] Launching bot service (Python)..."
exec uvicorn bot_service:app \
    --host 0.0.0.0 \
    --port "${PORT:-8001}" \
    --app-dir /app/bot-service \
    --workers 1
