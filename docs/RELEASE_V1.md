# Bitcoin Drawdown Planner V1 Release and Rollback

This is the operating guide for the Version 1 release candidate. It describes a local/VPS deployment; it does not publish, tag, or push anything.

## Identifiers and compatibility

- Planner release-QA source commit: `030b4c4`.
- Required companion API commit: `55a9557` in `/root/bitcoin-card`.
- Intended planner version: `1.0.0`.
- API listener: `http://127.0.0.1:8787`.
- Planner development listener: `http://127.0.0.1:5173`.

The companion API must include both the summary spot `sourceQuality: "cross-source-spot"` and BMRI `generatedAt` metadata. An older API process can return HTTP 200 but will correctly be rejected by the V1 planner as unsafe.

## Before upgrading

1. Open **Plan tools** in the existing planner and export every browser-local profile that matters.
2. Keep the downloaded JSON files somewhere outside browser storage.
3. Confirm the API and planner repositories are at their intended commits and have clean worktrees:

```bash
cd /root/bitcoin-card && git status --short --branch && git log -1 --oneline
cd /root/bitcoin-drawdown && git status --short --branch && git log -1 --oneline
```

Profiles and Review history live only in browser storage for that hosted origin. They are not cloud-synchronised. JSON export is the recovery and transfer route.

## Build the planner

```bash
cd /root/bitcoin-drawdown
npm ci
npm test
npm run test:e2e
npm run qa:viewport
rm -f tsconfig.*.tsbuildinfo && npm run typecheck
rm -f tsconfig.*.tsbuildinfo && npm run build
```

The current known Vite main-chunk size warning is non-blocking for V1. A failing test, browser QA failure, typecheck failure, or build failure blocks release.

## Start or restart the companion API

Use a supervised process manager in production. For the local/VPS verification process:

```bash
cd /root/bitcoin-card
node examples/bitcoin-card-dashboard/server.mjs
```

Do not leave an older `server.mjs` process on port 8787. Restarting the process is required after updating the API source.

## Post-deploy endpoint checks

Run these checks before accepting the planner’s data-ready state:

```bash
curl -fsS http://127.0.0.1:8787/api/summary | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["generatedAt"]; assert d["price"]["sourceQuality"] == "cross-source-spot"; print("summary contract OK")'
curl -fsS http://127.0.0.1:8787/api/bmri-lite/history | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["generatedAt"] and d["dataDate"] and d["historyStartDate"]; assert d["historyLength"] == len(d["history"]); print("BMRI contract OK")'
```

Then load the planner and confirm it shows separate BMRI and spot “Data as of” values, not a live-data error. If it reports unavailable/stale data, treat that as a safety response: correct the API payload/freshness rather than bypassing validation.

## Rollback

First preserve browser-local profiles with JSON export. Then stop the affected service, switch only that repository to its previous tested revision, rebuild/restart it, and repeat the endpoint/browser check.

Planner rollback baseline before V1 hardening:

```bash
cd /root/bitcoin-drawdown
git checkout 30f147c
npm ci
npm run build
```

API rollback baseline before V1 freshness metadata:

```bash
cd /root/bitcoin-card
git checkout 970e6c6
```

These two baselines are compatible with each other, but they deliberately remove V1 freshness enforcement. Do not mix the V1 planner with the pre-V1 API: the V1 planner will reject its incomplete provenance contract by design.

For a later V1 rollback, prefer the previous signed/tagged V1-compatible planner and API pair rather than these pre-V1 baselines. Record those exact two revisions in the deployment log before any future upgrade.

## Release authorization boundary

Creating an annotated `v1.0.0` tag, pushing commits/tags, changing the publicly served planner, or merging any branch requires separate explicit authorization. This document and the Version 1 version number only prepare a release candidate.
