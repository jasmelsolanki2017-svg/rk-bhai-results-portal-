"use strict";

// One-time, additive migration: MongoDB Demo collections -> Firebase /demo.
// Safe by default: run without --apply for a dry-run. Never deletes MongoDB data.
require("dotenv").config();
const mongoose = require("mongoose");
const { getDatabase } = require("../lib/firebase-admin");

const ROOT = String(process.env.FIREBASE_DEMO_ROOT || "demo").replace(/^\/+|\/+$/g, "");
const APPLY = process.argv.includes("--apply");

function plain(doc) {
  const value = doc && typeof doc.toObject === "function" ? doc.toObject() : doc;
  const out = JSON.parse(JSON.stringify(value || {}));
  delete out.__v;
  if (out._id != null) out._id = String(out._id);
  if (out.playerId != null) out.playerId = String(out.playerId);
  return out;
}

async function main() {
  if (ROOT !== "demo") throw new Error('Safety stop: FIREBASE_DEMO_ROOT must be exactly "demo".');
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.MONGO_URL;
  if (!mongoUri) throw new Error("Mongo connection URI missing (MONGODB_URI / MONGO_URI / MONGO_URL).");
  await mongoose.connect(mongoUri);

  const collections = mongoose.connection.db;
  const [users, plays, transactions, redeems, settings] = await Promise.all([
    collections.collection("demoplayers").find({}).toArray(),
    collections.collection("demoplays").find({}).toArray(),
    collections.collection("demowallettransactions").find({}).toArray(),
    collections.collection("demoredeemrequests").find({}).toArray(),
    collections.collection("demogamesettings").findOne({ key: "global" })
  ]);

  const updates = {};
  const ids = new Set();
  for (const raw of users) {
    const p = plain(raw), uid = String(p._id || "");
    if (!uid || !p.mobile || !p.passwordHash) throw new Error("A Demo User is missing _id, mobile or passwordHash; stopping without writes.");
    if (ids.has(uid)) throw new Error("Duplicate Demo User ID in MongoDB.");
    ids.add(uid);
    const userRecord = { ...p }; delete userRecord._id;\n    updates[`demoUsers/${uid}`] = userRecord;
    updates[`demoMobileIndex/${String(p.mobile)}`] = uid;
  }
  for (const raw of plays) {
    const p = plain(raw), key = String(p._id || "");
    if (!key || !p.playerId) throw new Error("A Demo Play is missing _id or playerId; stopping without writes.");
    const playRecord = { ...p }; delete playRecord._id;\n    updates[`demoPlays/${key}`] = playRecord;
  }
  for (const raw of transactions) {
    const p = plain(raw), key = String(p._id || "");
    if (!key || !p.playerId) throw new Error("A wallet transaction is missing _id or playerId; stopping without writes.");
    const transactionRecord = { ...p }; delete transactionRecord._id;\n    updates[`demoTransactions/${key}`] = transactionRecord;
  }
  for (const raw of redeems) {
    const p = plain(raw), key = String(p._id || "");
    if (!key || !p.playerId) throw new Error("A Redeem Request is missing _id or playerId; stopping without writes.");
    const redeemRecord = { ...p }; delete redeemRecord._id;\n    updates[`demoRedeemRequests/${key}`] = redeemRecord;
  }
  if (settings) {
    const s = plain(settings);
    delete s._id;
    updates["demoGameSettings/global"] = s;
  }

  const db = getDatabase().ref(ROOT);
  const existing = (await db.once("value")).val() || {};
  if (Object.keys(existing).length) throw new Error("Safety stop: Firebase /demo is not empty. No data was changed; review the existing namespace before migration.");
  const collisions = Object.keys(updates).filter(path => {
    const parts = path.split("/");
    let node = existing;
    for (const part of parts) node = node && node[part];
    return node !== undefined && node !== null;
  });
  if (collisions.length) throw new Error(
    "Safety stop: Firebase already contains " + collisions.length +
    " target records (examples: " + collisions.slice(0, 5).join(", ") +
    "). No data was changed; reconcile before retrying."
  );

  const summary = {
    firebaseRoot: ROOT,
    mongoCounts: {
      users: users.length, plays: plays.length,
      transactions: transactions.length, redeemRequests: redeems.length,
      gameSettings: settings ? 1 : 0
    },
    firebasePathsToCreate: Object.keys(updates).length,
    mode: APPLY ? "APPLY" : "DRY RUN"
  };
  console.log(JSON.stringify(summary, null, 2));

  if (APPLY && Object.keys(updates).length) {
    await db.update(updates);
    const verify = (await db.once("value")).val() || {};
    const actual = {
      users: Object.keys(verify.demoUsers || {}).length,
      plays: Object.keys(verify.demoPlays || {}).length,
      transactions: Object.keys(verify.demoTransactions || {}).length,
      redeemRequests: Object.keys(verify.demoRedeemRequests || {}).length
    };
    console.log("Firebase verification:", JSON.stringify(actual));
    if (actual.users !== users.length || actual.plays !== plays.length ||
        actual.transactions !== transactions.length || actual.redeemRequests !== redeems.length) {
      throw new Error("Post-write count verification mismatch. MongoDB source remains untouched.");
    }
    console.log("Migration copied and count-verified. MongoDB source records were not deleted.");
  } else if (!APPLY) {
    console.log('Dry-run only. Re-run with "--apply" after backup and review.');
  }

  await mongoose.disconnect();
}

main().catch(async error => {
  console.error("Demo migration stopped:", error.message);
  try { await mongoose.disconnect(); } catch {}
  process.exitCode = 1;
});
