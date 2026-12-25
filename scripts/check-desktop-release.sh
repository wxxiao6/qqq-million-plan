#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(cd -- "$here/.." && pwd)
node=$(command -v "${QDII_NODE:-node}")
legacy="${QDII_LEGACY_SHA:-051ec108dd75d2747a4a44504098f8fdd7465f99}"
token=qdii-T17-synthetic-machine-token-fixture-000000000000
: "${1:?Usage: check-desktop-release.sh prepare SHA | build FIXTURE_DIR | serve FIXTURE_DIR [PORT] | smoke FIXTURE_DIR [PORT]}"
mode=$1
shift
export PATH="$(dirname "$node"):$PATH"
export WRANGLER_SEND_METRICS=false DISABLE_JOBS=1 NEXT_TELEMETRY_DISABLED=1 CI=1

if [[ "$mode" == prepare ]]; then
  repo=$root
  expected=${1:?Full final SHA required}
  [[ "$expected" =~ ^[0-9a-f]{40}$ && $(git -C "$repo" rev-parse HEAD) == "$expected" ]]
  git -C "$repo" diff --quiet "$expected" -- db src worker.mjs package.json wrangler.jsonc open-next.config.ts next.config.ts
  fixture=$(mktemp -d /tmp/qdii-t17.XXXXXX)
  printf '%s\n' "$repo" > "$fixture/repo"
  printf '%s\n' "$expected" > "$fixture/final-sha"
  printf '%s\n' "$legacy" > "$fixture/legacy-sha"
  printf 'Fixture directory %s\n' "$fixture"
  git -C "$repo" archive "$legacy" db/migrations | tar -x -C "$fixture"
  python3 - "$repo" "$fixture" "$token" <<'PY'
import json
import sys
from pathlib import Path

repo, fixture = map(Path, sys.argv[1:3])
base = {
    "name": "qdii-isolated-preview",
    "main": str(repo / "worker.mjs"),
    "compatibility_date": "2026-10-29",
    "compatibility_flags": ["nodejs_compat"],
    "assets": {"directory": str(repo / ".open-next/assets"), "binding": "ASSETS", "run_worker_first": True},
    "vars": {"CLOUDFLARE_RUNTIME": "1", "DISABLE_JOBS": "1", "CLOUD_JOB_TOKEN": sys.argv[3]},
}
for name, migrations in [("legacy", fixture / "db/migrations"), ("final", repo / "db/migrations")]:
    config = {**base, "d1_databases": [{
        "binding": "DB",
        "database_name": "qdii-local-fixture",
        "database_id": "00000000-0000-0000-0000-000000000001",
        "migrations_dir": str(migrations),
    }]}
    (fixture / f"{name}.json").write_text(json.dumps(config))
PY
  cd "$fixture"
  wrangler="$repo/node_modules/wrangler/bin/wrangler.js"
  "$node" "$wrangler" d1 migrations apply DB --local --persist-to "$fixture/state" --config "$fixture/legacy.json" > migration-legacy.log 2>&1
  "$node" --input-type=module - "$here/release-fixtures/legacy.sql" "$fixture/seed.sql" <<'JS'
import { pbkdf2Sync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const salt = Buffer.from("synthetic-t17-qa");
const digest = pbkdf2Sync("qdii-t17-local-test-only", salt, 100_000, 32, "sha256");
const hash = `pbkdf2-sha256$100000$${salt.toString("base64url")}$${digest.toString("base64url")}`;
writeFileSync(process.argv[3], readFileSync(process.argv[2], "utf8").replace("__FIXTURE_PASSWORD_HASH__", hash));
JS
  "$node" "$wrangler" d1 execute DB --local --persist-to "$fixture/state" --config "$fixture/legacy.json" --file seed.sql --yes > seed.log 2>&1
  cat > snapshot.sql <<'SQL'
SELECT id,symbol,share_class,account,amount,frequency,start_date,invested_total,imported_through,status,user_id
  FROM dca_plans ORDER BY id;
SELECT id,account,symbol,shares,cost,cash_debited,fee_amount,status,dca_plan_id,execution_on,t_date,user_id
  FROM positions ORDER BY id;
SELECT SUM(shares) AS shares,SUM(CASE WHEN status='settled' THEN cost ELSE 0 END) AS cost,
  SUM(CASE WHEN status='pending' THEN cash_debited ELSE 0 END) AS pending_cash FROM positions;
SQL
  snapshot() {
    "$node" "$wrangler" d1 execute DB --local --persist-to "$fixture/state" --config "$fixture/$1.json" --file snapshot.sql --json > "$1-raw.json"
    python3 - "$1-raw.json" "$1-rows.json" <<'PY'
import json, sys
from pathlib import Path
rows = [statement["results"] for statement in json.loads(Path(sys.argv[1]).read_text())]
assert len(rows) == 3 and len(rows[0]) == 2 and len(rows[1]) == 3 and rows[2] == [{"shares":120,"cost":120,"pending_cash":20}], rows
Path(sys.argv[2]).write_text(json.dumps(rows, indent=2, sort_keys=True) + "\n")
PY
  }
  snapshot legacy
  "$node" "$wrangler" d1 migrations apply DB --local --persist-to "$fixture/state" --config "$fixture/final.json" > migration-final.log 2>&1
  snapshot final
  diff -u legacy-rows.json final-rows.json
  "$node" "$wrangler" d1 execute DB --local --persist-to "$fixture/state" --config "$fixture/final.json" --command 'SELECT name FROM d1_migrations ORDER BY id' --json > applied-migrations.json
  cp -R state browser-state
  "$node" "$here/release-fixtures/browser.mjs" "$fixture"
  "$node" "$wrangler" d1 execute DB --local --persist-to "$fixture/browser-state" --config "$fixture/final.json" --file browser-seed.sql --yes > browser-seed.log 2>&1
  echo "Legacy and final projected rows match. Desktop fixture prepared."
elif [[ "$mode" == build || "$mode" == serve || "$mode" == smoke ]]; then
  fixture=$(cd -- "${1:?Prepared fixture directory required}" && pwd -P)
  [[ "${fixture##*/}" == qdii-t17.* && -f "$fixture/final-sha" && $(cat "$fixture/repo") == "$root" ]]
  [[ $(cat "$fixture/final-sha") == "$(git -C "$root" rev-parse HEAD)" ]]
  git -C "$root" diff --quiet "$(cat "$fixture/final-sha")" -- db src worker.mjs package.json wrangler.jsonc open-next.config.ts next.config.ts
  port=${2:-4437}
  [[ "$port" =~ ^[0-9]{4,5}$ ]]
  if [[ "$mode" == build ]]; then
    cd "$root"
    [[ ! -L node_modules ]] || { echo "OpenNext requires a real node_modules directory in the isolated worktree." >&2; exit 1; }
    export CLOUDFLARE_RUNTIME=1 P0_TEST_DB="$fixture/build-only.sqlite"
    "$node" node_modules/@opennextjs/cloudflare/dist/cli/index.js build --config "$fixture/final.json" 2>&1 | tee "$fixture/opennext-build.log"
    cp "$fixture/final-sha" "$fixture/built-sha"
  elif [[ "$mode" == serve ]]; then
    test -f "$root/.open-next/worker.js"
    cmp "$fixture/final-sha" "$fixture/built-sha"
    cd "$fixture"
    "$node" "$root/node_modules/wrangler/bin/wrangler.js" dev --local --persist-to "$fixture/browser-state" --config "$fixture/final.json" --ip 127.0.0.1 --port "$port"
  else
    cd "$fixture"
    base="http://localhost:$port"
    curl --silent --fail --max-time 5 "$base/api/health" > health.json
    for route in "" dca holdings records records/export; do
      name=${route//\//-}
      code=$(curl --silent --max-time 10 --output "visitor-${name:-overview}.html" --write-out '%{http_code}' "$base/$route")
      [[ $code == 307 || $code == 308 ]]
      printf 'Visitor /%s %s\n' "$route" "$code"
    done
    curl --silent --fail --max-time 10 -c auth.jar -H "Origin: $base" -H 'Content-Type: application/json' \
      --data '{"email":"t17-fixture","password":"qdii-t17-local-test-only"}' "$base/api/auth/login" > login.json
    for route in "" quota dca holdings records; do
      code=$(curl --silent --max-time 10 -b auth.jar --output "owner-${route:-overview}.html" --write-out '%{http_code}' "$base/$route")
      [[ $code == 200 ]]
      printf 'Fixture owner /%s %s\n' "$route" "$code"
    done
    code=$(curl --silent --max-time 5 --output job-unauthorized.json --write-out '%{http_code}' -X POST "$base/api/jobs/reconcile")
    [[ $code == 401 ]]
    for attempt in 1 2; do
      curl --silent --fail --max-time 10 -H "Authorization: Bearer $token" -X POST "$base/api/jobs/reconcile" > "job-$attempt.json"
    done
    "$node" "$root/node_modules/wrangler/bin/wrangler.js" d1 execute DB --local --persist-to "$fixture/browser-state" --config "$fixture/final.json" \
      --command "SELECT account,COUNT(*) AS n FROM positions WHERE symbol='990201' GROUP BY account ORDER BY account" --json > job-rows.json
    "$node" --input-type=module - <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
for (const attempt of [1, 2]) assert.equal(read(`job-${attempt}.json`).ok, true);
assert.deepEqual(read("job-rows.json")[0].results, [{ account: "alipay", n: 1 }, { account: "jd", n: 1 }]);
JS
  fi
else
  echo "Use prepare, build, serve or smoke." >&2
  exit 2
fi
