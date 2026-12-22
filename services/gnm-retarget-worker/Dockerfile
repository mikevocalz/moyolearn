# GNM Shape is a separate Python 3.12+ environment from StreamTalk's Py3.9/CUDA worker.
FROM python:3.12.8-slim-bookworm

ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1
ARG GNM_COMMIT=69a73d4e70c0daacdb2af9e71cc8e52260868781

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN git clone https://github.com/google/GNM.git /opt/GNM \
    && git -C /opt/GNM checkout --detach "$GNM_COMMIT" \
    && test "$(git -C /opt/GNM rev-parse HEAD)" = "$GNM_COMMIT"

RUN pip install --no-cache-dir -e /opt/GNM

WORKDIR /srv/gnm-retarget-worker
COPY requirements.txt app.py retarget_streamtalk_to_gnm.py /srv/gnm-retarget-worker/
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8081
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8081"]
