FROM python:3.12-slim

# Install Node.js 20
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && \
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && \
    apt-get install -y --no-install-recommends nodejs && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Python deps
COPY bot-service/requirements.txt /app/bot-service/requirements.txt
RUN pip install --no-cache-dir -r /app/bot-service/requirements.txt

# Node deps (production only)
COPY whatsapp-service/package*.json /app/whatsapp-service/
RUN cd /app/whatsapp-service && npm ci --omit=dev

# Source
COPY bot-service/   /app/bot-service/
COPY whatsapp-service/ /app/whatsapp-service/

RUN mkdir -p /data

COPY start.sh /app/start.sh
RUN chmod +x /app/start.sh

ENV DATA_DIR=/data
ENV WA_SERVICE_URL=http://127.0.0.1:3001
ENV PYTHON_SERVICE_URL=http://127.0.0.1:8001
ENV PORT=8001

EXPOSE 8001

CMD ["/app/start.sh"]
