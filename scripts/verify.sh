#!/usr/bin/env bash
# One-shot health report of the whole stack — handy right before taking screenshots.
set -uo pipefail
line() { printf '\n\033[1m── %s\033[0m\n' "$1"; }

line "Cluster nodes"
kubectl get nodes -o wide

line "Application namespace (cia3)"
kubectl -n cia3 get deploy,svc,hpa,pods -o wide

line "Monitoring namespace"
kubectl -n monitoring get pods

line "App endpoints via localhost:31080"
curl -fsS http://localhost:31080/healthz  && echo
curl -fsS http://localhost:31080/api/info && echo
echo "metrics sample:"
curl -fsS http://localhost:31080/metrics | grep -E '^http_requests_total' | head -5

line "Prometheus target health for our app"
curl -fsS 'http://localhost:31900/api/v1/targets?state=active' | python3 -c '
import json, sys
targets = json.load(sys.stdin)["data"]["activeTargets"]
mine = [t for t in targets if "devops-cia3-app" in t["labels"].get("job", "")]
for t in mine:
    print("  job=%s  health=%s  pod=%s  %s" % (t["labels"]["job"], t["health"], t["labels"].get("pod"), t["scrapeUrl"]))
print("  app targets: %d   |   total active targets: %d" % (len(mine), len(targets)))
'

line "Prometheus instant query: request rate"
curl -fsS --get http://localhost:31900/api/v1/query \
  --data-urlencode 'query=sum(rate(http_requests_total{app="devops-cia3-app"}[1m]))' \
  | python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]; print("  req/s =", r[0]["value"][1] if r else "no data yet")'

line "URLs"
cat <<URLS
  App         http://localhost:31080
  Prometheus  http://localhost:31900
  Grafana     http://localhost:31300   (admin / admin123)
URLS
