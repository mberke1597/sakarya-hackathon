# Backend image: FastAPI + Pixel3DMM + FLAME tracker (CUDA 11.8, Python 3.9, torch 2.7.1+cu118).
# Build context: backend/   (docker compose does this; see ../DOCKER.md)
#
# NOT in this image (license / size): FLAME model files (mounted from ./flame), the Pixel3DMM and PIPNet
# weights (volume p3dmm_weights, downloaded by the entrypoint on first start), runtime caches (volume p3dmm_cache).
# Do not push this image to a public registry with FLAME files added to it.
FROM nvidia/cuda:11.8.0-cudnn8-devel-ubuntu22.04

# GPU architectures to compile PyTorch3D for (and the default for the nvdiffrast runtime JIT).
# 7.5 = RTX 20xx/T4, 8.0 = A100, 8.6 = RTX 30xx, 8.9 = RTX 40xx. Fewer archs = faster build.
ARG TORCH_CUDA_ARCH_LIST="7.5;8.0;8.6;8.9"
ARG MAX_JOBS=4

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 LC_ALL=C.UTF-8 \
    CONDA_DIR=/opt/conda \
    CUDA_HOME=/usr/local/cuda \
    TORCH_CUDA_ARCH_LIST=${TORCH_CUDA_ARCH_LIST} \
    MAX_JOBS=${MAX_JOBS} \
    PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONUNBUFFERED=1
ENV PATH=/opt/conda/envs/p3dmm/bin:/opt/conda/bin:$PATH

RUN apt-get update && apt-get install -y --no-install-recommends \
        git wget curl ca-certificates unzip bzip2 build-essential ninja-build ffmpeg \
        libgl1 libegl1 libglib2.0-0 libsm6 libxext6 libxrender1 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Miniforge + Python 3.9 env "p3dmm" (same name as the native WSL setup)
RUN curl -fsSL -o /tmp/miniforge.sh https://github.com/conda-forge/miniforge/releases/latest/download/Miniforge3-Linux-x86_64.sh \
    && bash /tmp/miniforge.sh -b -p $CONDA_DIR && rm /tmp/miniforge.sh \
    && conda create -y -n p3dmm -c conda-forge python=3.9 pip \
    && conda clean -afy

# torch first, from the cu118 index
RUN pip install torch==2.7.1+cu118 torchvision==0.22.1+cu118 --index-url https://download.pytorch.org/whl/cu118

# pinned pip layer (numpy==1.23.0, chumpy==0.70, mediapipe==0.10.15, fastapi, uvicorn, gdown, ...)
COPY requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt \
    && python -c "import numpy, torch; assert numpy.__version__ == '1.23.0', numpy.__version__; assert torch.__version__ == '2.7.1+cu118'"

# PyTorch3D from source (the slow step: 15-40 min depending on MAX_JOBS and the arch list). No GPU needed to build.
RUN pip install wheel \
    && FORCE_CUDA=1 pip install --no-build-isolation \
        "git+https://github.com/facebookresearch/pytorch3d.git@75ebeeaea0908c5527e7b1e305fbc7681382db47"

# nvdiffrast (its CUDA plugin is JIT-compiled at first use; cached in the p3dmm_cache volume)
RUN pip install --no-build-isolation "git+https://github.com/NVlabs/nvdiffrast.git@253ac4fcea7de5f396371124af597e6cc957bfae"

# Pixel3DMM and its preprocessing sub-repos, pinned. The code hard-codes ~/pixel3dmm, so HOME=/root.
ENV HOME=/root
ARG P3DMM=/root/pixel3dmm
ARG PRE=/root/pixel3dmm/src/pixel3dmm/preprocessing
COPY patches/ /tmp/patches/
RUN set -eux; \
    clone() { git clone --quiet "$1" "$3" && git -C "$3" -c advice.detachedHead=false checkout --quiet "$2"; }; \
    clone https://github.com/SimonGiebenhain/pixel3dmm.git fcd1fa973c7715b02a8948dfc679dff53cf85924 $P3DMM; \
    clone https://github.com/Zielon/MICA.git            af22e7a5810d474bc28a1433db533723d6bd2b07 $PRE/MICA; \
    clone https://github.com/jhb86253817/PIPNet.git     b9eab58816437403a34aa5bc3adeafe5081fd36b $PRE/PIPNet; \
    clone https://github.com/FacePerceiver/facer.git    ddd35c76ff840174b8a5403ad1c1255e37b8782b $PRE/facer; \
    git -C $P3DMM apply /tmp/patches/pixel3dmm_tracker_compile.patch; \
    grep -q P3DMM_COMPILE $P3DMM/src/pixel3dmm/tracking/tracker.py; \
    cp $PRE/replacement_code/farl.py $PRE/facer/facer/face_parsing/farl.py; \
    cp $PRE/replacement_code/facer_transform.py $PRE/facer/facer/transform.py; \
    pip install --no-deps --no-build-isolation -e $PRE/facer; \
    pip install --no-deps --no-build-isolation -e $P3DMM; \
    cd $PRE/PIPNet/FaceBoxesV2/utils && bash make.sh; \
    ls $PRE/PIPNet/FaceBoxesV2/utils/nms/cpu_nms*.so; \
    # FLAME: MICA's repo ships only the public helper files (head_template.obj, landmark_embedding.npy,
    # FLAME_masks). Keep them aside; the licensed model .pkl files are linked in from /flame at runtime.
    mkdir -p /opt/mica_flame_public; \
    mv $PRE/MICA/data/FLAME2020 /opt/mica_flame_public/FLAME2020; \
    mkdir -p $PRE/MICA/data/FLAME2020 $PRE/MICA/data/FLAME2023; \
    # weights live on a volume (/weights), not in the image
    rm -rf $P3DMM/pretrained_weights $PRE/PIPNet/snapshots; \
    ln -s /weights/pretrained_weights $P3DMM/pretrained_weights; \
    ln -s /weights/pipnet_snapshots $PRE/PIPNet/snapshots; \
    rm -rf /root/.cache/pip

# pixel3dmm config (read from ~/.config/pixel3dmm/.env); data dirs are on the p3dmm_data volume
RUN mkdir -p /root/.config/pixel3dmm && printf '%s\n' \
      'PIXEL3DMM_CODE_BASE="/root/pixel3dmm/"' \
      'PIXEL3DMM_PREPROCESSED_DATA="/data/preprocessed/"' \
      'PIXEL3DMM_TRACKING_OUTPUT="/data/tracking/"' > /root/.config/pixel3dmm/.env

ENV TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1 \
    WANDB_MODE=disabled \
    P3DMM_COMPILE=1 \
    PYTHONPATH=/root/pixel3dmm/src/pixel3dmm/preprocessing/PIPNet/FaceBoxesV2 \
    FACE_LANDMARKER_TASK=/weights/face_landmarker.task \
    JOBS_DIR=/data/jobs \
    TMPDIR=/data/tmp \
    TORCH_HOME=/root/.cache/torch \
    HF_HOME=/root/.cache/huggingface \
    TORCH_EXTENSIONS_DIR=/root/.cache/torch_extensions \
    TRITON_CACHE_DIR=/root/.cache/triton \
    TORCHINDUCTOR_CACHE_DIR=/root/.cache/torchinductor \
    MPLCONFIGDIR=/root/.cache/matplotlib

# backend code last (changes most often)
COPY . /app/backend
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh && chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /app/backend/assets

VOLUME ["/weights", "/data", "/root/.cache"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=10s --start-period=15m --retries=3 \
    CMD curl -fsS http://localhost:8000/health | grep -Eq '"ready": ?true' || exit 1
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["serve"]
