FROM python:3.12.8-slim-bookworm
ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1
WORKDIR /srv/conversation-motion-gateway
COPY requirements.txt app.py /srv/conversation-motion-gateway/
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8082
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8082"]
