set -euo pipefail
test "$GITHUB_REF_NAME" = "qa/289-isolated-browser-20261215"
mkdir "$RUNNER_TEMP/qa289"
cd "$RUNNER_TEMP/qa289"
npx -y supabase@2 init >/dev/null
trap 'npx -y supabase@2 stop --no-backup >/dev/null 2>&1 || true' EXIT
npx -y supabase@2 start -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >startup.log 2>&1 || { echo "Supabase startup failed"; grep -E 'Error response|failed to|unhealthy' startup.log | cut -c1-140 | tail; exit 1; }
npx -y supabase@2 status -o env > "$RUNNER_TEMP/qa289/local.env"
source "$RUNNER_TEMP/qa289/local.env"
case "$API_URL" in http://127.0.0.1:*|http://localhost:*) ;; *) exit 2;; esac
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) exit 2;; esac
echo "::add-mask::$SERVICE_ROLE_KEY"
export SUPABASE_URL="$API_URL" EXT_SUPABASE_URL="$API_URL" VITE_SUPABASE_URL="$API_URL"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" EXT_SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
export SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" EXT_SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" VITE_SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" VITE_SUPABASE_ANON_KEY="$ANON_KEY"
cd "$GITHUB_WORKSPACE"
psql "$DB_URL" -v ON_ERROR_STOP=1 -f drizzle/migrations/0001_create_site_maintenance.sql -f qa289/sample.sql
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5189 --strictPort >"$RUNNER_TEMP/qa289/site.log" 2>&1 &
server=$!
for i in {1..50}; do curl -sS --max-time 5 http://127.0.0.1:5189/api/site-version -o /dev/null 2>/dev/null && break; sleep 1; done
if ! kill -0 "$server"; then grep -E 'Error:|error when|failed to load' "$RUNNER_TEMP/qa289/site.log" | cut -c1-130 | head; exit 1; fi
node qa289/test.mjs
kill "$server"
