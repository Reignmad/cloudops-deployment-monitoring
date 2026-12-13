# CloudOps Deployment & Monitoring Platform

A containerized full-stack web application and observability platform deployed on an Oracle Cloud Infrastructure (OCI) Ubuntu VM using Docker Compose, Nginx, Prometheus, Grafana, Prometheus Node Exporter, and an automated GitHub Actions CI/CD pipeline.

![CloudOps CI/CD & OCI Monitoring Architecture](./docs/ci_cd_oci_monitoring_architecture.svg)

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Repository Structure](#2-repository-structure)
3. [Service Stack & Networking](#3-service-stack--networking)
4. [Application Interfaces](#4-application-interfaces)
5. [CI/CD Pipeline](#5-cicd-pipeline-github-actions--ghcr)
6. [Local and OCI Setup](#6-local-and-oci-setup)
7. [Endpoints and Observability](#7-endpoints-and-observability)
8. [Troubleshooting](#8-troubleshooting)

## 1. Architecture Overview

The platform uses a private Docker bridge network for service-to-service communication. Nginx is the public HTTP entry point and proxies requests to the Node.js application. Prometheus scrapes application metrics and host metrics, while Grafana provides dashboards backed by the provisioned Prometheus datasource.

### Key Components

- **Application (`cloudops-app`):** Node.js 22 Express service exposing an operational status API, deployment task CRUD API, load simulation endpoint, and Prometheus metrics on port `3000`.
- **Reverse Proxy (`cloudops-nginx`):** Nginx `1.27-alpine` on host port `80`, routing public traffic to the application.
- **Metrics Collection:** Prometheus `v2.55.1` scrapes application metrics every `15s` and Node Exporter `v1.8.2` metrics for host CPU, memory, disk, and network data.
- **Visualization (`cloudops-grafana`):** Grafana `11.3.1` on host port `3001`, with a default Prometheus datasource at `http://prometheus:9090`.
- **Automation:** GitHub Actions builds `./app/Dockerfile`, publishes SHA-tagged and `latest` images to GHCR, and deploys the stack over SSH to the OCI VM.

## 2. Repository Structure

```text
cloudops-deployment-monitoring/
├── .github/workflows/deploy.yml
├── app/
│   ├── Dockerfile
│   ├── package.json
│   ├── package-lock.json
│   ├── server.js
│   └── public/
├── docs/
│   └── ci_cd_oci_monitoring_architecture.svg
├── grafana/provisioning/datasources/
│   └── prometheus.yml
├── nginx/nginx.conf
├── prometheus/prometheus.yml
├── docker-compose.yml
└── README.md
```

## 3. Service Stack & Networking

All services run on an isolated Docker bridge network named `cloudops-net`. Prometheus and Grafana persist data in named volumes, and every service uses the `unless-stopped` restart policy.

| Service | Container | Image | Internal port | Host port | Role |
| :--- | :--- | :--- | ---: | ---: | :--- |
| App | `cloudops-app` | GHCR application image | `3000` | — | Express API, static UI, and Prometheus metrics |
| Nginx | `cloudops-nginx` | `nginx:1.27-alpine` | `80` | `80` | Public reverse proxy and ingress |
| Prometheus | `cloudops-prometheus` | `prom/prometheus:v2.55.1` | `9090` | `9090` | Metrics storage and querying |
| Grafana | `cloudops-grafana` | `grafana/grafana:11.3.1` | `3000` | `3001` | Dashboards and visualization |
| Node Exporter | `cloudops-node-exporter` | `prom/node-exporter:v1.8.2` | `9100` | — | Host OS metrics |

Docker Compose supports these runtime variables:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `APP_IMAGE` | `ghcr.io/replace-me/cloudops-platform-app:latest` | Application image to run |
| `APP_VERSION` | `1.0.0` | Value returned by `/api/status` |

The application container uses a multi-stage Node `22-alpine` build, runs as the non-root `node` user, and defines a Docker health check that verifies `/health` every 30 seconds.

## 4. Application Interfaces

### HTTP API

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Liveness response with uptime and timestamp |
| `GET` | `/api/status` | Service, version, environment, host, platform, uptime, memory, CPU, and timestamp data |
| `GET` | `/api/tasks` | Returns deployment tasks held in memory |
| `POST` | `/api/tasks` | Creates a task; requires a non-empty `title` and optionally accepts `environment` |
| `DELETE` | `/api/tasks/:id` | Deletes an existing in-memory task |
| `GET` | `/api/simulate-load?ms=250` | Adds an artificial delay between `0` and `3000ms` for observability testing |
| `GET` | `/metrics` | Exposes Prometheus text metrics |

Example task request:

```bash
curl -X POST http://<VM_HOST>/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"title":"Verify OCI deployment","environment":"Production"}'
```

### Prometheus Metrics

The application exports Node.js default process metrics plus:

- `http_requests_total`
- `http_request_duration_seconds`
- `cloudops_active_tasks`

Prometheus scrapes `/metrics` from `cloudops-app:3000` and `/` from `cloudops-node-exporter:9100` every `15s`.

## 5. CI/CD Pipeline (GitHub Actions + GHCR)

The workflow in `.github/workflows/deploy.yml` runs on pushes to `main` and supports manual `workflow_dispatch` runs.

### `build-and-push`

1. Checks out the repository with `actions/checkout@v4`.
2. Authenticates to `ghcr.io` using the built-in `GITHUB_TOKEN`.
3. Builds `./app/Dockerfile` with `context: ./app`.
4. Publishes the image with both `latest` and `${{ github.sha }}` tags.

### `deploy-to-oci`

1. Waits for the image build and push job.
2. Connects to the OCI VM over SSH using repository secrets.
3. Clones the repository on first run or resets an existing checkout to `origin/main`.
4. Authenticates to GHCR with `GHCR_PAT`.
5. Sets `APP_IMAGE` and `APP_VERSION` to the deployed image and commit SHA.
6. Pulls all services, recreates the stack, removes orphan containers, and prunes dangling images.

GHCR paths and the repository image name are normalized to lowercase to satisfy Docker registry naming rules.

### Required GitHub Repository Secrets

| Secret | Purpose |
| :--- | :--- |
| `OCI_HOST` | Public IP address or hostname of the OCI VM |
| `OCI_USER` | SSH login user on the OCI instance |
| `OCI_SSH_PRIVATE_KEY` | Private SSH key authorized on the OCI instance |
| `GHCR_PAT` | GHCR package-read token used by the VM |

## 6. Local and OCI Setup

### Prerequisites

- Ubuntu 22.04 or 24.04
- Docker Engine and the Docker Compose plugin
- OCI firewall/Security List and host firewall access for SSH `22`, HTTP `80`, Grafana `3001`, and Prometheus `9090`
- A GHCR package identity authorized to pull the application image

### Local Stack

```bash
APP_IMAGE=ghcr.io/<owner>/cloudops-platform-app:latest APP_VERSION=<version> docker compose up -d --build
docker compose ps
```

Stop and remove the containers without deleting named volumes:

```bash
docker compose down
```

Remove persisted Prometheus and Grafana data only when a reset is explicitly required:

```bash
docker compose down -v
```

### Manual Deployment or Recovery on the OCI VM

```bash
cd ~/cloudops-platform
git fetch origin main
git reset --hard origin/main

echo "${GHCR_PAT}" | docker login ghcr.io -u "<github-user>" --password-stdin
APP_IMAGE="ghcr.io/reignmad/cloudops-platform-app:latest" APP_VERSION="$(git rev-parse HEAD)" \
  docker compose pull app nginx node-exporter prometheus grafana
APP_IMAGE="ghcr.io/reignmad/cloudops-platform-app:latest" APP_VERSION="$(git rev-parse HEAD)" \
  docker compose up -d --remove-orphans
docker compose ps
```

## 7. Endpoints and Observability

| Endpoint or UI | Host port | Description |
| :--- | ---: | :--- |
| `http://<VM_HOST>/` | `80` | CloudOps web interface |
| `http://<VM_HOST>/health` | `80` | Application health check |
| `http://<VM_HOST>/api/status` | `80` | Runtime status JSON |
| `http://<VM_HOST>/api/tasks` | `80` | Deployment task API |
| `http://<VM_HOST>/metrics` | `80` | Nginx-exposed application metrics |
| `http://<VM_HOST>:9090/targets` | `9090` | Prometheus target status |
| `http://<VM_HOST>:3001` | `3001` | Grafana web UI |

### Prometheus Targets

The Prometheus configuration scrapes:

- `app:3000/metrics` with job name `cloudops-web-app`
- `node-exporter:9100/metrics` with job name `node-exporter`

Grafana is preconfigured with an editable default `Prometheus` datasource using proxy access to `http://prometheus:9090`.

> **Security:** Replace the Grafana `admin`/`admin` development credentials and the SSH/GHCR secrets before exposing the platform beyond a private or test environment.

## 8. Troubleshooting

- **Lowercase registry names:** Docker and GHCR require lowercase image paths. The workflow normalizes the image reference to lowercase before deployment.
- **Subdirectory build context:** The application Dockerfile is at `./app/Dockerfile`, so the workflow sets both `context: ./app` and `file: ./app/Dockerfile`.
- **OCI firewall layers:** Configure both the OCI VCN Subnet Security List and Ubuntu host firewall; one may allow a port while the other still blocks it.
- **Container health:** Check `docker compose ps` and `docker inspect cloudops-app --format '{{json .State.Health}}'` if the application is unhealthy.
- **Application logs:** Use `docker compose logs -f app` for application errors and `docker compose logs -f nginx` for proxy errors.
- **Prometheus scrape failures:** Verify the targets at `:9090/targets`, confirm port `3000` is reachable from Prometheus, and inspect `prometheus/prometheus.yml`.
- **GHCR pull failures:** Re-authenticate on the VM and ensure `GHCR_PAT` has read access to the application package.
