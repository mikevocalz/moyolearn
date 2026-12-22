FROM python:3.12.8-slim-bookworm
ENV PYTHONUNBUFFERED=1
ENV PIP_NO_CACHE_DIR=1
WORKDIR /srv/gnm-retarget-worker
COPY requirements.txt app.py retarget_streamtalk_to_gnm.py /srv/gnm-retarget-worker/
RUN pip install --no-cache-dir -r requirements.txt
EXPOSE 8081
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8081"]
