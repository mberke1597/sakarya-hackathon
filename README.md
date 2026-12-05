# Nose Studio (Sakarya hackathon)

3-5 phone photos (and/or a short video) in, a textured 3D head with nose-editing tools out.

| Part | Folder | Docs |
|---|---|---|
| Frontend (React 19 + Vite + three.js) | `frontend/` | [frontend/README.md](frontend/README.md) |
| Backend (FastAPI + Pixel3DMM + FLAME, NVIDIA GPU) | `backend/` | [backend/README_API.md](backend/README_API.md) |
| API contract | `docs/spec.md` | |

## Quick start
- **With Docker (recommended):** [DOCKER.md](DOCKER.md), one `docker compose up --build`, no conda or WSL setup.
- Native WSL setup: [backend/SETUP.md](backend/SETUP.md).

Either way you need your own FLAME account (license): https://flame.is.tue.mpg.de

## Setup
Docker (recommended): see [DOCKER.md](DOCKER.md). Native WSL without Docker: see [backend/SETUP.md](backend/SETUP.md).
