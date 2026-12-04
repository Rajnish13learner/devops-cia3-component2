# DevOps CIA-3 — Component 2
## End-to-End DevOps Project: CI/CD + Kubernetes + Monitoring

A complete, working DevOps pipeline for a containerised Node.js web service:
source control → automated tests → container image → GitHub Actions CI/CD →
Kubernetes deployment (kind, 3 nodes) → Prometheus metrics → Grafana dashboards → alerting.

---

## 1. Architecture

```
 ┌──────────────┐   git push    ┌─────────────────────────────────────────┐
 │  Developer   │ ────────────► │           GitHub Actions (CI/CD)        │
 │  (local)     │               │  1 test        Jest + Supertest         │
 └──────────────┘               │  2 validate    kubectl dry-run          │
                                │  3 build&push  Docker → GHCR            │
                                │  4 deploy      kind + kubectl rollout   │
                                └──────────────────┬──────────────────────┘
                                                   │ image + manifests
                                                   ▼
 ┌──────────────────────────────────────────────────────────────────────────┐
 │                      Kubernetes cluster (kind, 3 nodes)                  │
 │                                                                          │
 │   namespace: cia3                       namespace: monitoring            │
 │   ┌────────────────────────────┐        ┌──────────────────────────────┐ │
 │   │ Deployment (2–6 replicas)  │        │ Prometheus Operator          │ │
 │   │  ├ pod devops-cia3-app     │ scrape │  ├ Prometheus   :31900       │ │
 │   │  └ pod devops-cia3-app     │ ◄──────┤  ├ Alertmanager              │ │
 │   │ ConfigMap  app-config      │/metrics│  ├ node-exporter (x3)        │ │
 │   │ Service (NodePort :31080)  │        │  └ kube-state-metrics        │ │
 │   │ HPA (CPU 50%)              │        │ Grafana         :31300       │ │
 │   │ ServiceMonitor             │        │  └ auto-imported dashboard   │ │
 │   │ PrometheusRule (3 alerts)  │        └──────────────────────────────┘ │
 │   └────────────────────────────┘                                         │
 └──────────────────────────────────────────────────────────────────────────┘
          ▲                                   ▲                 ▲
    localhost:31080                     localhost:31900    localhost:31300
       (the app)                         (Prometheus)        (Grafana)
```

## 2. Repository layout

| Path | Purpose |
|---|---|
| `app/server.js` | Express service instrumented with `prom-client` (custom counter, histogram, gauge) |
| `app/server.test.js` | 7 Jest + Supertest unit/integration tests |
| `app/Dockerfile` | Multi-stage build, non-root user (uid 1000), `HEALTHCHECK` |
| `app/public/index.html` | Browser UI: shows serving pod, can fire a 200-request burst |
| `.github/workflows/ci-cd.yml` | 4-stage pipeline: test → validate → build&push (GHCR) → deploy to K8s & verify |
| `kind/cluster.yaml` | 1 control-plane + 2 workers, host ports 31080 / 31300 / 31900 |
| `k8s/00..06-*.yaml` | Namespace, ConfigMap, Deployment, Service, HPA, ServiceMonitor, PrometheusRule |
| `monitoring/values-monitoring.yaml` | Helm values for `kube-prometheus-stack` |
| `monitoring/grafana-dashboard.json` | 11-panel application dashboard (source of truth) |
| `monitoring/grafana-dashboard-configmap.yaml` | Same dashboard, auto-imported by the Grafana sidecar |
| `scripts/load-test.sh` | Traffic generator (drives the dashboard and the HPA) |
| `scripts/verify.sh` | One-shot health report of the whole stack |
| `scripts/cleanup.sh` | Deletes the cluster |
| `RUNBOOK.md` | **Step-by-step commands + where to take screenshots** |

## 3. DevOps practices demonstrated

**CI** — unit tests on every push/PR, dependency audit, client-side manifest validation,
npm + Docker layer caching, build matrix-ready workflow.

**CD** — immutable image tags (`sha-<commit>`), image published to GHCR, automated deploy
to a real Kubernetes cluster inside the pipeline, `rollout status` gate, in-cluster smoke
test, job summary. Rolling updates with `maxUnavailable: 0` (zero downtime) and one-command
rollback.

**Kubernetes** — Deployment with liveness/readiness probes, resource requests/limits,
topology spread across nodes, ConfigMap-driven config, Downward API env vars, NodePort
Service, HorizontalPodAutoscaler, hardened `securityContext` (non-root, no privilege
escalation, all capabilities dropped, `RuntimeDefault` seccomp).

**Monitoring** — RED-method metrics (`http_requests_total`, `http_request_duration_seconds`,
`http_requests_in_flight`) exposed at `/metrics`, scraped via a `ServiceMonitor`,
visualised in an auto-provisioned Grafana dashboard, with three Prometheus alert rules
(error rate, p95 latency, target down).

## 4. Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /` | Dashboard UI |
| `GET /api/info` | Pod name, node, namespace, version — proves load balancing |
| `GET /api/work?ms=N` | Simulated work; fails 10% of the time on purpose |
| `GET /api/cpu` | Burns CPU for 200 ms — triggers the HPA |
| `GET /healthz` | Liveness probe |
| `GET /readyz` | Readiness probe |
| `GET /metrics` | Prometheus exposition format |

## 5. Quick start

```bash
# full walkthrough with screenshot markers:
open RUNBOOK.md
```

Access after deployment:

| Service | URL | Credentials |
|---|---|---|
| Application | http://localhost:31080 | — |
| Prometheus | http://localhost:31900 | — |
| Grafana | http://localhost:31300 | `admin` / `admin123` |
