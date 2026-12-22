# Research-only GPU service. SMPL-X and BEAT2 assets are mounted at runtime;
# they are deliberately not downloaded or copied into this image.
FROM nvidia/cuda:11.8.0-cudnn8-runtime-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive
ENV CONDA_DIR=/opt/conda
ENV PATH=/opt/conda/bin:$PATH
ENV PYTHONUNBUFFERED=1
ARG STREAMTALK_COMMIT=eab85b9defa3dd18697de76198c996c7ac0f4d45

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git ffmpeg bzip2 libglib2.0-0 libsm6 libxext6 libxrender1 \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSLo /tmp/miniconda.sh \
    https://repo.anaconda.com/miniconda/Miniconda3-py39_23.11.0-2-Linux-x86_64.sh \
    && bash /tmp/miniconda.sh -b -p /opt/conda \
    && rm /tmp/miniconda.sh

RUN git clone https://github.com/Xiangyue-Zhang/StreamTalk.git /opt/StreamTalk \
    && git -C /opt/StreamTalk checkout --detach "$STREAMTALK_COMMIT" \
    && test "$(git -C /opt/StreamTalk rev-parse HEAD)" = "$STREAMTALK_COMMIT"

RUN conda env create -f /opt/StreamTalk/environment.yml \
    && conda run -n pytorch20 pip install --no-cache-dir \
       transformers==4.38.2 librosa==0.10.2.post1 smplx==0.1.28 \
       einops==0.7.0 fastapi==0.115.6 uvicorn[standard]==0.34.0 \
       python-multipart==0.0.20

WORKDIR /srv/streamtalk-worker
COPY worker.py /srv/streamtalk-worker/worker.py
ENV STREAMTALK_ROOT=/opt/StreamTalk
ENV STREAMTALK_PYTHON=/opt/conda/envs/pytorch20/bin/python
EXPOSE 8080
CMD ["/opt/conda/envs/pytorch20/bin/uvicorn", "worker:app", "--host", "0.0.0.0", "--port", "8080"]
