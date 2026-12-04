# RUNBOOK — step-by-step execution with screenshot markers

Project root (every block below starts by `cd`-ing here, so you can paste into any new terminal):

```
/Users/rajnishkumar/Desktop/devops cia3/component -2
```

Ports used: **31080** app · **31300** Grafana · **31900** Prometheus
(your older `cia3` cluster on port 30080 is untouched).

> 📸 = take a screenshot here for the report. 21 screenshots total.
> Total runtime: ~20 minutes, most of it waiting for Helm.

---

# PART 1 — Setup & local build

### Step 1 · Start Docker Desktop and confirm the toolchain

```bash
open -a Docker
```

```bash
until docker info >/dev/null 2>&1; do printf '.'; sleep 5; done; echo " docker ready"
docker --version; kubectl version --client=true -o yaml | head -3; kind version; helm version --short; node --version
```

### Step 2 · Look at the project structure

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
find . -type f -not -path '*/node_modules/*' -not -path './.git/*' -not -name '.DS_Store' | sort
```

> 📸 **Screenshot 1** — project file structure.

### Step 3 · Install dependencies and run the test suite (this is the CI stage, locally)

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2/app"
npm ci
npm test
```

> 📸 **Screenshot 2** — 7/7 Jest tests passing.

### Step 4 · Build the Docker image

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
docker build -t devops-cia3-app:1.0.0 ./app
docker images devops-cia3-app
```

> 📸 **Screenshot 3** — successful multi-stage build + image listed.

### Step 5 · Run the container once, locally, to prove the image works

```bash
docker run -d --name cia3-smoke -p 13000:3000 devops-cia3-app:1.0.0
sleep 4
curl -s localhost:13000/healthz; echo
curl -s localhost:13000/api/info; echo
docker exec cia3-smoke whoami          # -> node  (container is NOT running as root)
docker rm -f cia3-smoke
```

> 📸 **Screenshot 4** — container responds and runs as a non-root user.

---

# PART 2 — CI/CD with GitHub Actions

### Step 6 · Initialise the Git repository

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
git init -b main
git add .
git commit -m "DevOps CIA-3 component 2: CI/CD + Kubernetes + monitoring"
git log --oneline
```

### Step 7 · Make sure your GitHub token may push workflow files

```bash
gh auth status
gh auth refresh -s workflow,write:packages    # press Enter, then authorise in the browser
```

> If `gh auth refresh` opens a browser, paste the one-time code it prints.

### Step 8 · Create the GitHub repo and push (this fires the pipeline)

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
gh repo create devops-cia3-component2 --public --source=. --remote=origin --push
```

### Step 9 · Watch the pipeline run

```bash
gh run list --limit 3
gh run watch
```

The 4 jobs run as: `test` + `validate-manifests` → `build-and-push` → `deploy`.

```bash
gh browse --repo "$(gh repo view --json nameWithOwner -q .nameWithOwner)" -b main   # opens the repo
open "$(gh run view --json url -q .url)"                                            # opens the run
```

> 📸 **Screenshot 5** — the pipeline graph with all 4 jobs green.
> 📸 **Screenshot 6** — expand the **deploy** job: `rollout status` + `kubectl get deploy,pods,svc,hpa` + the smoke-test output.
> 📸 **Screenshot 7** — the GHCR package page (repo → Packages → `devops-cia3-component2`), proving the image was pushed to a registry.

---

# PART 3 — Kubernetes deployment (local cluster)

### Step 10 · Create the 3-node cluster

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
kind create cluster --config kind/cluster.yaml --wait 120s
kubectl config use-context kind-cia3-e2e
kubectl get nodes -o wide
```

> 📸 **Screenshot 8** — 3 nodes `Ready` (1 control-plane, 2 workers).

### Step 11 · Load the locally built image into the cluster

```bash
kind load docker-image devops-cia3-app:1.0.0 --name cia3-e2e
```

### Step 12 · Install metrics-server (required by the HPA)

```bash
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
```

kind's kubelets serve metrics with self-signed certificates, so metrics-server needs one
extra flag to trust them on a local cluster:

```bash
kubectl -n kube-system patch deployment metrics-server --type=json \
  -p='[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]'
kubectl -n kube-system rollout status deployment/metrics-server --timeout=180s
kubectl top nodes
```

### Step 13 · Deploy the application

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
kubectl apply -f k8s/00-namespace.yaml \
               -f k8s/01-configmap.yaml \
               -f k8s/02-deployment.yaml \
               -f k8s/03-service.yaml \
               -f k8s/04-hpa.yaml
kubectl -n cia3 rollout status deployment/devops-cia3-app --timeout=180s
```

```bash
kubectl -n cia3 get deploy,svc,hpa,pods -o wide
```

> 📸 **Screenshot 9** — deployment ready 2/2, Service NodePort 31080, HPA created, and the two pods sitting on **different worker nodes**.

### Step 14 · Hit the app through the Service

```bash
curl -s localhost:31080/healthz; echo
for i in 1 2 3 4 5 6; do curl -s localhost:31080/api/info | python3 -m json.tool --compact; done
```

> 📸 **Screenshot 10** — the `pod` field changes between responses: the Service is load balancing.

### Step 15 · Open the app in the browser

```bash
open http://localhost:31080
```

> 📸 **Screenshot 11** — the app UI showing the serving pod, version and namespace.

### Step 16 · Confirm the metrics endpoint

```bash
curl -s localhost:31080/metrics | grep -E 'http_requests_total|http_request_duration_seconds_bucket|http_requests_in_flight' | head -12
```

> 📸 **Screenshot 12** — custom Prometheus metrics exposed by the app.

---

# PART 4 — Monitoring stack (Prometheus + Grafana)

### Step 17 · Install kube-prometheus-stack with Helm (~2 minutes)

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update
```

```bash
helm upgrade --install monitoring prometheus-community/kube-prometheus-stack \
  --namespace monitoring --create-namespace \
  -f monitoring/values-monitoring.yaml \
  --version 94.5.0 --wait --timeout 12m
```

```bash
kubectl -n monitoring get pods
kubectl -n monitoring get svc | grep NodePort
```

> 📸 **Screenshot 13** — all monitoring pods `Running` (Prometheus, Grafana, Alertmanager, node-exporter ×3, kube-state-metrics, operator).

### Step 18 · Tell Prometheus to scrape our app, load the alert rules and the dashboard

```bash
kubectl apply -f k8s/05-servicemonitor.yaml \
               -f k8s/06-prometheusrule.yaml \
               -f monitoring/grafana-dashboard-configmap.yaml
echo "waiting ~60s for Prometheus to reload its configuration..."; sleep 60
```

### Step 19 · Prove Prometheus is scraping the app

```bash
open http://localhost:31900/targets
```

Use the search box and type `cia3`.

> 📸 **Screenshot 14** — target `serviceMonitor/cia3/devops-cia3-app/0` with **2 endpoints UP**.

### Step 20 · Query the metrics in Prometheus

```bash
open http://localhost:31900/graph
```

Paste each query, press *Execute*, switch to the *Graph* tab:

```promql
sum(rate(http_requests_total{app="devops-cia3-app"}[1m]))
```
```promql
histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{app="devops-cia3-app"}[5m])) by (le))
```

> 📸 **Screenshot 15** — request-rate graph in Prometheus.

### Step 21 · Show the alert rules

```bash
open http://localhost:31900/alerts
```

> 📸 **Screenshot 16** — the 3 custom alerts (`AppHighErrorRate`, `AppHighLatencyP95`, `AppInstanceDown`).

### Step 22 · Open the Grafana dashboard

```bash
open http://localhost:31300
```

Login `admin` / `admin123` → **Dashboards** → **DevOps CIA-3 — Application Overview**.

> 📸 **Screenshot 17** — the 11-panel dashboard (request rate, error rate, p95 latency, pods up, latency percentiles, CPU/memory per pod, in-flight requests, per-route traffic).

---

# PART 5 — Live demos (the part that earns marks)

### Step 23 · Generate load, autoscale, and watch the dashboard move

Terminal A — traffic generator (3 minutes):

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
./scripts/load-test.sh 180 25
```

Terminal B — watch the HPA scale out:

```bash
while true; do clear; date '+%H:%M:%S'; kubectl -n cia3 get hpa; echo; kubectl -n cia3 get pods; sleep 3; done
```

Press `Ctrl-C` to stop watching. (`watch` is not installed on this Mac, so the loop above
does the same job without installing anything.)

> 📸 **Screenshot 18** — HPA `TARGETS` above 50% and `REPLICAS` grown past 2 (pods being created).
> 📸 **Screenshot 19** — the Grafana dashboard **during** the load test: request rate, latency percentiles and the error-rate tile all active.

Keep the browser on Grafana while the load test runs — the dashboard refreshes every 10 s.

### Step 24 · Self-healing: delete a pod and watch Kubernetes replace it

```bash
kubectl -n cia3 delete pod "$(kubectl -n cia3 get pods -l app=devops-cia3-app -o jsonpath='{.items[0].metadata.name}')"
kubectl -n cia3 get pods -w
```

Press `Ctrl-C` once a replacement pod is `Running`.

> 📸 **Screenshot 20** — one pod terminating while a brand-new pod comes up: the ReplicaSet self-heals.

### Step 25 · Rolling update to v2.0.0 (zero downtime)

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
docker build -t devops-cia3-app:2.0.0 ./app
kind load docker-image devops-cia3-app:2.0.0 --name cia3-e2e
kubectl -n cia3 patch configmap app-config --type merge -p '{"data":{"APP_VERSION":"2.0.0"}}'
kubectl -n cia3 set image deployment/devops-cia3-app app=devops-cia3-app:2.0.0
kubectl -n cia3 rollout status deployment/devops-cia3-app
curl -s localhost:31080/api/info; echo
kubectl -n cia3 rollout history deployment/devops-cia3-app
```

> 📸 **Screenshot 21** — `successfully rolled out` plus `"version":"2.0.0"` in the response.

### Step 26 · Roll back

```bash
kubectl -n cia3 patch configmap app-config --type merge -p '{"data":{"APP_VERSION":"1.0.0"}}'
kubectl -n cia3 rollout undo deployment/devops-cia3-app
kubectl -n cia3 rollout status deployment/devops-cia3-app
curl -s localhost:31080/api/info; echo
```

### Step 27 · Final whole-stack health report

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
./scripts/verify.sh
```

> 📸 **Bonus screenshot** — single output showing nodes, app objects, monitoring pods, live endpoints, Prometheus target health and the current request rate.

---

# PART 6 — Clean up (only after all screenshots are taken)

```bash
cd "/Users/rajnishkumar/Desktop/devops cia3/component -2"
./scripts/cleanup.sh          # deletes the cia3-e2e cluster only
```

Your earlier `cia3` cluster and the `order-stack` Compose containers are not touched.

---

## Screenshot checklist

| # | What it shows | Where |
|---|---|---|
| 1 | Project structure | Step 2 |
| 2 | 7/7 unit tests passing | Step 3 |
| 3 | Docker image built | Step 4 |
| 4 | Container runs, non-root | Step 5 |
| 5 | GitHub Actions: 4 green jobs | Step 9 |
| 6 | CD job deploying to Kubernetes | Step 9 |
| 7 | Image published to GHCR | Step 9 |
| 8 | 3-node cluster Ready | Step 10 |
| 9 | Deployment / Service / HPA / pods | Step 13 |
| 10 | Service load balancing across pods | Step 14 |
| 11 | App in the browser | Step 15 |
| 12 | `/metrics` custom metrics | Step 16 |
| 13 | Monitoring stack running | Step 17 |
| 14 | Prometheus targets UP | Step 19 |
| 15 | Prometheus request-rate graph | Step 20 |
| 16 | Prometheus alert rules | Step 21 |
| 17 | Grafana dashboard | Step 22 |
| 18 | HPA autoscaling under load | Step 23 |
| 19 | Grafana during load test | Step 23 |
| 20 | Self-healing pod | Step 24 |
| 21 | Rolling update to v2.0.0 | Step 25 |

## Troubleshooting

| Symptom | Fix |
|---|---|
| `port is already allocated` | Your old cluster uses 30080; this project uses 31080/31300/31900. Check with `docker ps`. |
| `kubectl` talks to the wrong cluster | `kubectl config use-context kind-cia3-e2e` |
| Prometheus target missing | Wait 60 s after Step 18, then `kubectl -n cia3 get servicemonitor` |
| HPA shows `<unknown>` | metrics-server not ready — re-run Step 12, then `kubectl top pods -n cia3` |
| Grafana dashboard missing | `kubectl -n monitoring get cm cia3-app-dashboard` and `kubectl -n monitoring rollout restart deploy/monitoring-grafana` |
| `refusing to allow an OAuth App to create or update workflow` on push | Run Step 7 (`gh auth refresh -s workflow`) and push again |
