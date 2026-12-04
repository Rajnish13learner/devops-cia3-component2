#!/usr/bin/env bash
# Tears everything down (deletes the kind cluster and its containers).
set -uo pipefail
echo "Deleting kind cluster 'cia3'..."
kind delete cluster --name cia3-e2e
docker image rm devops-cia3-app:1.0.0 devops-cia3-app:2.0.0 2>/dev/null || true
echo "✔ clean"
