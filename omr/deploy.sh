#!/usr/bin/env bash
# Deploy the recognition server: copy every tracked file in omr/, rebuild, and check it works.
#   omr/deploy.sh            (from anywhere in the repo)
# Stops before touching the server if a module doesn't load, and refuses to
# rebuild while a recognition job is running.
set -euo pipefail

HOST="${OMR_HOST:-103.253.147.63}"
DIR="${OMR_DIR:-/root/legato/omr}"
cd "$(git rev-parse --show-toplevel)/omr"

echo "== local checks"
files=$(git ls-files .)
for f in $(git ls-files '*.mjs'); do node --check "$f"; done
node -e "Promise.all(['./lyrics.mjs','./repair.mjs'].map((m) => import(m))).then(() => console.log('modules load'))"
if [ -n "$(git status --porcelain .)" ]; then
  echo "omr/ has uncommitted changes:"; git status --short .; exit 1
fi

echo "== server idle?"
health=$(ssh -o BatchMode=yes "$HOST" "curl -s localhost:8090/health" || true)
echo "$health"
if ! grep -q '"running":0,"queued":0' <<<"$health"; then
  echo "a job is running or queued; try again later"; exit 1
fi

echo "== copy"
# shellcheck disable=SC2086
scp -q $files "$HOST:$DIR/"
ssh -o BatchMode=yes "$HOST" "cd $DIR && md5sum $(echo $files)" > /tmp/omr-remote.md5
md5 -r $files | awk '{print $1"  "$2}' | diff - /tmp/omr-remote.md5 && echo "files match"

echo "== rebuild"
ssh -o BatchMode=yes "$HOST" "cd $DIR && docker compose up -d --build 2>&1 | tail -2"

echo "== verify"
ssh -o BatchMode=yes "$HOST" '
  for i in $(seq 1 20); do curl -sf localhost:8090/health >/dev/null && break; sleep 1; done
  curl -s localhost:8090/health; echo
  docker exec omr-omr-1 node -e "Promise.all([\"./lyrics.mjs\",\"./repair.mjs\",\"./server.mjs\"].map(async (m) => { if (m !== \"./server.mjs\") await import(m); })).then(() => console.log(\"modules load in container\"))"
  docker exec omr-omr-1 sh -c "command -v pdftotext && command -v tesseract" >/dev/null && echo "pdftotext, tesseract present"
  docker logs --since 1m omr-omr-1 2>&1 | tail -3
'
echo "deployed $(git rev-parse --short HEAD)"
