# Local D1 page budgets

Use Node 22, pnpm 10, Playwright 1.66.1 and Chrome. Run from a clean checkout.
The benchmark has its own Worker entry point, fake users, synthetic history,
loopback guard, disabled jobs and blocked external requests. Keep the generated
Wrangler configuration local. The benchmark never needs a Cloudflare login.

Build each revision in its own directory. For the reference, unpack
`git archive bcb7be9` into an empty directory and copy just
`scripts/d1-benchmark` from this revision. Do the same for the candidate
using its own revision. Run each set with a fresh fixture and stop the
previous local server before starting the next.

```sh
export WRANGLER_SEND_METRICS=false NEXT_TELEMETRY_DISABLED=1 DISABLE_JOBS=1
pnpm install --frozen-lockfile --offline
P0_TEST_DB="$(mktemp -d)/build.sqlite" pnpm build:cloudflare
d=$(node scripts/d1-benchmark/prepare.mjs)
pnpm exec wrangler dev --local --port 19699 --ip 127.0.0.1 \
  --persist-to "$d/state" --config "$d/local.json"
```

In another terminal in the same checkout, point NODE_PATH at the directory
containing Playwright and set CHROME_PATH to the Chrome executable. Use the
same browser version for both runs. Replace the result file for each run.

```sh
node scripts/d1-benchmark/browser.mjs --extended > /tmp/before.jsonl
# After running against the new checkout and saving /tmp/after.jsonl
node scripts/d1-benchmark/compare.mjs /tmp/before.jsonl /tmp/after.jsonl
node scripts/d1-benchmark/migration.mjs
```

Repeat the new version with `prepare.mjs --legacy` to exercise schema 058
without the optional indexes or change triggers. Use `BENCH_PORT` when
running more than one isolated server. Keep the seed and PC-then-mobile
order fixed. Saving an adjustment on desktop and replacing it on mobile
is intentional. The edit measurement includes returning from the previous
deep link, the form action and the resulting page refresh.

The Worker records D1 meta rows_read and rows_written per statement,
including batches. First-row calls use the same SQL with all() so D1
exposes metadata. Query counts cover successful statements with metadata.
An absent optional marker table can also cause one caught failed probe
without metadata on an old schema. Browser hashes cover visible text,
including the open seller and history dialogs. Timers use controlled
clocks and the actual five-minute callback. The extended sequence advances
both clocks for the Beijing cutoff, next day and receipt check. This is
a deterministic workload, not an estimate of site traffic.

The migrations add indexes and coalesced change counters. Apply in numeric
order through the normal D1 migration process. Until then, reads remain
valid and idle tabs use full refreshes. New tables that feed these views
must also invalidate the corresponding counter. During a write second
version comparisons fail open. A market change, auth change, day change,
07:00 or 15:00 boundary also forces a full re-read. No ledger values or
seller contents are stored in the counters.
