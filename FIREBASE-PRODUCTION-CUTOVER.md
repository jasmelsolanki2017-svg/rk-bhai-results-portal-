# Production Firebase Demo fresh-start preparation

This branch is preparation only. Production remains on `main`; do not merge, change Production Render settings, publish Production rules, or deploy until the user has reviewed the integration and explicitly approved go-live.

## Agreed data plan

- Start the Production Firebase `/demo` namespace fresh. New Demo users will register again.
- Do not migrate, import, or copy any old Demo users, wallets, plays, transactions, redeem requests, or settings from MongoDB.
- The old MongoDB Demo collections, models, routes, and rules are to remain untouched for now. Do not delete or clean them up.
- Keep `/demoTest` separate and untouched during Production preparation and launch; it is temporary test data. After Production Demo is working and verified, plan a separate cleanup of `/demoTest` data/rules and the Test Render service, only after explicit confirmation.
- Published Results, Super User Management, and related admin/result data remain on Render/MongoDB.
- The existing public result/market snapshot reads remain on GitHub Pages/raw GitHub data where already configured; do not route those reads back through Render.

## Production Firebase namespace

Before any Production rules change or app cutover, inspect the Firebase Realtime Database and verify that `/demo` is empty. Do not assume it is empty and do not write or import data during this check. Keep `/demoTest` unchanged.

Firebase Console Data:
https://console.firebase.google.com/project/rk-bhai-results-portal/database/rk-bhai-results-portal-default-rtdb/data

Firebase Console Rules:
https://console.firebase.google.com/project/rk-bhai-results-portal/database/rk-bhai-results-portal-default-rtdb/rules

The reviewed Production rules should keep root reads/writes denied, allow authenticated Demo players to read only their own profile and bounded own-history data, and deny direct client writes. Admin/server writes use Firebase Admin SDK.

## Production Render environment (only after separate approval)

- `FIREBASE_SERVICE_ACCOUNT_JSON`: server-only Firebase service-account JSON.
- `FIREBASE_DATABASE_URL`: `https://rk-bhai-results-portal-default-rtdb.asia-southeast1.firebasedatabase.app`
- `FIREBASE_DEMO_ROOT`: `demo`

Never place service-account credentials in public HTML, GitHub, or chat. The Test Render service must continue using `FIREBASE_DEMO_ROOT=demoTest`.

## Review and go-live checklist

1. Build a clean Production integration branch based on current `main`; do not merge the entire test/preparation branch because it contains test history and test-specific changes.
2. Inspect and isolate only the required Firebase Demo backend and frontend changes. Ensure Production uses `/demo`, while Test continues to use `/demoTest`; remove test-only registration pages from Production.
3. Confirm the Production Firebase `/demo` namespace is empty. Do not alter `/demoTest`.
4. Review Production Firebase rules before publishing them. Client writes must remain denied.
5. Review the Render environment-variable changes before setting them. Do not expose or request secrets in chat.
6. Verify the integration keeps Results and Super User Management on MongoDB and leaves old MongoDB Demo collections/models/routes/rules intact.
7. Present the exact file changes, branch, Firebase rule changes, and Render settings for user review.
8. Wait for explicit final go-live approval before changing Production Render settings, merging to `main`, publishing Production rules, or deploying.
9. After approval, verify fresh registration, approval, login, wallet, play debit/settlement, redeem workflow, and Super User/Results behavior. Do not run play tests unless the user asks.
