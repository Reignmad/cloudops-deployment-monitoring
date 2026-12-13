# CloudOps Deployment & Monitoring Platform

A containerized full-stack web application and observability platform deployed on an Oracle Cloud Infrastructure (OCI) Ubuntu VM using Docker Compose, Nginx, Prometheus, Grafana, and an automated GitHub Actions CI/CD pipeline.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Repository Structure](#2-repository-structure)
3. [Service Stack & Networking](#3-service-stack--networking)
4. [CI/CD Pipeline (GitHub Actions + GHCR)](#4-cicd-pipeline-github-actions--ghcr)
5. [Local & Server Setup](#5-local--server-setup)
6. [Endpoints & Observability](#6-endpoints--observability)
7. [Troubleshooting & Lessons Learned](#7-troubleshooting--lessons-learned)

---

## 1. Architecture Overview

![CloudOps CI/CD & OCI Monitoring Architecture](./docs/ci_cd_oci_monitoring_architecture.svg)

### Key Components
* **Application (`cloudops-app`):** Node.js production service exposing health and status APIs on internal port `3000`.
* **Reverse Proxy (`cloudops-nginx`):** Nginx (`1.27-alpine`) handling external HTTP traffic on port `80` and routing requests to the app container.
* **Metrics Collection (`cloudops-prometheus` & `cloudops-node-exporter`):** Prometheus (`v2.55.1`) scraping application and Linux host metrics via Node Exporter (`v1.8.2`).
* **Visualization (`cloudops-grafana`):** Grafana (`11.3.1`) pre-provisioned with Prometheus datasources for real-time dashboards.
* **Automation:** GitHub Actions builds container images from `./app/Dockerfile`, publishes them to GitHub Container Registry (GHCR), and deploys updates over SSH to the OCI VM.

---

## 2. Repository Structure

```text
cloudops-platform/
├── .github/
│   └── workflows/
│       └── deploy.yml                  # CI/CD pipeline (build, push to GHCR, SSH deploy)
├── app/
│   ├── Dockerfile                      # Production container build instructions
│   ├── package.json                    # Application dependencies & metadata
│   └── ...                             # Application source code
├── grafana/
│   └── provisioning/
│       └── datasources/                # Pre-configured Prometheus datasource definitions
├── nginx/
│   └── nginx.conf                      # Reverse proxy routing rules
├── prometheus/
│   └── prometheus.yml                  # Scrape targets and intervals
├── docker-compose.yml                  # Multi-container orchestration & bridge network
└── README.md                           # Project wiki & operational documentation
```

---

## 3. Service Stack & Networking

All services run on an isolated Docker bridge network (`cloudops-net`) with persistent named volumes (`prometheus-data`, `grafana-data`) and `unless-stopped` restart policies.

| Service | Container Name | Image | Internal Port | Exposed Host Port | Role |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **App** | `cloudops-app` | `ghcr.io/<owner>/cloudops-platform-app:latest` | `3000` | — | Core Node.js API service (with healthcheck) |
| **Nginx** | `cloudops-nginx` | `nginx:1.27-alpine` | `80` | `80` | Public reverse proxy & ingress entry point |
| **Prometheus** | `cloudops-prometheus` | `prom/prometheus:v2.55.1` | `9090` | `9090` | Time-series metrics collection & storage |
| **Grafana** | `cloudops-grafana` | `grafana/grafana:11.3.1` | `3000` | `3001` | Observability dashboards & visualization |
| **Node Exporter** | `cloudops-node-exporter` | `prom/node-exporter:v1.8.2` | `9100` | — | Host OS CPU, memory, disk, and network metrics |

---

## 4. CI/CD Pipeline (GitHub Actions + GHCR)

The workflow in `.github/workflows/deploy.yml` triggers automatically on every push to `main` as well as manual `workflow_dispatch` runs.

### Stage 1: `build-and-push`
1. Checks out the repository via `actions/checkout@v4`.
2. Authenticates to `ghcr.io` using `docker/login-action@v3` and the built-in `GITHUB_TOKEN`.
3. Builds the image using `docker/build-push-action@v6` with `context: ./app` and `file: ./app/Dockerfile`.
4. Pushes two tags to GHCR: `:latest` and `:${{ github.sha }}`.

### Stage 2: `deploy-to-oci`
1. Runs only after `build-and-push` succeeds (`needs: build-and-push`).
2. Connects to the OCI Ubuntu VM via `appleboy/ssh-action@v1.2.0` using repository secrets.
3. Syncs the VM's working tree to `origin/main` (`git fetch` + `git reset --hard origin/main`).
4. Logs in to GHCR, pulls the latest images, restarts services cleanly (`docker compose up -d --remove-orphans`), and prunes dangling images (`docker image prune -f`).

### Required GitHub Repository Secrets
| Secret Name | Purpose |
| :--- | :--- |
| `OCI_HOST` | Public IP address or hostname of the target OCI Ubuntu VM |
| `OCI_USER` | SSH login user on the OCI instance |
| `OCI_SSH_PRIVATE_KEY` | Private SSH key authorized on the OCI instance |
| `GHCR_PAT` | Personal Access Token (`read:packages`) used by the VM to pull from GHCR |

---

## 5. Local & Server Setup

### Prerequisites
* Ubuntu Server (22.04 / 24.04) with Docker Engine and Docker Compose plugin installed
* Cloud firewall / Security List ingress rules allowing TCP traffic on ports `22` (SSH), `80` (HTTP), `3001` (Grafana), and `9090` (Prometheus)
* Host-level firewall (`iptables` / `ufw`) configured to permit traffic on those ports

### Manual Deployment / Recovery on the VM
```bash
cd ~/cloudops-platform
git pull origin main
APP_IMAGE=ghcr.io/<owner>/cloudops-platform-app:latest docker compose pull
APP_IMAGE=ghcr.io/<owner>/cloudops-platform-app:latest docker compose up -d --remove-orphans
docker compose ps
```

---

## 6. Endpoints & Observability

| Endpoint / UI | Port | Description |
| :--- | :---: | :--- |
| `http://<VM_HOST>/health` | `80` | Liveness health check returning `200 OK` |
| `http://<VM_HOST>/api/status` | `80` | Application runtime & version status JSON (`200 OK`) |
| `http://<VM_HOST>:9090/targets` | `9090` | Prometheus scrape target status (`app`, `node-exporter`, `prometheus`) |
| `http://<VM_HOST>:3001` | `3001` | Grafana web UI (change default credentials after initial login) |

---

## 7. Troubleshooting & Lessons Learned

* **Lowercase Registry Naming Constraint:** Docker and GHCR strictly require lowercase repository names. Because GitHub usernames can contain uppercase letters, image references in the workflow are normalized to lowercase (`tr '[:upper:]' '[:lower:]'`) before building or pulling.
* **Subdirectory Build Context:** Because the application `Dockerfile` resides in `./app/Dockerfile` rather than the repository root, `docker/build-push-action` must explicitly specify `context: ./app` and `file: ./app/Dockerfile`.
* **OCI Firewall Layers:** Oracle Cloud instances enforce traffic filtering at both the Virtual Cloud Network (VCN) Subnet Security List and the Ubuntu host `iptables` level; both must allow ingress on ports `80`, `3001`, and `9090`.
