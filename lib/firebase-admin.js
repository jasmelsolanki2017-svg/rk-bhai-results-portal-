"use strict";

const admin = require("firebase-admin");

let initialized = false;

function getFirebaseAdmin() {
  if (initialized) return admin;
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;

  if (!rawServiceAccount || !databaseURL) {
    throw new Error("Firebase Admin configuration missing. Set FIREBASE_SERVICE_ACCOUNT_JSON and FIREBASE_DATABASE_URL.");
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawServiceAccount);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }

  if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
    throw new Error("Firebase service account JSON is missing required credentials.");
  }

  if (admin.apps.length === 0) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      databaseURL
    });
  }

  initialized = true;
  return admin;
}

function getDatabase() {
  return getFirebaseAdmin().database();
}

module.exports = { getFirebaseAdmin, getDatabase };
