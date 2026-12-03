# Production Firebase Demo migration preparation

This branch is preparation only. It is not connected to the Production Render service and must not be merged until the MongoDB backup and cutover checklist are approved.

## Current architecture

- Production Render service stays on `main`.
- Published Results, Super User accounts, City assignments and portal/admin data stay in MongoDB.
- Demo Users, mobile index, wallet, plays, transactions, redeem requests and Demo Game settings move to Firebase Realtime Database under `/demo`.
- The test environment remains isolated under `/demoTest`.
- MongoDB Demo collections are retained after migration; this process never deletes or edits them.

## Required Production Render environment

Set only after reviewing the cutover:
- `FIREBASE_SERVICE_ACCOUNT_JSON`: server-only Firebase service-account JSON.
- `FIREBASE_DATABASE_URL`: `https://rk-bhai-results-portal-default-rtdb.asia-southeast1.firebasedatabase.app`
- `FIREBASE_DEMO_ROOT`: `demo`

Do not place service-account credentials in public HTML, GitHub, or chat.

## Migration script

File: `scripts/migrate-demo-mongo-to-firebase.js`

- Defaults to dry-run; no writes occur without `--apply`.
- Requires `FIREBASE_DEMO_ROOT=demo`.
- Reads MongoDB collections `demoplayers`, `demoplays`, `demowallettransactions`, `demoredeemrequests`, and `demogamesettings`.
- Preserves Mongo document IDs as Firebase keys, bcrypt password hashes, balances, statuses, timestamps, and player references.
- Refuses to run if the Firebase `/demo` namespace is not empty.
- Performs one additive Firebase multi-path update and verifies copied record counts.
- Never deletes or changes source MongoDB records.

Run first with no write flag:
```bash
node scripts/migrate-demo-mongo-to-firebase.js
```

Only after taking and verifying a MongoDB Atlas backup, reviewing dry-run counts, publishing the Production `/demo` rules, and receiving explicit cutover approval:
```bash
node scripts/migrate-demo-mongo-to-firebase.js --apply
```

## Cutover checklist

1. Take a MongoDB Atlas backup/snapshot and confirm it is restorable.
2. Confirm the Production Firebase `/demo` namespace is empty; keep `/demoTest` untouched.
3. Publish `database.rules.json` rules for both `demo` and `demoTest`. Client writes remain denied; users can read only their own profile and bounded own-history queries.
4. Configure the Production Render Firebase service-account variables and `FIREBASE_DEMO_ROOT=demo`.
5. Run the migration dry-run and compare all five source counts.
6. Run the migration with `--apply` once approved; verify copied counts.
7. Only then review and merge the app changes, deploy Production, and verify login, approval, wallet debit, settlement, redeem workflow and Super User reports.
8. Keep MongoDB Demo collections intact until a later, separately approved cleanup.

Never deploy this branch or run the migration against Production without the explicit cutover approval.
