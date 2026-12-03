// Public Firebase Web SDK configuration for the RK Bhai Demo frontend.
// Security is enforced by Realtime Database Rules; this config is not a secret.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, signInWithCustomToken, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getDatabase, ref, get, query, orderByChild, equalTo, limitToLast } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyDvukObMUxxoeKf15qaf2xqgoVMl_NAGgA",
  authDomain: "rk-bhai-results-portal.firebaseapp.com",
  databaseURL: "https://rk-bhai-results-portal-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "rk-bhai-results-portal",
  storageBucket: "rk-bhai-results-portal.firebasestorage.app",
  messagingSenderId: "629778859831",
  appId: "1:629778859831:web:c69aadb4a90d17b1fb3cb2",
  measurementId: "G-WZJW4VJ15R"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const database = getDatabase(app);
export let FIREBASE_ROOT = sessionStorage.getItem("sattaking_demo_root") || "demo";
export { ref, get, query, orderByChild, equalTo, limitToLast, signOut };

export async function signInDemoWithServerToken(serverJwt, apiBase = "") {
  const response = await fetch(apiBase + "/api/demo/auth-token", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + serverJwt,
      "Content-Type": "application/json"
    },
    cache: "no-store",
    credentials: "omit"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.firebaseToken) {
    throw new Error(data.error || "Firebase authentication token नहीं मिला।");
  }
  FIREBASE_ROOT = data.firebaseRoot || "demo";
  sessionStorage.setItem("sattaking_demo_root", FIREBASE_ROOT);
  await signInWithCustomToken(auth, data.firebaseToken);
  return data.uid;
}
