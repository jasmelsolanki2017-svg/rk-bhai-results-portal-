# Firebase Demo User storage

This branch moves Demo User records, Demo Plays, wallet transactions, redeem requests and game settings to Firebase Realtime Database. Published results, Super User accounts, city assignments and all other portal data remain in MongoDB.

## Render environment
Set these server-only environment variables on the Render web service:
- `FIREBASE_SERVICE_ACCOUNT_JSON`: complete Firebase service-account JSON (never commit this value).
- `FIREBASE_DATABASE_URL`: `https://rk-bhai-results-portal-default-rtdb.asia-southeast1.firebasedatabase.app`

The Firebase Admin SDK runs only in the Node server. Do not add Firebase service-account credentials or database write credentials to public HTML/JavaScript.

## Realtime Database rules
Import `database.rules.json` in Firebase Console → Realtime Database → Rules. All client reads and writes are denied; the trusted server Admin SDK accesses the database.

## Data layout
- `demoUsers/{uid}`: profile, bcrypt password hash, approval status and virtual wallet balance
- `demoMobileIndex/{mobile}`: unique mobile-to-user index
- `demoPlays/{playId}`: virtual plays and settlement status
- `demoTransactions/{transactionId}`: wallet ledger
- `demoRedeemRequests/{requestId}`: virtual-points redemption requests
- `demoGameSettings/global`: Demo Game limits and enable/disable setting

The previous Mongo Demo collections are intentionally not deleted by this migration. Keep them untouched until the Firebase branch has passed acceptance testing and a separate cleanup is approved.

## Validation before deployment
Run `node --check server.js` and `node --check routes/firebase-demo.js`, then test registration, pending approval, login, wallet debit, result settlement, refund, redeem approval, admin reports and the Chandigarh Super User reports. Deploy only after those tests pass.
