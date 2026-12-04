#!/usr/bin/env bash
# Generates traffic against the app so Grafana panels and the HPA have something to show.
# usage: ./scripts/load-test.sh [seconds] [concurrency]
set -euo pipefail

URL="${URL:-http://localhost:31080}"
DURATION="${1:-180}"
CONCURRENCY="${2:-20}"

echo "▶ load test: ${URL} for ${DURATION}s with ${CONCURRENCY} parallel workers"
echo "  (Ctrl-C to stop early)"

END=$(( $(date +%s) + DURATION ))

worker() {
  while [ "$(date +%s)" -lt "$END" ]; do
    curl -s -o /dev/null "${URL}/api/work?ms=$((RANDOM % 150))" || true
    curl -s -o /dev/null "${URL}/api/cpu" || true
    curl -s -o /dev/null "${URL}/api/info" || true
  done
}

for _ in $(seq "$CONCURRENCY"); do worker & done

# live progress: replicas + requests served
while [ "$(date +%s)" -lt "$END" ]; do
  REPLICAS=$(kubectl -n cia3 get deploy devops-cia3-app -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo '?')
  TOTAL=$(curl -s "${URL}/metrics" | awk '/^http_requests_total\{/ {gsub(/.* /,"",$0); s+=$0} END {printf "%d", s}')
  printf "\r  ready replicas: %-3s | requests on this pod: %-8s | %ss left   " \
    "${REPLICAS}" "${TOTAL}" "$(( END - $(date +%s) ))"
  sleep 3
done

wait 2>/dev/null || true
echo -e "\n✔ load test finished"
