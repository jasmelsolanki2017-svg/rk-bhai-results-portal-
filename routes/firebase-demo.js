"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { getFirebaseAdmin, getDatabase } = require("../lib/firebase-admin");

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const indiaDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const clean = v => String(v ?? "").trim();
// Treat the former City name as an alias so old Demo Plays stay in the renamed City's account.
const canonicalMarketKey = value => {
  const key = clean(value).toLowerCase().replace(/\s+/g, " ");
  if (["mirzapur", "mirzapur city", "ganganagar", "ganganagar city"].includes(key)) return "ganganagar city";
  return key;
};
const isSameMarket = (a, b) => canonicalMarketKey(a) === canonicalMarketKey(b);
const safe = (row, key) => row ? { ...row, _id: key } : null;

function createFirebaseDemoRoutes({ adminOnly, userOnly, demoRateLimit, User, City, Result }) {
  const router = express.Router();
  const adminRouter = express.Router();
  const userRouter = express.Router();
  const firebaseRoot = String(process.env.FIREBASE_DEMO_ROOT || "demo").replace(/^\/+|\/+$/g, "");
  if (!["demo", "demoTest"].includes(firebaseRoot)) throw new Error("FIREBASE_DEMO_ROOT must be either demo or demoTest.");
  const db = () => firebaseRoot ? getDatabase().ref(firebaseRoot) : getDatabase().ref();
  const usersRef = () => db().child("demoUsers");
  const playsRef = () => db().child("demoPlays");
  const txRef = () => db().child("demoTransactions");
  const redeemRef = () => db().child("demoRedeemRequests");
  const settingsRef = () => db().child("demoGameSettings/global");
  const AUTO_APPROVAL_DELAY_MS = 5000;
  const autoApprovalTimers = new Map();
  async function autoApprovalSettings() { return await read(settingsRef()) || {}; }
  async function approvePendingPlay(playId) {
    const ref = playsRef().child(playId);
    const result = await ref.transaction(current => {
      if (!current || clean(current.status).toUpperCase() !== "PENDING" || clean(current.adminReviewStatus).toUpperCase() === "NOT OK") return current;
      if (clean(current.adminReviewStatus).toUpperCase() === "OK") return current;
      return { ...current, adminReviewStatus: "OK", adminReviewedAt: now(), adminReviewSource: "AUTO" };
    });
    const saved = result.snapshot.val();
    return !!saved && clean(saved.status).toUpperCase() === "PENDING" && clean(saved.adminReviewStatus).toUpperCase() === "OK";
  }
  function scheduleAutoApproval(playId, delayMs = AUTO_APPROVAL_DELAY_MS) {
    const existing = autoApprovalTimers.get(playId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(async () => {
      autoApprovalTimers.delete(playId);
      try {
        const settings = await autoApprovalSettings();
        if (settings.autoApprovalEnabled !== true) return;
        const play = await read(playsRef().child(playId));
        if (!play || clean(play.status).toUpperCase() !== "PENDING") return;
        const dueAt = Date.parse(play.autoApprovalAt || "");
        if (Number.isFinite(dueAt) && dueAt > Date.now()) return scheduleAutoApproval(playId, dueAt - Date.now());
        await approvePendingPlay(playId);
      } catch (error) {
        console.error("Demo auto approval timer failed:", playId, error?.message || error);
        try { if ((await autoApprovalSettings()).autoApprovalEnabled === true) scheduleAutoApproval(playId, AUTO_APPROVAL_DELAY_MS); } catch (_) {}
      }
    }, Math.max(0, delayMs));
    if (timer.unref) timer.unref();
    autoApprovalTimers.set(playId, timer);
  }
  async function processAutoApprovalsOnStartup() {
    const settings = await autoApprovalSettings();
    if (settings.autoApprovalEnabled !== true) return { approved: 0, scheduled: 0 };
    const cutoff = Date.parse(settings.autoApprovalEnabledAt || "");
    const rows = list(await read(playsRef())).filter(play => clean(play.status).toUpperCase() === "PENDING");
    let approved = 0, scheduled = 0;
    for (const play of rows) {
      const createdAt = Date.parse(play.createdAt || "");
      const isOldPlay = !Number.isFinite(cutoff) || !Number.isFinite(createdAt) || createdAt < cutoff;
      const dueAt = Date.parse(play.autoApprovalAt || "");
      if (isOldPlay || !Number.isFinite(dueAt) || dueAt <= Date.now()) {
        if (await approvePendingPlay(play._id)) approved++;
      } else {
        scheduleAutoApproval(play._id, dueAt - Date.now());
        scheduled++;
      }
    }
    return { approved, scheduled };
  }
  // Fixed nine-market configuration: six public Main City markets and
  // three Superuser-owned markets. A missing/unapproved Superuser City must
  // never accidentally become available as a Main City market.
  const MAIN_DEMO_MARKETS = [
    "Disawar", "Delhi Bazar", "Shree Ganesh",
    "Faridabad", "Ghaziabad", "Gali"
  ];
  const SUPERUSER_DEMO_MARKETS = [
    "Chandigarh City", "Metro City", "Ganganagar City"
  ];
  async function approvedSuperCities() {
    const rows = await City.find({ status: "approved" }).select("cityName").lean();
    const approvedKeys = new Set(rows.map(row => canonicalMarketKey(row.cityName)).filter(Boolean));
    // Return only the three configured Superuser markets, using canonical
    // display names. This also maps the former Mirzapur City record to
    // Ganganagar City without creating a tenth market.
    return SUPERUSER_DEMO_MARKETS.filter(name => approvedKeys.has(canonicalMarketKey(name)));
  }

  async function allowedDemoMarkets(account) {
    const superCities = await approvedSuperCities();
    const permitted = Array.isArray(account?.allowedSuperCities) ? account.allowedSuperCities : [];
    const permittedKeys = new Set(permitted.map(canonicalMarketKey));
    return [
      ...MAIN_DEMO_MARKETS,
      ...superCities.filter(name => permittedKeys.has(canonicalMarketKey(name)))
    ];
  }
  const mobileKey = mobile => mobile;
  const read = async ref => (await ref.once("value")).val();
  const list = value => Object.entries(value || {}).map(([key, value]) => safe(value, key));
  const dateIndexFields = (playerId, date) => {
    const day = clean(date).slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(day) ? { playerDateKey: playerId + "|" + day, playerMonthKey: playerId + "|" + day.slice(0, 7) } : {};
  };
  const timestampIndexFields = (playerId, timestamp) => dateIndexFields(playerId, indiaDateFor(timestamp));
  const writeTx = async (playerId, type, amount, reason) => {
    const key = txRef().push().key, createdAt = now();
    await txRef().child(key).set({ playerId, type, amount, reason, createdAt, ...timestampIndexFields(playerId, createdAt) });
    return key;
  };
  // Prime RTDB's local cache before transactions so an initial null callback
  // cannot incorrectly abort a valid wallet or request update.
  const transactionWithSnapshot = async (ref, updater) => {
    const before = await read(ref);
    if (before === null || before === undefined) return { committed: false, snapshot: { val: () => null } };
    return ref.transaction(current => updater(current === null ? before : current));
  };
  // One mutually-exclusive wallet credit per Play (WIN reward OR refund).
  // The ledger uses a stable transaction key and create-if-absent semantics.
  async function creditPlayOnce({ playerId, playId, kind, amount, reason }) {
    if (!["settlement", "refund"].includes(kind)) throw new Error("Invalid Demo Play credit type");
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid Demo Play credit amount");
    const walletRef = usersRef().child(playerId), walletBefore = await read(walletRef);
    if (!walletBefore) throw new Error("Demo wallet missing for Play credit");
    const createdAt = now();
    const credit = await walletRef.transaction(current => {
      const account = current === null ? walletBefore : current;
      if (!account) return;
      const processed = account.processedPlayIds || {};
      const existing = processed[playId];
      if (existing && existing.kind !== "reversed") return account;
      // Respect markers written by older versions before introducing the unified marker.
      if (account.settledPlayIds?.[playId] || account.refundedPlayIds?.[playId]) return account;
      return {
        ...account,
        walletPoints: Number(account.walletPoints || 0) + amount,
        processedPlayIds: { ...processed, [playId]: { kind, amount, createdAt } },
        ...(kind === "settlement" ? { settledPlayIds: { ...(account.settledPlayIds || {}), [playId]: true } } : { refundedPlayIds: { ...(account.refundedPlayIds || {}), [playId]: true } })
      };
    });
    if (!credit.committed) throw new Error("Demo wallet credit transaction failed");
    const account = credit.snapshot.val();
    const processed = account?.processedPlayIds?.[playId];
    const legacySameKind = kind === "settlement" ? account?.settledPlayIds?.[playId] : account?.refundedPlayIds?.[playId];
    const legacyOtherKind = kind === "settlement" ? account?.refundedPlayIds?.[playId] : account?.settledPlayIds?.[playId];
    if (legacyOtherKind || (processed && (processed.kind !== kind || Number(processed.amount) !== amount))) {
      throw new Error("Demo Play already has a different wallet outcome; refusing duplicate credit");
    }
    const ledgerKey = (kind === "settlement" ? "settlement_" : "refund_") + playId;
    const ledgerRef = txRef().child(ledgerKey);
    const ledger = await ledgerRef.transaction(current => current || {
      playerId, type: "CREDIT", amount, reason, createdAt,
      ...timestampIndexFields(playerId, createdAt), playId, creditKind: kind
    });
    if (!ledger.committed || !ledger.snapshot.val()) throw new Error("Demo wallet ledger write failed");
    return { credited: !!processed || !legacySameKind, walletPoints: Number(account?.walletPoints || 0), ledgerKey };
  };
  async function playerAuth(req, res, next) {
    try {
      const header = String(req.get("Authorization") || "");
      const token = header.startsWith("Bearer ") ? header.slice(7) : "";
      if (!token) return res.status(401).json({ error: "Demo account में login करें।" });
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      if (payload.role !== "demo_player" || !payload.sub) return res.status(403).json({ error: "Demo access denied." });
      const player = await read(usersRef().child(payload.sub));
      if (!player || player.status !== "approved") return res.status(403).json({ error: "आपका Demo account approved नहीं है या बंद कर दिया गया है।" });
      req.demoPlayer = { id: payload.sub, name: player.name, mobile: player.mobile, walletPoints: Number(player.walletPoints || 0), numberRate: Number.isFinite(Number(player.numberRate)) && Number(player.numberRate) > 0 ? Number(player.numberRate) : 97, lineRate: Number.isFinite(Number(player.lineRate)) && Number(player.lineRate) > 0 ? Number(player.lineRate) : 9.7 };
      next();
    } catch (e) {
      if (e.status) return res.status(e.status).json({ error: e.message });
      return res.status(401).json({ error: "Demo session समाप्त हो गया। दोबारा login करें।" });
    }
  }
  const player = playerAuth;
  const noCache = (req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };
  const marketFallback = { "disawar":"05:00", "desawar":"05:00", "ganganagar city":"20:20", "ganganagar":"20:20", "delhi bazar":"15:15", "shree ganesh":"16:45", "shri ganesh":"16:45", "faridabad":"18:20", "chandigarh city":"20:30", "chandigarh":"20:30", "ghaziabad":"22:05", "gali":"00:05", "metro":"19:00", "metro city":"19:00" };
  function resultPublishedAt(result) {
    // Settlement requires an explicit publication timestamp. A record's
    // createdAt may be its draft/import time and must never authorize payout.
    return Date.parse(result?.publishedAt || "");
  }
  async function isPlayEligibleForResult(play, result) {
    // A play belongs to the first result of its own market published after
    // the play was placed. This deliberately allows the next calendar date:
    // a game placed after today's result must wait for the next market result.
    const playDate = clean(play?.playDate || indiaDateFor(play?.createdAt));
    const resultDate = indiaDateFor(result?.resultDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(playDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(resultDate) ||
        resultDate < playDate) return false;
    const playedAt = Date.parse(play?.createdAt || "");
    const publishedAt = resultPublishedAt(result);
    // A result must be genuinely published after this play and not before
    // the configured result time for that result's India calendar date.
    const marketTime = await getMarketTime(play?.market || result?.title);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(marketTime)) return false;
    const scheduledAt = Date.parse(resultDate + "T" + marketTime + ":00+05:30");
    return Number.isFinite(playedAt) &&
      Number.isFinite(publishedAt) &&
      Number.isFinite(scheduledAt) &&
      Date.now() >= scheduledAt &&
      publishedAt >= scheduledAt &&
      publishedAt <= Date.now() &&
      publishedAt > playedAt;
  }

  async function findEligibleResultForPlay(play, results) {
    const candidates = results
      .filter(row => isSameMarket(row.title, play.market))
      .sort((a, b) => resultPublishedAt(a) - resultPublishedAt(b));
    const eligible = [];
    for (const row of candidates) {
      if (!String(row.resultText || "").match(/\d{2}/g)?.length) continue;
      if (await isPlayEligibleForResult(play, row)) eligible.push(row);
    }
    if (!eligible.length) return null;
    // For a corrected result on the same market/date, the latest explicitly
    // published version supersedes the older value. Admin edits refresh
    // publishedAt, so an old incorrect result cannot block its correction.
    const firstDate = indiaDateFor(eligible[0].resultDate);
    const sameDate = eligible.filter(row => indiaDateFor(row.resultDate) === firstDate)
      .sort((a, b) => resultPublishedAt(b) - resultPublishedAt(a));
    return sameDate[0] || null;
  }

  async function getMarketTime(market) {
    const key = clean(market).toLowerCase();
    if (key === "ganganagar city" || key === "ganganagar") return "20:20";
    if (key === "chandigarh city" || key === "chandigarh") return "20:30";
    const settings = await read(settingsRef()) || {};
    const configured = settings.marketTimes && (settings.marketTimes[market] || settings.marketTimes[key]);
    const approved = await City.find({ status: "approved" }).select("cityName expectedTime").lean();
    const city = approved.find(item => clean(item.cityName).toLowerCase() === key);
    const raw = clean(configured || city?.expectedTime);
    const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampm) { let h = Number(ampm[1]) % 12; if (ampm[3].toUpperCase() === "PM") h += 12; return String(h).padStart(2,"0")+":"+ampm[2]; }
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : marketFallback[key] || "";
  }

  router.post("/register", demoRateLimit, async (req, res) => {
    try {
      const name = clean(req.body?.name), mobile = clean(req.body?.mobile).replace(/\D/g, "");
      const email = clean(req.body?.email).toLowerCase(), password = String(req.body?.password || "");
      if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "नाम 2 से 80 अक्षर में लिखें।" });
      if (!/^[6-9]\d{9}$/.test(mobile)) return res.status(400).json({ error: "सही 10 अंकों का मोबाइल नंबर लिखें।" });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Email सही लिखें या खाली छोड़ें।" });
      if (password.length < 8 || password.length > 100) return res.status(400).json({ error: "Password कम से कम 8 अक्षर का रखें।" });
      const passwordHash = await bcrypt.hash(password, 12);
      const indexRef = db().child("demoMobileIndex").child(mobile);
      const uid = id();
      const reserved = await indexRef.transaction(current => current === null ? uid : undefined);
      if (!reserved.committed) return res.status(409).json({ error: "इस मोबाइल नंबर से Demo account पहले से बना है।" });
      const timestamp = now();
      const account = { name, mobile, email, passwordHash, status: "approved", walletPoints: 500, createdAt: timestamp, approvedAt: timestamp };
      try {
        await usersRef().child(uid).set(account);
        await writeTx(uid, "CREDIT", 500, "नया Demo Wallet शुरू किया");
      } catch (e) {
        await indexRef.remove().catch(() => {});
        await usersRef().child(uid).remove().catch(() => {});
        throw e;
      }
      return res.status(201).json({ ok: true, status: "approved", message: "Registration सफल। आपका Demo account अपने-आप सक्रिय हो गया है। अब Login करें।" });
    } catch (e) { console.error("Firebase Demo registration:", e.message); return res.status(503).json({ error: "Firebase पर Registration पूरा नहीं हो पाया। Retry करें।" }); }
  });

  router.post("/login", demoRateLimit, async (req, res) => {
    try {
      const mobile = clean(req.body?.mobile).replace(/\D/g, ""), password = String(req.body?.password || "");
      const uid = await read(db().child("demoMobileIndex").child(mobile));
      const account = uid ? await read(usersRef().child(uid)) : null;
      if (!account || !(await bcrypt.compare(password, account.passwordHash || ""))) return res.status(401).json({ error: "मोबाइल नंबर या Password गलत है।" });
      if (account.status === "pending") return res.status(403).json({ status: "pending", error: "आपका account Admin approval का इंतजार कर रहा है।" });
      if (account.status === "rejected") return res.status(403).json({ status: "rejected", error: "आपका registration approve नहीं हुआ। Admin से संपर्क करें।" });
      if (account.status !== "approved") return res.status(403).json({ status: "disabled", error: "आपका Demo account बंद है। Admin से संपर्क करें।" });
      const token = jwt.sign({ role: "demo_player", sub: uid }, process.env.JWT_SECRET, { expiresIn: "12h" });
      return res.json({ ok: true, token, player: { id: uid, name: account.name, mobile: account.mobile } });
    } catch (e) { console.error("Firebase Demo login:", e.message); return res.status(503).json({ error: "Login सेवा अभी उपलब्ध नहीं है। Retry करें।" }); }
  });

  // Exchange the existing short-lived Demo JWT for a Firebase Auth custom token.
  // The browser can then read only its own Firebase records under database.rules.json.
  router.post("/auth-token", player, async (req, res) => {
    try {
      const admin = getFirebaseAdmin();
      const firebaseToken = await admin.auth().createCustomToken(req.demoPlayer.id, { role: "demo_player" });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ ok: true, firebaseToken, uid: req.demoPlayer.id, firebaseRoot });
    } catch (error) {
      console.error("Firebase Demo custom-token exchange failed:", error.message);
      return res.status(503).json({ error: "Firebase direct login अभी उपलब्ध नहीं है।" });
    }
  });

  router.get("/config", player, noCache, async (req, res) => {
    const s = await read(settingsRef()) || { enabled: true, minPoints: 1, maxPoints: 1000000 };
    res.json({ enabled: s.enabled !== false, minPoints: Number(s.minPoints || 1), maxPoints: Number(s.maxPoints || 1000000) });
  });
  router.get("/me", player, noCache, async (req, res) => {
    res.json({ ok: true, player: req.demoPlayer });
  });
  router.get("/markets", player, noCache, async (req, res) => {
    const account = await read(usersRef().child(req.demoPlayer.id));
    if (!account) return res.status(404).json({ error: "Demo account record नहीं मिला।" });
    res.json({ markets: await allowedDemoMarkets(account) });
  });
  router.get("/plays", player, noCache, async (req, res) => {
    const [p, all] = await Promise.all([read(usersRef().child(req.demoPlayer.id)), read(playsRef().orderByChild("playerId").equalTo(req.demoPlayer.id))]);
    res.json({ ok: true, walletPoints: Number(p?.walletPoints || 0), plays: list(all).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,200) });
  });
  router.get("/transactions", player, noCache, async (req, res) => {
    const rows = await read(txRef().orderByChild("playerId").equalTo(req.demoPlayer.id));
    res.json({ transactions: list(rows).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,200) });
  });
  router.get("/redeem-requests", player, noCache, async (req, res) => {
    const rows = await read(redeemRef().orderByChild("playerId").equalTo(req.demoPlayer.id));
    res.json({ requests: list(rows).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,100) });
  });
  router.post("/redeem-requests", player, async (req, res) => {
    const points = Number(req.body?.points);
    if (!Number.isSafeInteger(points) || points < 1 || points > 1000000) return res.status(400).json({ error: "1 से 10,00,000 तक पूरे Demo Points लिखें।" });
    const pRef = usersRef().child(req.demoPlayer.id);
    const p = await read(pRef);
    if (!p || points > Number(p.walletPoints || 0)) return res.status(400).json({ error: "आपके पास इतने उपलब्ध Demo Points नहीं हैं।" });
    const all = await read(redeemRef().orderByChild("playerId").equalTo(req.demoPlayer.id));
    if (list(all).some(x => ["PENDING","PROCESSING"].includes(x.status))) return res.status(409).json({ error: "आपकी एक Redeem Request पहले से Pending है। उसके निर्णय के बाद नई Request भेजें।" });
    const key = redeemRef().push().key, createdAt = now(), request = { playerId: req.demoPlayer.id, points, status: "PENDING", adminNote: "", createdAt, ...timestampIndexFields(req.demoPlayer.id, createdAt), reviewedAt: null };
    await redeemRef().child(key).set(request);
    res.status(201).json({ ok: true, request: safe(request, key), message: "Redeem Request Admin को भेज दी गई है।" });
  });

  router.post("/plays-whatsapp", player, async (req, res) => {
    let requestRef=null;
    try {
      const market=clean(req.body?.market),rawMessage=String(req.body?.rawMessage||"").slice(0,12000);
      const requestId=clean(req.body?.requestId);
      const selections=Array.isArray(req.body?.selections)?req.body.selections:[];
      if(!/^[A-Za-z0-9_-]{16,80}$/.test(requestId))return res.status(400).json({error:"Play Request ID सही नहीं है।"});
      if(market.length<2||market.length>80)return res.status(400).json({error:"सही Market चुनें।"});
      if(!selections.length||selections.length>1000)return res.status(400).json({error:"एक Play में 1 से 1000 entries ही सेव हो सकती हैं।"});
      const normalized=selections.map(x=>({number:clean(x?.number).padStart(2,"0"),points:Number(x?.points)}));
      if(normalized.some(x=>!/^[0-9]{2}$/.test(x.number)||Number(x.number)>99||!Number.isSafeInteger(x.points)||x.points<1||x.points>1000000))return res.status(400).json({error:"किसी नंबर या Points की वैल्यू गलत है।"});
      const total=normalized.reduce((sum,x)=>sum+x.points,0);
      if(!Number.isSafeInteger(total)||total<1||total>100000000)return res.status(400).json({error:"कुल Points सीमा से अधिक हैं।"});
      const accountRef=usersRef().child(req.demoPlayer.id),account=await read(accountRef);
      if(!account||account.status!=="approved")return res.status(403).json({error:"आपका Demo account approved नहीं है।"});
      const permittedMarkets=await allowedDemoMarkets(account);
      if(!permittedMarkets.some(name=>isSameMarket(name,market)))return res.status(403).json({error:"इस Market में Play करने की Admin Permission नहीं है।"});
      const setting=await read(settingsRef())||{enabled:true,minPoints:1,maxPoints:1000000};
      if(setting.enabled===false)return res.status(403).json({error:"Demo Game अभी Admin ने बंद किया है।"});
      if(normalized.some(x=>x.points<Number(setting.minPoints||1)||x.points>Number(setting.maxPoints||1000000)))return res.status(400).json({error:"किसी entry के Points Admin की तय सीमा से बाहर हैं।"});
      requestRef=db().child("demoWhatsAppRequests").child(req.demoPlayer.id).child(requestId);
      const reservation=await requestRef.transaction(current=>current||{status:"PROCESSING",createdAt:now()});
      const prior=reservation.snapshot.val();
      if(prior?.status==="DONE")return res.status(200).json(prior.response);
      if(!reservation.committed||prior?.status!=="PROCESSING")return res.status(409).json({error:"यह WhatsApp Play पहले से प्रोसेस हो रही है। Refresh करके Status जाँचें।"});
      const today=indiaDate(),resultTime=await getMarketTime(market);
      if(/^([01]\d|2[0-3]):[0-5]\d$/.test(resultTime)){
        const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date()).split(":").map(Number);
        const current=parts[0]*60+parts[1],[rh,rm]=resultTime.split(":").map(Number),closeAt=rh*60+rm-30;
        const [yy,mm,dd]=today.split("-").map(Number),dayStart=new Date(Date.UTC(yy,mm-1,dd)-330*60000);
        const special=".+*?^$()[]{}|"+String.fromCharCode(92);
        const escaped=[...market].map(ch=>special.includes(ch)?String.fromCharCode(92)+ch:ch).join("");
        const published=await Result.exists({title:new RegExp("^"+escaped+"$","i"),published:true,deleted:{$ne:true},resultDate:{$gte:dayStart,$lt:new Date(dayStart.getTime()+86400000)}});
        const isDelhiBazar=/^delhi\\s+bazar$/i.test(market.trim());
        // Only Delhi Bazar has the 30-minute pre-result play cutoff.
        const locked=isDelhiBazar&&!published&&(closeAt>=0?current>=closeAt:current>=1440+closeAt||current<rh*60+rm);
        if(locked){await requestRef.remove();return res.status(403).json({error:market+" का रिजल्ट आने से 30 मिनट पहले Play बंद है।"});}
      }
      // Prime Firebase RTDB's transaction cache with the account snapshot.
      // A direct transaction can receive an initial null locally and abort even
      // though the wallet was just read successfully above.
      let debitFailure="insufficient_points";
      const debit=await transactionWithSnapshot(accountRef,current=>{
        if(!current||current.status!=="approved"){debitFailure="account_unavailable";return;}
        const balance=Number(current.walletPoints);
        if(!Number.isSafeInteger(balance)||balance<0){debitFailure="invalid_wallet";return;}
        if(balance<total){debitFailure="insufficient_points";return;}
        debitFailure="";
        return {...current,walletPoints:balance-total};
      });
      if(!debit.committed){
        await requestRef.remove();
        const errors={
          account_unavailable:"आपका Demo account सक्रिय नहीं है। दोबारा Login करें।",
          invalid_wallet:"आपके Demo Wallet का Balance सही नहीं है। Admin से जाँच करवाएँ।",
          insufficient_points:"आपके Wallet में कुल "+total+" Points उपलब्ध नहीं हैं।"
        };
        return res.status(400).json({error:errors[debitFailure]||"Demo Wallet अपडेट नहीं हो पाया। कृपया दोबारा कोशिश करें।"});
      }
      const key=playsRef().push().key,stamp=now(),numberRate=Number(account.numberRate||97),lineRate=Number(account.lineRate||9.7);
      const rows=normalized.map(x=>({number:x.number,playType:"NUMBER",lineDigit:null,points:x.points,status:"PENDING",numberRate,lineRate}));
      const autoApprovalAt=setting.autoApprovalEnabled===true?new Date(Date.now()+AUTO_APPROVAL_DELAY_MS).toISOString():null;
      const group={playerId:req.demoPlayer.id,market,gameMode:"WHATSAPP",playType:"GROUP",number:rows[0].number,selections:rows,selectionCount:rows.length,points:total,totalPoints:total,status:"PENDING",playDate:today,playDateKey:today,...dateIndexFields(req.demoPlayer.id,today),result:"",createdAt:stamp,resolvedAt:null,entrySource:"WHATSAPP_DEMO_USER",rawMessage,...(autoApprovalAt?{autoApprovalAt}:{})};
      const response={ok:true,playId:key,count:rows.length,totalPoints:total,walletPoints:Number(debit.snapshot.val()?.walletPoints||0),message:"WhatsApp Demo Play सेव हो गई।"};
      try{
        await db().update({
          ["demoPlays/"+key]:group,
          ["demoTransactions/"+txRef().push().key]:{playerId:req.demoPlayer.id,type:"DEBIT",amount:total,reason:"WhatsApp Demo Play · "+market+" · "+rows.length+" entries · "+key,createdAt:stamp,...timestampIndexFields(req.demoPlayer.id,stamp)},
          ["demoWhatsAppRequests/"+req.demoPlayer.id+"/"+requestId]:{status:"DONE",createdAt:prior.createdAt||stamp,response}
        });
      }catch(error){
        await accountRef.transaction(current=>current?{...current,walletPoints:Number(current.walletPoints||0)+total}:current);
        await requestRef.remove().catch(()=>{});
        throw error;
      }
      if(autoApprovalAt)scheduleAutoApproval(key,AUTO_APPROVAL_DELAY_MS);
      response.walletPoints=Number((await read(accountRef))?.walletPoints||0);
      await requestRef.child("response").set(response);
      res.status(201).json(response);
    }catch(error){if(requestRef){const pending=await read(requestRef).catch(()=>null);if(pending?.status==="PROCESSING")await requestRef.remove().catch(()=>{});}console.error("Demo WhatsApp Play save failed:",error?.message||error);res.status(503).json({error:error?.message||"WhatsApp Play सेव नहीं हो पाई।"});}
  });

  router.post("/plays", player, async (req, res) => {
    const market = clean(req.body?.market);
    const gameMode = clean(req.body?.gameMode || "SINGLE").toUpperCase();
    if (!["SINGLE","ONLY_CROSSING","WITH_JODI_CROSSING","WITH_PALAT"].includes(gameMode)) return res.status(400).json({error:"गेम का प्रकार सही चुनें।"});
    const crossingDigits = Array.isArray(req.body?.crossingDigits) ? req.body.crossingDigits.map(clean) : [];
    const rawNumbers = Array.isArray(req.body?.numbers) ? req.body.numbers : [req.body?.number];
    let numbers = rawNumbers.filter(v=>v!==undefined&&v!==null&&clean(v)).map(v=>clean(v).padStart(2,"0"));
    const lines = (Array.isArray(req.body?.lines)?req.body.lines:[]).map(Number);
    if (gameMode === "ONLY_CROSSING" || gameMode === "WITH_JODI_CROSSING") {
      if (crossingDigits.length < 2 || crossingDigits.length > 10 || crossingDigits.some(x=>!/^\d$/.test(x)) || new Set(crossingDigits).size !== crossingDigits.length) return res.status(400).json({error:"Crossing के लिए 0 से 9 तक के 2–10 अलग-अलग अंक चुनें।"});
      numbers = [];
      for (const first of crossingDigits) for (const second of crossingDigits) {
        if (gameMode === "WITH_JODI_CROSSING" || first !== second) numbers.push(first + second);
      }
      if (lines.length) return res.status(400).json({error:"Crossing के साथ Line एंट्री नहीं जोड़ी जा सकती।"});
    }
    const points = Number(req.body?.points);
    const setting = await read(settingsRef()) || { enabled: true, minPoints: 1, maxPoints: 1000000 };
    if (setting.enabled === false) return res.status(403).json({ error: "Demo Game अभी Admin ने बंद किया है।" });
    if (market.length < 2 || market.length > 80) return res.status(400).json({ error: "सही मार्केट चुनें।" });
    const currentAccount = await read(usersRef().child(req.demoPlayer.id));
    if (!currentAccount || currentAccount.status !== "approved") return res.status(403).json({ error: "Demo account approved नहीं है।" });
    const permittedMarkets = await allowedDemoMarkets(currentAccount);
    if (!permittedMarkets.some(name => isSameMarket(name, market))) return res.status(403).json({ error: "इस City में Play करने की Admin Permission नहीं है।" });
    if (numbers.length+lines.length<1 || numbers.length+lines.length>100 || numbers.some(n=>!/^[0-9]{2}$/.test(n)||Number(n)>99) || lines.some(n=>!Number.isInteger(n)||n<1||n>9)) return res.status(400).json({ error: "00 से 99 के नंबर या 1 से 9 तक की सही लाइन चुनें।" });
    if (!Number.isSafeInteger(points)||points<Number(setting.minPoints||1)||points>Number(setting.maxPoints||1000000)) return res.status(400).json({ error: "हर नंबर/लाइन के Points सीमा सही रखें।" });
    const numberRate=Number(req.demoPlayer.numberRate||97),lineRate=Number(req.demoPlayer.lineRate||9.7);
    const selections=[...numbers.map(number=>({number,playType:"NUMBER",lineDigit:null,points,status:"PENDING",numberRate,lineRate})),...lines.map(lineDigit=>({number:String(lineDigit).padStart(2,"0"),playType:"LINE",lineDigit,points,status:"PENDING",numberRate,lineRate}))];
    const total=points*selections.length;
    if (!Number.isSafeInteger(total)||total>100000000) return res.status(400).json({error:"कुल Points सीमा से अधिक हैं।"});
    const today=indiaDate(); let date=today; const resultTime=await getMarketTime(market);
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(resultTime)) {
      const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date()).split(":").map(Number);
      const current=parts[0]*60+parts[1],[rh,rm]=resultTime.split(":").map(Number),closeAt=rh*60+rm-30;
      const [yy,mm,dd]=date.split("-").map(Number),dayStart=new Date(Date.UTC(yy,mm-1,dd)-330*60000);
      const special=".+*?^$()[]{}|"+String.fromCharCode(92); const escaped=[...market].map(ch=>special.includes(ch)?String.fromCharCode(92)+ch:ch).join("");
      const published=await Result.exists({title:new RegExp("^"+escaped+"$","i"),published:true,deleted:{$ne:true},resultDate:{$gte:dayStart,$lt:new Date(dayStart.getTime()+86400000)}});
      // After today's result is published, new plays target the next result day.
      if(published) date=indiaDateFor(new Date(dayStart.getTime()+86400000));
      const isDelhiBazar=/^delhi\\s+bazar$/i.test(market.trim());
        // Only Delhi Bazar has the 30-minute pre-result play cutoff.
        const locked=isDelhiBazar&&!published&&(closeAt>=0?current>=closeAt:current>=1440+closeAt||current<rh*60+rm);
      if(locked)return res.status(403).json({error:market+" का रिजल्ट आने से 30 मिनट पहले Play बंद है। रिजल्ट प्रकाशित होते ही यह Market फिर खुल जाएगा।"});
    }
    const pRef=usersRef().child(req.demoPlayer.id),walletBefore=await read(pRef);
    if(!walletBefore)return res.status(404).json({error:"Demo account record नहीं मिला। दोबारा Login करें।"});
    let debitCheck="not_checked";
    const debit=await pRef.transaction(p=>{
      const current=p===null?walletBefore:p;
      if(!current){debitCheck="user_missing";return;}
      if(String(current.status||"").toLowerCase()!=="approved"){debitCheck="not_approved";return;}
      const balance=Number(current.walletPoints);
      if(!Number.isFinite(balance)){debitCheck="invalid_wallet";return;}
      if(balance<total){debitCheck="insufficient_points";return;}
      debitCheck="ready";return {...current,walletPoints:balance-total};
    });
    if(!debit.committed){
      const messages={user_missing:"Demo account record नहीं मिला।",not_approved:"आपका Demo account approved नहीं है।",invalid_wallet:"Wallet Points सही नहीं हैं।",insufficient_points:"आपके पास कुल "+total+" Points उपलब्ध नहीं हैं।"};
      return res.status(400).json({error:messages[debitCheck]||"Demo Wallet update नहीं हो पाया।"});
    }
    const key=playsRef().push().key,stamp=now();
    const labels=selections.map(x=>x.playType==="LINE"?"Line "+x.lineDigit:x.number);
    const autoApprovalAt = setting.autoApprovalEnabled === true ? new Date(Date.now() + AUTO_APPROVAL_DELAY_MS).toISOString() : null;
    const group={playerId:req.demoPlayer.id,market,gameMode,crossingDigits:gameMode==="SINGLE"?[]:crossingDigits,playType:"GROUP",number:selections[0].number,lineDigit:null,selections,selectionCount:selections.length,points:total,totalPoints:total,status:"PENDING",playDate:date,playDateKey:date,...dateIndexFields(req.demoPlayer.id,date),result:"",createdAt:stamp,resolvedAt:null,...(autoApprovalAt?{autoApprovalAt}:{})};
    try{
      await db().update({
        ["demoPlays/"+key]:group,
        ["demoTransactions/"+txRef().push().key]:{playerId:req.demoPlayer.id,type:"DEBIT",amount:total,reason:"Demo Play · "+market+" · "+gameMode+" · "+labels.join(", ")+" · Group",createdAt:stamp,...timestampIndexFields(req.demoPlayer.id,stamp)}
      });
    }catch(e){await pRef.transaction(p=>p?{...p,walletPoints:Number(p.walletPoints||0)+total}:p);throw e;}
    if (autoApprovalAt) scheduleAutoApproval(key, AUTO_APPROVAL_DELAY_MS);
    res.status(201).json({ok:true,walletPoints:Number(debit.snapshot.val().walletPoints),count:selections.length,totalPoints:total,gameMode,groupId:key});
  });

  router.post("/settle", player, async (req,res) => {
    // Check all of this player's pending plays; the result may arrive on any later date.
    const [account,playerRows]=await Promise.all([
      read(usersRef().child(req.demoPlayer.id)),
      read(playsRef().orderByChild("playerId").equalTo(req.demoPlayer.id))
    ]);
    const pending=list(playerRows).filter(x=>x.status==="PENDING").slice(0,500);
    const markets=[...new Set(pending.map(x=>x.market))];
    const results=markets.length?await Result.find({published:true,deleted:{$ne:true},title:{$in:markets}}).select("title resultText resultDate createdAt publishedAt").lean():[];
    for(const play of pending){
      const result=await findEligibleResultForPlay(play,results);
      if(result) await settleOne(play._id,play,result);
    }
    const [updatedAccount,updatedRows]=await Promise.all([
      read(usersRef().child(req.demoPlayer.id)),
      read(playsRef().orderByChild("playerId").equalTo(req.demoPlayer.id))
    ]);
    res.setHeader("Cache-Control","no-store").json({
      ok:true,walletPoints:Number(updatedAccount?.walletPoints||0),
      plays:list(updatedRows).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,200)
    });
  });
  function indiaDateFor(value){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));}
  async function settleOne(key,p,result){
    const stamp=now(),pRef=usersRef().child(p.playerId),playRef=playsRef().child(key);
    const approvalSettings=await autoApprovalSettings();
    if(approvalSettings.autoApprovalEnabled===true&&clean(p.status).toUpperCase()==="PENDING"){
      const dueAt=Date.parse(p.autoApprovalAt||"");
      if(Number.isFinite(dueAt)&&dueAt>Date.now())await new Promise(resolve=>setTimeout(resolve,dueAt-Date.now()));
      const latestSettings=await autoApprovalSettings();
      if(latestSettings.autoApprovalEnabled===true){
        await approvePendingPlay(key);
        p=await read(playRef)||p;
      }
    }
    // Manual mode keeps the existing Admin-review-before-settlement behavior.
    // Unreviewed / pending review plays are automatically rejected and refunded.
    if(p.adminReviewStatus!=="OK"){
      const amount=Number(p.totalPoints??p.points??(Array.isArray(p.selections)?p.selections.reduce((sum,x)=>sum+Number(x.points||0),0):0));
      await creditPlayOnce({playerId:p.playerId,playId:key,kind:"refund",amount,reason:"Auto NOT OK refund · Admin approval pending · "+p.market});
      const rejectedSelections=(Array.isArray(p.selections)?p.selections:[]).map(x=>({...x,status:"NOT OK",result:String(result.resultText||"")}));
      const settlementAudit={market:clean(result.title),resultDate:clean(result.resultDate),resultText:String(result.resultText||""),publishedAt:result.publishedAt||null,resultId:String(result._id||""),outcome:"REFUND"};
      await playRef.transaction(current=>current&&current.status==="PENDING"?{...current,selections:rejectedSelections,status:"NOT OK",adminReviewStatus:"NOT OK",adminReviewReason:"AUTO_REJECTED_NO_ADMIN_OK",result:String(result.resultText||""),refundedPoints:amount,settlementAudit,resolvedAt:stamp}:current);
      return;
    }
    const pairs=String(result.resultText||"").match(/\d{2}/g)||[], selections=Array.isArray(p.selections)&&p.selections.length?p.selections:[{number:p.number,playType:p.playType,lineDigit:p.lineDigit,points:p.points,status:p.status}];
    const evaluated=selections.map(item=>{
      const isLine=item.playType==="LINE",win=isLine?pairs.some(x=>x.endsWith(String(item.lineDigit))):pairs.includes(String(item.number).padStart(2,"0"));
      const stake=Number(item.points||0),multiplier=Number(isLine?(item.lineRate??p.lineRate??9.7):(item.numberRate??p.numberRate??97)),reward=win?stake*multiplier:0;
      return {...item,status:win?"WIN":"NO MATCH",result:String(result.resultText||""),reward};
    });
    const reward=evaluated.reduce((sum,x)=>sum+Number(x.reward||0),0),stake=evaluated.reduce((sum,x)=>sum+Number(x.points||0),0);
    const allDone=evaluated.every(x=>x.status!=="PENDING"),status=allDone?(evaluated.some(x=>x.status==="WIN")?"WIN":"NO MATCH"):"PENDING";
    if(reward){
      await creditPlayOnce({playerId:p.playerId,playId:key,kind:"settlement",amount:reward,reason:"Winning reward · "+p.market+" · "+evaluated.filter(x=>x.status==="WIN").map(x=>x.playType==="LINE"?"Line "+x.lineDigit:x.number).join(", ")});
    }
    const settlementAudit={market:clean(result.title),resultDate:clean(result.resultDate),resultText:String(result.resultText||""),publishedAt:result.publishedAt||null,resultId:String(result._id||""),outcome:status};
    await playRef.transaction(current=>current&&current.status==="PENDING"?{...current,selections:evaluated.map(({reward,...x})=>x),status,result:String(result.resultText||""),rewardPoints:reward,settlementAudit,resolvedAt:stamp}:current);
  }

  router.get("/notifications",player,noCache,async(req,res)=>{
    const [tx,plays]=await Promise.all([read(txRef().orderByChild("playerId").equalTo(req.demoPlayer.id)),read(playsRef().orderByChild("playerId").equalTo(req.demoPlayer.id))]);
    const notifications=[...list(tx).map(x=>({title:x.type==="CREDIT"?"Wallet में Points जुड़े":"Wallet से Points कटे",detail:x.reason+" · "+x.amount+" Points",createdAt:x.createdAt})),...list(plays).filter(x=>["WIN","NO MATCH"].includes(x.status)).map(x=>({title:x.status==="WIN"?"आपकी Demo Play जीत गई":"Demo Play का Result आ गया",detail:x.market+" · "+x.number+" · "+x.status,createdAt:x.resolvedAt||x.createdAt}))].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,50);
    res.json({notifications});
  });
  router.get("/leaderboard",player,noCache,async(req,res)=>{
    const all=await read(usersRef()), rows=list(all).filter(x=>x.status==="approved").sort((a,b)=>Number(b.walletPoints||0)-Number(a.walletPoints||0)).slice(0,20);
    res.json({leaderboard:rows.map((x,i)=>({rank:i+1,name:x.name,points:Number(x.walletPoints||0)}))});
  });
  router.get("/results",player,noCache,async(req,res)=>{
    const results=await Result.find({published:true,deleted:{$ne:true}}).select("title resultText resultDate").sort({resultDate:-1}).limit(100).lean();
    res.json({results});
  });

  adminRouter.get("/demo-game-settings",adminOnly,async(req,res)=>{
    const settings=await read(settingsRef())||{enabled:true,minPoints:1,maxPoints:1000000};
    const names=["Disawar","Delhi Bazar","Shree Ganesh","Faridabad","Chandigarh City","Ghaziabad","Gali","Metro City"];
    const marketTimes={};
    for(const name of names)marketTimes[name]=await getMarketTime(name);
    res.setHeader("Cache-Control","no-store").json({...settings,marketTimes});
  });
  adminRouter.get("/demo-auto-approval",adminOnly,async(req,res)=>{
    const settings=await autoApprovalSettings();
    res.setHeader("Cache-Control","no-store").json({enabled:settings.autoApprovalEnabled===true});
  });
  adminRouter.patch("/demo-auto-approval",adminOnly,async(req,res)=>{
    if(typeof req.body?.enabled!=="boolean")return res.status(400).json({error:"Auto Approval का ON/OFF विकल्प सही नहीं है।"});
    const enabled=req.body.enabled,stamp=now();
    await settingsRef().update({autoApprovalEnabled:enabled,autoApprovalEnabledAt:enabled?stamp:null,autoApprovalUpdatedAt:stamp});
    if(!enabled){
      return res.setHeader("Cache-Control","no-store").json({ok:true,enabled:false,approved:0,message:"Auto Approval बंद है। अब नई Plays पहले की तरह Manual Approval में रहेंगी।"});
    }
    try{
      const result=await processAutoApprovalsOnStartup();
      return res.setHeader("Cache-Control","no-store").json({ok:true,enabled:true,...result,message:"Auto Approval चालू है। पुराने Pending Plays OK किए जा रहे हैं और नई Plays 5 सेकंड बाद OK होंगी।"});
    }catch(error){
      console.error("Enable Demo Auto Approval failed:",error?.message||error);
      return res.status(503).json({error:"Auto Approval चालू सेव हो गया, लेकिन पुराने Pending Plays का Approval पूरा नहीं हुआ। दोबारा ON करके Retry करें।"});
    }
  });
  adminRouter.patch("/demo-game-settings",adminOnly,async(req,res)=>{
    const old=await read(settingsRef())||{};
    const next={enabled:typeof req.body?.enabled==="boolean"?req.body.enabled:old.enabled!==false,minPoints:Number(req.body?.minPoints??old.minPoints??1),maxPoints:Number(req.body?.maxPoints??old.maxPoints??1000000),marketTimes:req.body?.marketTimes||old.marketTimes||{},autoApprovalEnabled:old.autoApprovalEnabled===true,autoApprovalEnabledAt:old.autoApprovalEnabledAt||null,updatedAt:now()};
    if(!Number.isSafeInteger(next.minPoints)||!Number.isSafeInteger(next.maxPoints)||next.minPoints<1||next.minPoints>next.maxPoints||next.maxPoints>1000000) return res.status(400).json({error:"Points सीमा सही रखें।"});
    await settingsRef().set(next);res.json(next);
  });
  adminRouter.get("/demo-players",adminOnly,async(req,res)=>{
    try{
      const allowedStatuses=["pending","approved","rejected","disabled"];
      const status=String(req.query.status||"ALL").toLowerCase();
      if(status!=="all"&&!allowedStatuses.includes(status))return res.status(400).json({error:"Status filter सही नहीं है।"});
      const search=clean(req.query.search).slice(0,80).toLocaleLowerCase("en");
      const pageSize=10,requestedPage=Math.max(1,Math.min(1000000,Number.parseInt(req.query.page,10)||1));
      const rows=list(await read(usersRef())).filter(p=>(status==="all"||p.status===status)&&(!search||[p.name,p.mobile,p.email].some(v=>String(v||"").toLocaleLowerCase("en").includes(search)))).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
      const total=rows.length,pages=Math.max(1,Math.ceil(total/pageSize)),page=Math.min(requestedPage,pages);
      const superCities = await approvedSuperCities();
      const items=rows.slice((page-1)*pageSize,page*pageSize).map(p=>({...p,passwordHash:undefined,allowedSuperCities:Array.isArray(p.allowedSuperCities)?p.allowedSuperCities:[]}));
      res.setHeader("Cache-Control","no-store").json({items,total,page,pageSize,pages,superCities});
    }catch(error){console.error("Admin Firebase Demo users list failed:",error?.message||error);res.status(503).json({error:"Firebase से Demo Users की सूची नहीं आ सकी। Retry करें।"});}
  });
  adminRouter.get("/demo-players/options",adminOnly,async(req,res)=>{
    try{const rows=list(await read(usersRef())).sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));res.setHeader("Cache-Control","no-store").json(rows.map(p=>({_id:p._id,name:p.name,mobile:p.mobile})));}
    catch(error){console.error("Admin Firebase Demo user options failed:",error?.message||error);res.status(503).json({error:"Demo User विकल्प लोड नहीं हो सके।"});}
  });
  adminRouter.post("/demo-players/reset-all",adminOnly,async(req,res)=>{
    if(req.body?.confirmation!=="DELETE ALL DEMO USERS")return res.status(400).json({error:"Reset confirmation missing."});
    const [u,p,t,r]=await Promise.all([read(usersRef()),read(playsRef()),read(txRef()),read(redeemRef())]);
    const deletes={};
    for(const key of Object.keys(u||{})){const m=u[key]?.mobile;if(m)deletes["demoMobileIndex/"+m]=null;deletes["demoUsers/"+key]=null;}
    for(const key of Object.keys(p||{}))deletes["demoPlays/"+key]=null;
    for(const key of Object.keys(t||{}))deletes["demoTransactions/"+key]=null;
    for(const key of Object.keys(r||{}))deletes["demoRedeemRequests/"+key]=null;
    await db().update(deletes);
    res.json({ok:true,deleted:{players:Object.keys(u||{}).length,plays:Object.keys(p||{}).length,walletTransactions:Object.keys(t||{}).length,redeemRequests:Object.keys(r||{}).length},message:"All Demo User records deleted. Demo game settings preserved."});
  });
  // Backfill composite player/date indexes lazily for one player. This is a one-time
  // per-player read of their own records; subsequent daily/monthly views are indexed.
  // One-time global date index for city-wise reports. Older records may have
  // only createdAt; derive their India date without changing their play data.
  async function ensureCityReportDateIndex() {
    const flagRef = settingsRef().child("cityReportDateIndexVersion");
    if (await read(flagRef) === 2) return;
    const all = await read(playsRef()) || {};
    let updates = {};
    for (const [key, row] of Object.entries(all)) {
      const date = clean(row?.playDate) || (row?.createdAt ? indiaDateFor(row.createdAt) : "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || row.playDateKey === date) continue;
      updates["demoPlays/" + key + "/playDateKey"] = date;
      if (Object.keys(updates).length >= 300) {
        await db().update(updates);
        updates = {};
      }
    }
    if (Object.keys(updates).length) await db().update(updates);
    await flagRef.set(2);
  }
  async function ensurePlayerDateIndexes(playerId, player) {
    if (player?.dateIndexesReady === true) return;
    const [plays, transactions, redeems] = await Promise.all([
      read(playsRef().orderByChild("playerId").equalTo(playerId)),
      read(txRef().orderByChild("playerId").equalTo(playerId)),
      read(redeemRef().orderByChild("playerId").equalTo(playerId))
    ]);
    const updates = {};
    const addIndexes = (collection, rows, getDate) => {
      for (const [key, row] of Object.entries(rows || {})) {
        const date = getDate(row);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) continue;
        const fields = dateIndexFields(playerId, date);
        if (row.playerDateKey !== fields.playerDateKey) updates[collection + "/" + key + "/playerDateKey"] = fields.playerDateKey;
        if (row.playerMonthKey !== fields.playerMonthKey) updates[collection + "/" + key + "/playerMonthKey"] = fields.playerMonthKey;
      }
    };
    addIndexes("demoPlays", plays, row => row.playDate || indiaDateFor(row.createdAt));
    addIndexes("demoTransactions", transactions, row => indiaDateFor(row.createdAt));
    addIndexes("demoRedeemRequests", redeems, row => indiaDateFor(row.createdAt));
    if (Object.keys(updates).length) await db().update(updates);
    await usersRef().child(playerId).child("dateIndexesReady").set(true);
  }

  adminRouter.get("/demo-players/:id/account",adminOnly,async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    try {
      const playerId=clean(req.params.id),date=clean(req.query.date);
      if(!/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
      const [year,month,day]=date.split("-").map(Number),check=new Date(Date.UTC(year,month-1,day));
      if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)return res.status(400).json({error:"सही तारीख चुनें।"});
      const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error("Firebase से खाता डेटा आने में समय लग रहा है। कृपया दोबारा खोलें।")),20000));
      const load=async()=>{
        const p=await read(usersRef().child(playerId));
        if(!p)return {missing:true};
        await ensurePlayerDateIndexes(playerId, p);
        const dateKey=playerId+"|"+date;
        const [plays,transactions,redeemRequests]=await Promise.all([
          read(playsRef().orderByChild("playerDateKey").equalTo(dateKey)),
          read(txRef().orderByChild("playerDateKey").equalTo(dateKey)),
          read(redeemRef().orderByChild("playerDateKey").equalTo(dateKey))
        ]);
        return {
          player:safe({...p,passwordHash:undefined},playerId),
          date,
          plays:list(plays),
          transactions:list(transactions),
          redeemRequests:list(redeemRequests)
        };
      };
      const data=await Promise.race([load(),timeout]);
      if(data.missing)return res.status(404).json({error:"Demo User नहीं मिला।"});
      return res.json(data);
    } catch(error) {
      console.error("Admin Firebase Demo account load failed:",error?.message||error);
      return res.status(503).json({error:error?.message||"Firebase से Demo User का खाता लोड नहीं हो पाया।"});
    }
  });
  adminRouter.get("/demo-players/:id/ledger",adminOnly,async(req,res)=>{
    const month=clean(req.query.month);if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return res.status(400).json({error:"सही महीना चुनें।"});
    const playerId=clean(req.params.id),p=await read(usersRef().child(playerId));if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    await ensurePlayerDateIndexes(playerId, p);
    const monthKey=playerId+"|"+month;
    const [plays,tx]=await Promise.all([
      read(playsRef().orderByChild("playerMonthKey").equalTo(monthKey)),
      read(txRef().orderByChild("playerMonthKey").equalTo(monthKey))
    ]);
    const rows=list(plays).sort((a,b)=>a.playDate.localeCompare(b.playDate)||a.market.localeCompare(b.market));
    const markets=new Map(),totals={plays:0,staked:0,returned:0,wins:0,losses:0,pending:0,net:0};
    for(const x of rows){
      const selections=Array.isArray(x.selections)&&x.selections.length?x.selections:[{number:x.number,playType:x.playType,lineDigit:x.lineDigit,points:x.points,status:x.status}],stake=selections.reduce((n,v)=>n+Number(v.points||0),0),returned=selections.reduce((n,v)=>n+(v.status==="WIN"?Number(v.points||0)*Number(v.playType==="LINE"?(v.lineRate??x.lineRate??9.7):(v.numberRate??x.numberRate??97)):v.status==="NOT OK"?Number(v.points||0):0),0),wins=selections.filter(v=>v.status==="WIN").length,losses=selections.filter(v=>v.status==="NO MATCH").length,pending=selections.filter(v=>v.status==="PENDING").length;
      const m=x.market||"अन्य";if(!markets.has(m))markets.set(m,{market:m,days:new Map(),totals:{plays:0,staked:0,returned:0,wins:0,losses:0,pending:0,net:0}});
      const group=markets.get(m);if(!group.days.has(x.playDate))group.days.set(x.playDate,{date:x.playDate,plays:0,staked:0,returned:0,wins:0,losses:0,pending:0,net:0,details:[]});
      const detail={selections,points:stake,status:x.status,result:x.result,createdAt:x.createdAt};group.days.get(x.playDate).details.push(detail);
      for(const row of [group.days.get(x.playDate),group.totals,totals]){row.plays+=selections.length;row.staked+=stake;row.returned+=returned;row.wins+=wins;row.losses+=losses;row.pending+=pending;row.net=row.returned-row.staked;}
    }
    const txRows=list(tx).map(x=>({date:indiaDateFor(x.createdAt),type:x.type,amount:x.amount,reason:String(x.reason||"").replace(/^Demo Play\s*·\s*/i,"")}));
    res.json({ok:true,player:{name:p.name,mobile:p.mobile},month,totals,markets:[...markets.values()].map(x=>({...x,days:[...x.days.values()]})),walletTransactions:txRows});
  });
  adminRouter.patch("/demo-players/:id/city-permissions",adminOnly,async(req,res)=>{
    const ref=usersRef().child(req.params.id),p=await read(ref);
    if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    if(!Array.isArray(req.body?.allowedSuperCities))return res.status(400).json({error:"City Permission सूची सही नहीं है।"});
    const superCities=await approvedSuperCities();
    const requested=[...new Set(req.body.allowedSuperCities.map(clean).filter(Boolean))];
    if(requested.some(name=>!superCities.some(city=>canonicalMarketKey(city)===canonicalMarketKey(name))))return res.status(400).json({error:"केवल approved Superuser City की Permission दी जा सकती है।"});
    const normalized=superCities.filter(city=>requested.some(name=>canonicalMarketKey(name)===canonicalMarketKey(city)));
    await ref.update({allowedSuperCities:normalized,cityPermissionUpdatedAt:now()});
    res.setHeader("Cache-Control","no-store").json({ok:true,player:{id:req.params.id,name:p.name,allowedSuperCities:normalized}});
  });
  adminRouter.patch("/demo-players/:id/rates",adminOnly,async(req,res)=>{
    const numberRate=Number(req.body?.numberRate),lineRate=Number(req.body?.lineRate);
    if(!Number.isFinite(numberRate)||numberRate<0.01||numberRate>100000||Math.abs(Math.round(numberRate*100)/100-numberRate)>1e-8)return res.status(400).json({error:"Number Rate 0.01 से 100000 तक, अधिकतम 2 दशमलव में रखें।"});
    if(!Number.isFinite(lineRate)||lineRate<0.01||lineRate>100000||Math.abs(Math.round(lineRate*100)/100-lineRate)>1e-8)return res.status(400).json({error:"Line Rate 0.01 से 100000 तक, अधिकतम 2 दशमलव में रखें।"});
    const ref=usersRef().child(req.params.id),p=await read(ref);if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    await ref.update({numberRate,lineRate,rateUpdatedAt:now()});
    res.setHeader("Cache-Control","no-store");res.json({ok:true,player:{id:req.params.id,name:p.name,numberRate,lineRate}});
  });
  adminRouter.patch("/demo-players/:id",adminOnly,async(req,res)=>{
    const ref=usersRef().child(req.params.id),p=await read(ref);if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    const status=clean(req.body?.status);if(!["pending","approved","rejected","disabled"].includes(status))return res.status(400).json({error:"Invalid Demo User status"});
    const next={...p,status,approvedAt:status==="approved"?(p.approvedAt||now()):p.approvedAt};await ref.set(next);res.json({ok:true});
  });
  adminRouter.post("/demo-players/:id/points",adminOnly,async(req,res)=>{
    const amount=Number(req.body?.points),note=clean(req.body?.note||req.body?.reason).slice(0,200);
    if(!Number.isSafeInteger(amount)||amount===0||Math.abs(amount)>1000000)return res.status(400).json({error:"1 से 10,00,000 तक पूरे Points लिखें।"});
    if(amount<0&&!note)return res.status(400).json({error:"Points काटने का कारण / Note लिखना जरूरी है।"});
    const ref=usersRef().child(req.params.id),change=await transactionWithSnapshot(ref,p=>p&&Number(p.walletPoints||0)+amount>=0?{...p,walletPoints:Number(p.walletPoints||0)+amount}:undefined);
    if(!change.committed)return res.status(400).json({error:"Wallet balance पर्याप्त नहीं या User नहीं मिला।"});
    const reason=amount<0?"Admin Points Deduction · "+note:(note||"Admin wallet adjustment");
    await writeTx(req.params.id,amount>0?"CREDIT":"DEBIT",Math.abs(amount),reason);
    res.json({ok:true,player:{name:change.snapshot.val().name,walletPoints:change.snapshot.val().walletPoints},deducted:amount<0?Math.abs(amount):0,note});
  });
  adminRouter.delete("/demo-players/:id",adminOnly,async(req,res)=>{
    const ref=usersRef().child(req.params.id),p=await read(ref);if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    const [plays,tx,redeems]=await Promise.all([read(playsRef().orderByChild("playerId").equalTo(req.params.id)),read(txRef().orderByChild("playerId").equalTo(req.params.id)),read(redeemRef().orderByChild("playerId").equalTo(req.params.id))]);
    const updates={["demoUsers/"+req.params.id]:null,["demoMobileIndex/"+p.mobile]:null};
    for(const key of Object.keys(plays||{}))updates["demoPlays/"+key]=null;for(const key of Object.keys(tx||{}))updates["demoTransactions/"+key]=null;for(const key of Object.keys(redeems||{}))updates["demoRedeemRequests/"+key]=null;
    await db().update(updates);res.json({ok:true});
  });
  adminRouter.get("/city-number-report",adminOnly,async(req,res)=>{
    const date=clean(req.query.date)||indiaDate(),requestedCity=clean(req.query.city);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
    const approvedCities=await City.find({status:"approved"}).select("cityName userId").lean();
    if(!approvedCities.length)return res.status(404).json({error:"कोई approved Super User City नहीं मिली।"});
    const city=approvedCities.find(x=>clean(x.cityName).toLowerCase()===requestedCity.toLowerCase())||(!requestedCity?approvedCities[0]:null);
    if(!city)return res.status(404).json({error:"इस नाम की approved Super User City नहीं मिली।"});
    const superUser=city.userId?await User.findById(city.userId).select("name username").lean():null;
    const market=clean(city.cityName);
    await ensureCityReportDateIndex();
    const [indexedRows, directRows] = await Promise.all([
      read(playsRef().orderByChild("playDateKey").equalTo(date)),
      read(playsRef().orderByChild("playDate").equalTo(date))
    ]);
    const candidates = new Map();
    for (const row of [...list(indexedRows), ...list(directRows)]) candidates.set(row._id, row);
    const rows=[...candidates.values()].filter(x=>isSameMarket(x.market, market)&&["PENDING","WIN","NO MATCH"].includes(clean(x.status).toUpperCase()));
    const grouped=new Map();
    for(const play of rows){
      const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
      for(const item of items){
        const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE",number=String(item.number??"").trim(),digit=Number(item.lineDigit);
        if(isLine&&(!Number.isInteger(digit)||digit<0||digit>9))continue;
        if(!isLine&&!/^\d{2}$/.test(number))continue;
        const status=clean(item.status||play.status).toUpperCase(),points=Number(item.points??play.points??0),key=isLine?"LINE:"+digit:"NUMBER:"+number;
        if(!Number.isFinite(points)||points<=0)continue;
        const label=isLine?"Line "+digit:"Number "+number,multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
        if(!grouped.has(key))grouped.set(key,{key,label,number:isLine?String(digit):number,playType:isLine?"LINE":"NUMBER",totalPoints:0,pendingPoints:0,winningPoints:0,plays:0,users:new Set()});
        const row=grouped.get(key);row.totalPoints+=points;
        if(status==="PENDING"){row.pendingPoints+=points;row.winningPoints+=points*multiplier;}
        else if(status==="WIN")row.winningPoints+=points*multiplier;
        row.plays++;if(play.playerId)row.users.add(String(play.playerId));
      }
    }
    const numbers=[...grouped.values()].map(row=>({label:row.label,number:row.number,playType:row.playType,totalPoints:row.totalPoints,pendingPoints:row.pendingPoints,winningPoints:Math.round(row.winningPoints*100)/100,plays:row.plays,users:row.users.size})).sort((a,b)=>b.totalPoints-a.totalPoints||a.label.localeCompare(b.label,"en",{numeric:true}));
    // Match the Super User panel: calculate Net only from settled WIN / NO MATCH selections.
    let pendingPoints=0,settledPoints=0,returnedPoints=0,actualNet=0;
    for(const play of rows){
      const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
      for(const item of items){
        const status=clean(item.status||play.status).toUpperCase();
        if(!["PENDING","WIN","NO MATCH"].includes(status))continue;
        const stake=Number(item.points??play.points??0);
        if(!Number.isFinite(stake)||stake<=0)continue;
        if(status==="PENDING"){pendingPoints+=stake;continue;}
        settledPoints+=stake;
        if(status==="WIN"){
          const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE";
          const multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
          const reward=stake*multiplier;
          returnedPoints+=reward;actualNet+=reward-stake;
        }else actualNet-=stake;
      }
    }
    // Simulate each possible two-digit result using the same NUMBER/LINE win rules as settlement.
    // Settled outcomes remain fixed; only still-pending selections are simulated.
    const scenarioResults=Array.from({length:100},(_,n)=>{
      const result=String(n).padStart(2,"0");let net=actualNet;
      for(const play of rows){
        const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
        for(const item of items){
          if(clean(item.status||play.status).toUpperCase()!=="PENDING")continue;
          const stake=Number(item.points??play.points??0);if(!Number.isFinite(stake)||stake<=0)continue;
          const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE";
          const wins=isLine?result.endsWith(String(item.lineDigit)):String(item.number??play.number??"").padStart(2,"0")===result;
          const multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
          net+=wins?stake*multiplier-stake:-stake;
        }
      }
      return {number:result,netProfitLoss:Math.round(net*100)/100};
    });
    res.setHeader("Cache-Control","no-store").json({ok:true,market,date,availableCities:approvedCities.map(x=>x.cityName),superUser:superUser?{name:superUser.name||superUser.username,username:superUser.username}:null,numbers,scenarioResults,totals:{numbers:numbers.length,points:numbers.reduce((s,x)=>s+x.totalPoints,0),winningPoints:Math.round(numbers.reduce((s,x)=>s+x.winningPoints,0)*100)/100,plays:numbers.reduce((s,x)=>s+x.plays,0),pendingPoints,settledPoints,returnedPoints:Math.round(returnedPoints*100)/100,actualNet:Math.round(actualNet*100)/100}});
  });
  adminRouter.post("/demo-plays/settle-all",adminOnly,async(req,res)=>{
    try{
      const result=await settlePendingResults();
      res.setHeader("Cache-Control","no-store").json({ok:true,...result,message:"सभी उपलब्ध प्रकाशित Results के आधार पर Pending Demo Plays का मिलान पूरा हुआ।"});
    }catch(error){
      console.error("Manual all-user Demo settlement failed:",error.message);
      res.status(503).json({error:"Settlement पूरा नहीं हो पाया। दोबारा Retry करें।"});
    }
  });
  adminRouter.get("/demo-plays",adminOnly,async(req,res)=>{
    const status=clean(req.query.status)||"PENDING",date=clean(req.query.date);
    if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
    const source=date?await playsRef().orderByChild("playDate").equalTo(date).once("value"):await playsRef().once("value");
    const rows=list(source.val());
    const plays=rows.filter(x=>(!status||status==="ALL"||x.status===status)&&!(status==="PENDING"&&clean(x.adminReviewStatus).toUpperCase()==="OK")).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,500);
    const players=await read(usersRef());res.json({plays:plays.map(x=>({...x,playerId:{_id:x.playerId,name:players?.[x.playerId]?.name||"Deleted User",mobile:players?.[x.playerId]?.mobile||""}}))});
  });
  adminRouter.post("/demo-plays/:id/ok",adminOnly,async(req,res)=>{
    const ref=playsRef().child(req.params.id),play=await read(ref);
    if(!play)return res.status(404).json({error:"Play नहीं मिली।"});
    if(play.status!=="PENDING")return res.status(409).json({error:"यह Play अब Pending नहीं है।"});
    const updated=await ref.transaction(current=>current&&current.status==="PENDING"?{...current,adminReviewStatus:"OK",adminReviewedAt:now()}:current);
    const saved=updated.snapshot.val();
    if(!updated.committed||saved?.adminReviewStatus!=="OK")return res.status(409).json({error:"Play review update नहीं हो पाया।"});
    const account=await read(usersRef().child(play.playerId));
    res.json({ok:true,reviewStatus:"OK",player:{name:account?.name||"Demo User"}});
  });
  adminRouter.post("/demo-plays/:id/not-ok",adminOnly,async(req,res)=>{
    const ref=playsRef().child(req.params.id),play=await read(ref);
    if(!play)return res.status(404).json({error:"Play नहीं मिली।"});
    if(play.status!=="PENDING")return res.status(409).json({error:"यह Play पहले ही settle हो चुकी है।"});
    const wallet=usersRef().child(play.playerId),walletBefore=await read(wallet);
    if(!walletBefore)return res.status(404).json({error:"Demo User Wallet नहीं मिला।"});
    const amount=Number(play.totalPoints??play.points??0),alreadyRefunded=!!walletBefore.refundedPlayIds?.[req.params.id];
    const credit=await transactionWithSnapshot(wallet,current=>{
      const refunded=current.refundedPlayIds||{};if(refunded[req.params.id])return current;
      return {...current,walletPoints:Number(current.walletPoints||0)+amount,refundedPlayIds:{...refunded,[req.params.id]:true}};
    });
    if(!credit.committed)return res.status(404).json({error:"Demo User Wallet update नहीं हो पाया।"});
    const didRefund=!alreadyRefunded&&!!credit.snapshot.val()?.refundedPlayIds?.[req.params.id];
    if(didRefund){const createdAt=now();await txRef().child("refund_"+req.params.id).set({playerId:play.playerId,type:"CREDIT",amount,reason:"Not OK refund · "+play.market,createdAt,...timestampIndexFields(play.playerId,createdAt)});}
    await ref.transaction(current=>current&&current.status==="PENDING"?{...current,status:"NOT OK",adminReviewStatus:"NOT OK",adminReviewedAt:now(),selections:Array.isArray(current.selections)?current.selections.map(x=>({...x,status:"NOT OK"})):current.selections,resolvedAt:now()}:current);
    const account=credit.snapshot.val();res.json({ok:true,refunded:didRefund?amount:0,player:{name:account?.name||"Demo User",walletPoints:Number(account?.walletPoints||0)}});
  });
  // Audited reversal for an incorrect Demo Play settlement.
  adminRouter.post("/demo-plays/:id/undo-settlement",adminOnly,async(req,res)=>{
    const playId=clean(req.params.id);
    if(!/^[A-Za-z0-9_-]{8,}$/.test(playId))return res.status(400).json({error:"Play ID सही नहीं है।"});
    const playRef=playsRef().child(playId);
    const claim=await transactionWithSnapshot(playRef,current=>{
      if(!current||!["WIN","NO MATCH"].includes(clean(current.status).toUpperCase())||current.settlementReversal?.status==="COMPLETE")return;
      return {...current,status:"REVERSAL_PROCESSING",settlementReversal:{status:"PROCESSING",startedAt:now(),startedBy:"ADMIN"}};
    });
    if(!claim.committed)return res.status(409).json({error:"यह Play settled नहीं है, पहले से reverse हो चुकी है, या किसी दूसरी कार्रवाई में है।"});
    const current=claim.snapshot.val(),walletRef=usersRef().child(clean(current.playerId));
    let walletReversed=false;
    try{
      const walletBefore=await read(walletRef);
      if(!walletBefore)throw new Error("Demo User Wallet नहीं मिला।");
      const expected=Number(current.rewardPoints||0),marker=walletBefore.processedPlayIds?.[playId];
      if(!Number.isSafeInteger(expected)||expected<0)throw new Error("Play का reward amount verify नहीं हो पाया।");
      if(expected>0&&(!marker||marker.kind!=="settlement"||Number(marker.amount)!==expected))throw new Error("Wallet credit marker और Play reward में mismatch है। कोई रकम नहीं बदली गई; Manual audit जरूरी है।");
      const reversalKey="settlement_reversal_"+playId,reversalRef=txRef().child(reversalKey),existing=await read(reversalRef);
      if(existing?.status==="COMPLETE")throw new Error("इस Play का Wallet reversal पहले ही हो चुका है।");
      const createdAt=now();
      await reversalRef.transaction(value=>value||{playerId:current.playerId,playId,type:"DEBIT",amount:expected,reason:"Admin correction · Wrong settlement reversed · "+clean(current.market),createdAt,...timestampIndexFields(current.playerId,createdAt),status:"PROCESSING"});
      if(expected>0){
        const debit=await transactionWithSnapshot(walletRef,account=>{
          if(!account)return;
          const processed=account.processedPlayIds||{},entry=processed[playId],balance=Number(account.walletPoints||0);
          if(!entry||entry.kind!=="settlement"||Number(entry.amount)!==expected||!Number.isSafeInteger(balance)||balance<expected)return;
          const next={...account,walletPoints:balance-expected,processedPlayIds:{...processed,[playId]:{...entry,kind:"reversed",reversedAt:createdAt,reversedAmount:expected}}};
          if(account.settledPlayIds?.[playId])next.settledPlayIds={...account.settledPlayIds,[playId]:false};
          return next;
        });
        if(!debit.committed)throw new Error("Wallet में credited winning amount verify नहीं हुआ या balance पर्याप्त नहीं है।");
      }
      walletReversed=true;
      await reversalRef.update({status:"COMPLETE",completedAt:now()});
      const updated=await playRef.transaction(row=>row&&row.status==="REVERSAL_PROCESSING"?{
        ...row,status:"PENDING",result:"",rewardPoints:0,resolvedAt:null,
        selections:Array.isArray(row.selections)?row.selections.map(item=>({...item,status:"PENDING",result:"",reward:0})):row.selections,
        settlementReversal:{status:"COMPLETE",amount:expected,completedAt:now(),previousSettlement:row.settlementAudit||null},
        settlementCorrectionHistory:[...(Array.isArray(row.settlementCorrectionHistory)?row.settlementCorrectionHistory:[]),{action:"UNDO_SETTLEMENT",previousStatus:row.status,previousResult:row.result||"",previousAudit:row.settlementAudit||null,amount:expected,createdAt}]
      }:row);
      if(!updated.committed||updated.snapshot.val()?.status!=="PENDING")throw new Error("Wallet reversal हो गया, लेकिन Play status update verify नहीं हुआ। Admin audit जरूरी है।");
      const account=await read(walletRef);
      res.setHeader("Cache-Control","no-store").json({ok:true,reversed:expected,player:{name:account?.name||"Demo User",walletPoints:Number(account?.walletPoints||0)},message:"गलत Settlement reverse हुआ। Play अब Pending है; अगला eligible प्रकाशित Result इसे settle करेगा।"});
    }catch(error){
      await playRef.transaction(row=>row&&row.status==="REVERSAL_PROCESSING"?{...row,status:walletReversed?"REVERSAL_REPAIR_REQUIRED":current.status,settlementReversal:{...(row.settlementReversal||{}),status:walletReversed?"REPAIR_REQUIRED":"FAILED",error:String(error.message||"").slice(0,240),failedAt:now()}}:row);
      res.status(409).json({error:error.message||"Settlement reversal पूरा नहीं हो पाया।"});
    }
  });
  adminRouter.get("/demo-redeem-requests",adminOnly,async(req,res)=>{
    const status=clean(req.query.status||"ALL").toUpperCase();
    const rows=list(await read(redeemRef())).filter(x=>status==="ALL"||x.status===status).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    const players=await read(usersRef());res.setHeader("Cache-Control","no-store").json({requests:rows.map(x=>({...x,player:{_id:x.playerId,name:players?.[x.playerId]?.name||"",mobile:players?.[x.playerId]?.mobile||""}}))});
  });
  adminRouter.patch("/demo-redeem-requests/:id",adminOnly,async(req,res)=>{
    const ref=redeemRef().child(req.params.id),action=clean(req.body?.action||req.body?.status).toUpperCase();
    if(!["APPROVE","REJECT","APPROVED","REJECTED"].includes(action))return res.status(400).json({error:"Invalid redeem action"});
    const status=["APPROVE","APPROVED"].includes(action)?"APPROVED":"REJECTED";
    const claim=await transactionWithSnapshot(ref,r=>r&&r.status==="PENDING"?{...r,status:"PROCESSING"}:undefined);
    if(!claim.committed)return res.status(409).json({error:"Redeem request पहले ही process हो चुकी है।"});
    const current=claim.snapshot.val();
    if(status==="APPROVED"){
      const wallet=usersRef().child(current.playerId);
      const debit=await transactionWithSnapshot(wallet,u=>u&&Number(u.walletPoints||0)>=Number(current.points||0)?{...u,walletPoints:Number(u.walletPoints||0)-Number(current.points||0)}:undefined);
      if(!debit.committed){
        await ref.transaction(r=>r&&r.status==="PROCESSING"?{...r,status:"PENDING"}:r);
        return res.status(409).json({error:"User के Wallet में अब requested Points उपलब्ध नहीं हैं।"});
      }
      await writeTx(current.playerId,"DEBIT",Number(current.points||0),"Redeem request approved");
    }
    const final=await transactionWithSnapshot(ref,r=>r&&r.status==="PROCESSING"?{...r,status,adminNote:clean(req.body?.adminNote??req.body?.note).slice(0,200),reviewedAt:now()}:r);
    res.json({ok:true,request:safe(final.snapshot.val(),req.params.id)});
  });

  userRouter.get("/city-number-report",userOnly,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,status:"approved"}).select("_id cityName").lean();
    if(!city)return res.status(403).json({error:"आपकी City approved नहीं है।"});
    const market=clean(city.cityName),date=clean(req.query.date)||indiaDate();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
    await ensureCityReportDateIndex();
    // Match the Admin report: include indexed legacy records and direct playDate records.
    // ensureCityReportDateIndex also backfills the date key from createdAt for older Plays.
    const [indexedRows, directRows] = await Promise.all([
      read(playsRef().orderByChild("playDateKey").equalTo(date)),
      read(playsRef().orderByChild("playDate").equalTo(date))
    ]);
    const candidates = new Map();
    for (const row of [...list(indexedRows), ...list(directRows)]) candidates.set(row._id, row);
    const rows=[...candidates.values()].filter(x=>
      isSameMarket(x.market, market) &&
      ["PENDING","WIN","NO MATCH"].includes(clean(x.status).toUpperCase())
    );
    const grouped=new Map();
    for(const play of rows){
      const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
      for(const item of items){
        const status=clean(item.status||play.status).toUpperCase();
        if(!["PENDING","WIN","NO MATCH"].includes(status))continue;
        const line=clean(item.playType||play.playType).toUpperCase()==="LINE",number=String(item.number||"").trim(),digit=Number(item.lineDigit);
        if(line&&(!Number.isInteger(digit)||digit<0||digit>9))continue;
        if(!line&&!/^\d{2}$/.test(number))continue;
        const points=Number(item.points??play.points??0);if(!Number.isFinite(points)||points<=0)continue;
        const key=line?"LINE:"+digit:"NUMBER:"+number,label=line?"Line "+digit:"Number "+number,multiplier=Number(line?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
        if(!grouped.has(key))grouped.set(key,{label,number:line?String(digit):number,playType:line?"LINE":"NUMBER",totalPoints:0,pendingPoints:0,returnPoints:0,plays:0});
        const row=grouped.get(key);row.totalPoints+=points;row.plays++;
        if(status==="PENDING"){row.pendingPoints+=points;row.returnPoints+=points*multiplier;}
        else if(status==="WIN")row.returnPoints+=points*multiplier;
      }
    }
    const numbers=[...grouped.values()].map(x=>({...x,returnPoints:Math.round(x.returnPoints*100)/100})).sort((a,b)=>b.totalPoints-a.totalPoints||a.label.localeCompare(b.label,"en",{numeric:true}));
    // Match the Super User panel's settled-only Profit/Loss calculation.
    // Pending selections are excluded; WIN earns its saved rate and NO MATCH loses its stake.
    let pendingPoints=0,returnedPoints=0,actualNet=0,settledPoints=0;
    for(const play of rows){
      const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
      for(const item of items){
        const status=clean(item.status||play.status).toUpperCase();
        if(!["PENDING","WIN","NO MATCH"].includes(status))continue;
        const stake=Number(item.points??play.points??0);
        if(!Number.isFinite(stake)||stake<=0)continue;
        if(status==="PENDING"){pendingPoints+=stake;continue;}
        settledPoints+=stake;
        if(status==="WIN"){
          const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE";
          const multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
          const reward=stake*multiplier;
          returnedPoints+=reward;actualNet+=reward-stake;
        }else actualNet-=stake;
      }
    }

    const userGroups=new Map();
    for(const play of rows){
      const playerId=clean(play.playerId)||"unknown";
      if(!userGroups.has(playerId))userGroups.set(playerId,{playerId,totalPoints:0,settledReturn:0,bets:[]});
      const userRow=userGroups.get(playerId);
      const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
      for(const item of items){
        const status=clean(item.status||play.status).toUpperCase();
        if(!["PENDING","WIN","NO MATCH"].includes(status))continue;
        const explicit=Number(item.points);
        const groupTotal=Number(play.totalPoints??play.points??0);
        const stake=Number.isFinite(explicit)&&explicit>0?explicit:(items.length>1?groupTotal/items.length:groupTotal);
        if(!Number.isFinite(stake)||stake<=0)continue;
        const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE";
        const multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
        userRow.totalPoints+=stake;
        if(status==="WIN")userRow.settledReturn+=stake*multiplier;
        userRow.bets.push({playType:isLine?"LINE":"NUMBER",number:String(item.number??play.number??""),lineDigit:Number(item.lineDigit??(isLine?String(item.number??"").slice(-1):NaN)),points:stake,status,rate:multiplier});
      }
    }
    const playerIds=[...userGroups.keys()].filter(x=>x!=="unknown");
    const playerRows=await Promise.all(playerIds.map(async playerId=>[playerId,await read(usersRef().child(playerId))]));
    const playerNames=new Map(playerRows.map(([playerId,p])=>[playerId,p?.name||"Demo User"]));
    const userBets=[...userGroups.values()].map(x=>({playerId:x.playerId,playerName:playerNames.get(x.playerId)||"Demo User",totalPoints:Math.round(x.totalPoints*100)/100,settledReturn:Math.round(x.settledReturn*100)/100,bets:x.bets})).sort((a,b)=>b.totalPoints-a.totalPoints||a.playerName.localeCompare(b.playerName,"en"));
    // Project every possible two-digit result; settled outcomes stay fixed.
    const scenarioResults=Array.from({length:100},(_,n)=>{
      const result=String(n).padStart(2,"0");let userNet=actualNet;
      for(const play of rows){
        const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
        for(const item of items){
          if(clean(item.status||play.status).toUpperCase()!=="PENDING")continue;
          const explicit=Number(item.points),groupTotal=Number(play.totalPoints??play.points??0);const stake=Number.isFinite(explicit)&&explicit>0?explicit:(items.length>1?groupTotal/items.length:groupTotal);if(!Number.isFinite(stake)||stake<=0)continue;
          const isLine=clean(item.playType||play.playType).toUpperCase()==="LINE";
          const wins=isLine?result.endsWith(String(item.lineDigit??item.number??"").slice(-1)):String(item.number??play.number??"").padStart(2,"0")===result;
          const multiplier=Number(isLine?(item.lineRate??play.lineRate??9.7):(isSameMarket(play.market,"Chandigarh City")?97:(item.numberRate??play.numberRate??97)));
          userNet+=wins?stake*multiplier-stake:-stake;
        }
      }
      return {number:result,cityProfitLoss:Math.round(-userNet*100)/100};
    });
    res.setHeader("Cache-Control","no-store").json({ok:true,market,date,numbers,userBets,scenarioResults,totals:{points:numbers.reduce((s,x)=>s+x.totalPoints,0),plays:numbers.reduce((s,x)=>s+x.plays,0),numbers:numbers.length,pendingPoints,settledPoints,returnedPoints,actualNet}});
  });
  // Super Users can refund only pending gameplay from their own approved City.
  // City is always resolved from the authenticated session, never from request data.
  userRouter.get("/city-pending-plays",userOnly,noCache,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,status:"approved"}).select("_id cityName").lean();
    if(!city)return res.status(403).json({error:"आपकी City approved नहीं है।"});
    const date=clean(req.query.date)||indiaDate();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
    const market=clean(city.cityName).toLowerCase();
    // Use the same legacy-date index as the City Points report. Older Plays may
    // have createdAt/playDateKey but no playDate, and a global 300-row cap can
    // hide this City's entries when several Cities have activity on the same day.
    await ensureCityReportDateIndex();
    const [indexedRows,directRows]=await Promise.all([
      read(playsRef().orderByChild("playDateKey").equalTo(date)),
      read(playsRef().orderByChild("playDate").equalTo(date))
    ]);
    const candidates=new Map();
    for(const row of [...list(indexedRows),...list(directRows)])candidates.set(row._id,row);
    const rows=[...candidates.values()]
      .filter(x=>isSameMarket(x.market, market))
      .sort((a,b)=>Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0));
    const playerIds=[...new Set(rows.map(x=>clean(x.playerId)).filter(Boolean))];
    const players=await Promise.all(playerIds.map(async playerId=>[playerId,await read(usersRef().child(playerId))]));
    const names=new Map(players.map(([playerId,p])=>[playerId,p?.name||"Demo User"]));
    res.json({ok:true,market:city.cityName,date,plays:rows.map(x=>({...x,playerName:names.get(x.playerId)||"Demo User"}))});
  });

  userRouter.post("/demo-plays/:id/ok",userOnly,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,status:"approved"}).select("_id cityName").lean();
    if(!city)return res.status(403).json({error:"आपकी City approved नहीं है।"});
    const playId=clean(req.params.id);
    if(!/^[A-Za-z0-9_-]{8,}$/.test(playId))return res.status(400).json({error:"Play ID सही नहीं है।"});
    const ref=playsRef().child(playId),play=await read(ref);
    if(!play)return res.status(404).json({error:"Gameplay नहीं मिली।"});
    if(!isSameMarket(play.market, city.cityName))return res.status(403).json({error:"आप केवल अपनी assigned City का Gameplay OK कर सकते हैं।"});
    if(clean(play.status).toUpperCase()!=="PENDING")return res.status(409).json({error:"सिर्फ Pending Gameplay को OK किया जा सकता है।"});
    if(clean(play.adminReviewStatus).toUpperCase()==="NOT OK")return res.status(409).json({error:"यह Gameplay पहले ही Not OK हो चुकी है।"});
    const updated=await transactionWithSnapshot(ref,current=>{
      if(!current||clean(current.status).toUpperCase()!=="PENDING"||clean(current.adminReviewStatus).toUpperCase()==="NOT OK")return;
      return {...current,adminReviewStatus:"OK",adminReviewedAt:now(),superUserApprovedBy:String(req.portalUserId),superUserApprovedCity:String(city._id)};
    });
    if(!updated.committed||clean(updated.snapshot.val()?.adminReviewStatus).toUpperCase()!=="OK")return res.status(409).json({error:"Gameplay OK नहीं हो पाई; Refresh करके Status जाँचें।"});
    res.setHeader("Cache-Control","no-store").json({ok:true,reviewStatus:"OK",playId});
  });

  userRouter.post("/demo-plays/:id/not-ok",userOnly,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,status:"approved"}).select("_id cityName").lean();
    if(!city)return res.status(403).json({error:"आपकी City approved नहीं है।"});
    const playId=clean(req.params.id);
    if(!/^[A-Za-z0-9_-]{8,}$/.test(playId))return res.status(400).json({error:"Play ID सही नहीं है।"});
    const ref=playsRef().child(playId),play=await read(ref);
    if(!play)return res.status(404).json({error:"Gameplay नहीं मिली।"});
    if(clean(play.market).toLowerCase()!==clean(city.cityName).toLowerCase())return res.status(403).json({error:"आप केवल अपनी assigned City का Gameplay Not OK कर सकते हैं।"});
    if(clean(play.status).toUpperCase()!=="PENDING")return res.status(409).json({error:"सिर्फ Pending Gameplay को Not OK किया जा सकता है।"});
    if(clean(play.adminReviewStatus).toUpperCase()==="OK")return res.status(409).json({error:"यह Gameplay पहले ही OK हो चुकी है; अब Not OK/Refund नहीं कर सकते।"});
    const playerId=clean(play.playerId),wallet=usersRef().child(playerId),walletBefore=await read(wallet),wasRefunded=!!walletBefore?.refundedPlayIds?.[playId];
    if(!walletBefore)return res.status(404).json({error:"Demo User Wallet नहीं मिला।"});
    const amount=Number(play.totalPoints??play.points??0);
    if(!Number.isSafeInteger(amount)||amount<=0)return res.status(409).json({error:"इस Gameplay के Refund Points सही नहीं हैं।"});
    const claim=await transactionWithSnapshot(ref,current=>{
      if(!current)return;
      const status=clean(current.status).toUpperCase();
      const started=Date.parse(current.refundStartedAt||"");
      const processingIsStale=!Number.isFinite(started)||Date.now()-started>120000;
      if(status==="PENDING"&&clean(current.adminReviewStatus).toUpperCase()!=="OK")return {...current,status:"REFUND_PROCESSING",refundStartedAt:now(),refundStartedBy:String(req.portalUserId)};
      if(status==="REFUND_PROCESSING"&&processingIsStale&&clean(current.adminReviewStatus).toUpperCase()!=="OK")return {...current,status:"REFUND_PROCESSING",refundStartedAt:now(),refundStartedBy:String(req.portalUserId)};
      return;
    });
    if(!claim.committed)return res.status(409).json({error:"यह Gameplay किसी दूसरी कार्रवाई में है या पहले ही settle हो चुकी है।"});
    let credit;
    try{
      credit=await transactionWithSnapshot(wallet,current=>{
        if(!current)return;
        const refunded=current.refundedPlayIds||{};
        if(refunded[playId])return current;
        const balance=Number(current.walletPoints);
        if(!Number.isSafeInteger(balance)||balance<0||!Number.isSafeInteger(balance+amount))return;
        return {...current,walletPoints:balance+amount,refundedPlayIds:{...refunded,[playId]:true}};
      });
      if(!credit.committed){
        await ref.transaction(current=>current&&current.status==="REFUND_PROCESSING"&&!current.refundedAt?{...current,status:"PENDING"}:current);
        return res.status(409).json({error:"Demo User Wallet में Refund पूरा नहीं हो पाया।"});
      }
      const account=credit.snapshot.val();
      const didRefund=!wasRefunded&&!!account?.refundedPlayIds?.[playId];
      const transactionRef=txRef().child("refund_"+playId);
      if(!(await read(transactionRef))){
        const createdAt=now();
        await transactionRef.set({playerId,type:"CREDIT",amount,reason:"Super User Not OK refund · "+city.cityName,createdAt,...timestampIndexFields(playerId,createdAt),refundedBy:String(req.portalUserId)});
      }
      const final=await ref.transaction(current=>{
        if(!current||!["PENDING","REFUND_PROCESSING"].includes(clean(current.status).toUpperCase()))return current;
        return {...current,status:"NOT OK",adminReviewStatus:"NOT OK",adminReviewedAt:now(),notOkBy:String(req.portalUserId),notOkCity:String(city._id),refundedAt:current.refundedAt||now(),refundedAmount:amount,selections:Array.isArray(current.selections)?current.selections.map(x=>({...x,status:"NOT OK"})):current.selections,resolvedAt:now()};
      });
      const saved=final.snapshot.val();
      if(!final.committed||saved?.status!=="NOT OK")return res.status(503).json({error:"Refund सुरक्षित है, लेकिन Gameplay status अपडेट नहीं हुआ। Refresh करके दोबारा जाँचें।"});
      res.setHeader("Cache-Control","no-store").json({ok:true,refunded:didRefund?amount:0,playId,player:{name:account?.name||"Demo User",walletPoints:Number(account?.walletPoints||0)}});
    }catch(error){
      console.error("Super User Not OK refund failed:",error.message);
      return res.status(503).json({error:"Refund प्रक्रिया बीच में रुक गई। Refresh करके Status जाँचें; दोबारा अनुरोध करने पर duplicate refund नहीं होगा।"});
    }
  });

  userRouter.get("/chandigarh-demo-users",userOnly,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,cityName:/^Chandigarh City$/i,status:"approved"}).select("_id").lean();
    if(!city)return res.status(403).json({error:"यह पेज केवल Chandigarh City के assigned Super User के लिए है।"});
    const date=clean(req.query.date)||indiaDate();if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return res.status(400).json({error:"सही तारीख चुनें।"});
    const allUsers=await read(usersRef())||{};
    // Start with every registered Demo Player so users with no play on this date
    // remain visible with zero totals in the Super User report.
    const grouped=new Map(Object.entries(allUsers).map(([playerId,p])=>[playerId,{playerId,name:p?.name||"Demo User",totalPoints:0,plays:0,pendingPoints:0,returnedPoints:0,actualNet:0}]));
    const all=list(await playsRef().orderByChild("playDate").equalTo(date));const plays=all.filter(x=>clean(x.market).toLowerCase()==="chandigarh city");
    for(const play of plays){const k=String(play.playerId||"");if(!grouped.has(k))grouped.set(k,{playerId:k,name:"Deleted User",totalPoints:0,plays:0,pendingPoints:0,returnedPoints:0,actualNet:0});const g=grouped.get(k);const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];for(const x of items){const status=clean(x.status||play.status).toUpperCase();if(!["PENDING","WIN","NO MATCH","NOT OK"].includes(status))continue;const stake=Number(x.points??play.points??play.totalPoints??0);if(!Number.isFinite(stake)||stake<=0)continue;const isLine=clean(x.playType||play.playType).toUpperCase()==="LINE",multiplier=Number(isLine?(x.lineRate??play.lineRate??9.7):(x.numberRate??play.numberRate??97)),reward=status==="WIN"?stake*multiplier:0;g.totalPoints+=stake;g.plays++;if(status==="PENDING")g.pendingPoints+=stake;if(status==="WIN"){g.returnedPoints+=reward;g.actualNet+=reward-stake;}else if(status==="NO MATCH")g.actualNet-=stake;}}
    const users=[...grouped.values()].sort((a,b)=>b.totalPoints-a.totalPoints||String(a.name).localeCompare(String(b.name),"en"));
    res.setHeader("Cache-Control","no-store").json({ok:true,market:"Chandigarh City",date,users,totals:{users:users.length,points:users.reduce((s,x)=>s+x.totalPoints,0),plays:users.reduce((s,x)=>s+x.plays,0)}});
  });
  userRouter.get("/chandigarh-demo-users/:id",userOnly,async(req,res)=>{
    const city=await City.findOne({userId:req.portalUserId,cityName:/^Chandigarh City$/i,status:"approved"}).select("_id").lean();
    if(!city)return res.status(403).json({error:"यह पेज केवल Chandigarh City के assigned Super User के लिए है।"});
    const date=clean(req.query.date)||indiaDate(),p=await read(usersRef().child(req.params.id));if(!p)return res.status(404).json({error:"Demo User नहीं मिला।"});
    const all=list(await playsRef().orderByChild("playerId").equalTo(req.params.id));
    const plays=all.filter(x=>x.market.toLowerCase()==="chandigarh city"&&x.playDate===date);
    let total=0,pending=0,returned=0,net=0;const groups=new Map();
    const detail=plays.flatMap(play=>{const items=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];return items.map(x=>{const line=x.playType==="LINE",n=line?String(x.lineDigit):String(x.number),label=line?"Line "+n:"Number "+n,stake=Number(x.points??play.points??0),reward=x.status==="WIN"?stake*Number(line?(x.lineRate??play.lineRate??9.7):(x.numberRate??play.numberRate??97)):0;total+=stake;if(x.status==="PENDING")pending+=stake;returned+=reward;if(x.status==="WIN")net+=reward-stake;else if(x.status==="NO MATCH")net-=stake;const key=(line?"L":"N")+n;if(!groups.has(key))groups.set(key,{label,number:n,playType:line?"LINE":"NUMBER",totalPoints:0,pendingPoints:0,returnPoints:0,plays:0});const g=groups.get(key);g.totalPoints+=stake;g.plays++;g.returnPoints+=stake*Number(line?(x.lineRate??play.lineRate??9.7):(x.numberRate??play.numberRate??97));if(x.status==="PENDING")g.pendingPoints+=stake;return {...play,...x,_id:play._id,label,reward,net:x.status==="PENDING"?null:reward-stake};});});
    res.json({ok:true,market:"Chandigarh City",date,player:{id:req.params.id,name:p.name},plays:detail,numbers:[...groups.values()],totals:{plays:plays.length,points:total,pendingPoints:pending,returnedPoints:returned,actualNet:net,settledPoints:plays.filter(x=>x.status!=="PENDING").reduce((s,x)=>s+Number(x.points||0),0)}});
  });
  async function loadGitHubSnapshotResults(pending) {
    const repo = process.env.GITHUB_REPO || "jasmelsolanki2017-svg/rk-bhai-results-portal-";
    const base = "https://raw.githubusercontent.com/" + repo + "/public-data/data/";
    const files = new Set(["recent-results.json"]);
    for (const play of pending) {
      const dateText = clean(play.playDate || indiaDateFor(play.createdAt));
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dateText)) continue;
      const date = new Date(dateText + "T12:00:00Z");
      for (const offset of [0, 1]) {
        const day = new Date(date.getTime() + offset * 86400000);
        files.add("monthly/" + day.toISOString().slice(0, 7) + ".json");
      }
    }
    const snapshots = [];
    for (const file of files) {
      try {
        const response = await fetch(base + file, { headers: { "Accept": "application/json", "Cache-Control": "no-cache" } });
        if (!response.ok) continue;
        const payload = await response.json();
        const generatedAt = Date.parse(payload?.generatedAt || "");
        // A stale static file must never authorize a wallet settlement.
        if (!Number.isFinite(generatedAt) || Date.now() - generatedAt > 30 * 60 * 1000 || generatedAt > Date.now() + 60 * 1000) continue;
        if (Array.isArray(payload?.results)) snapshots.push(...payload.results.map(row => ({ ...row, publishedAt: row?.publishedAt || payload.generatedAt, snapshotGeneratedAt: payload.generatedAt })));
      } catch (error) {
        console.warn("GitHub result snapshot read failed:", file, error?.message || error);
      }
    }
    return snapshots
      .filter(row => row && row.title && row.resultText && row.resultDate && row.publishedAt)
      .map(row => ({
        ...row,
        published: true,
        deleted: false,
        resultDate: row.resultDate,
        publishedAt: row.publishedAt
      }));
  }

  async function settlePendingResults() {
    // Admin-triggered reconciliation: match each pending play with the first
    // published result for that same market after its creation timestamp.
    const all=list(await read(playsRef()));
    const pending=all.filter(x=>x.status==="PENDING");
    const markets=[...new Set(pending.map(x=>x.market))];
    // MongoDB exact-title lookup must include legacy aliases too. The later
    // isSameMarket() check already treats Mirzapur and Ganganagar as one City,
    // but it cannot match a legacy Result that the query never fetched.
    const resultMarketNames=[...new Set(markets.flatMap(name=>{
      const key=canonicalMarketKey(name);
      return key==="ganganagar city"
        ? [name,"Ganganagar City","Ganganagar","Mirzapur","Mirzapur City"]
        : [name];
    }))];
    // Match market titles case-insensitively and tolerate accidental surrounding spaces.
    // Firebase play market names are canonicalized later by isSameMarket().
    const titlePatterns=resultMarketNames.map(name=>new RegExp("^\\s*"+name+"\\s*$","i"));
    const earliestPlayDate=pending.map(play=>clean(play.playDate||indiaDateFor(play.createdAt))).filter(value=>/^\\d{4}-\\d{2}-\\d{2}$/.test(value)).sort()[0];
    const resultDateFloor=earliestPlayDate?new Date(earliestPlayDate+"T00:00:00+05:30"):new Date();
    const mongoResults=resultMarketNames.length?await Result.find({published:true,deleted:{$ne:true},resultDate:{$gte:resultDateFloor,$lte:new Date()},$or:titlePatterns.map(pattern=>({title:pattern}))})
      .select("title resultText resultDate createdAt publishedAt published deleted").lean():[];
    const githubResults=await loadGitHubSnapshotResults(pending);
    const mergedResults=new Map();
    for(const row of [...mongoResults,...githubResults]){
      if(!row||!row.title)continue;
      const key=String(row._id||"")||[clean(row.title).toLowerCase(),indiaDateFor(row.resultDate)].join("|");
      const previous=mergedResults.get(key);
      if(!previous||resultPublishedAt(row)>resultPublishedAt(previous))mergedResults.set(key,row);
    }
    const results=[...mergedResults.values()].filter(row=>resultMarketNames.some(name=>isSameMarket(name,row.title)));
    let settled=0,wins=0,losses=0,failed=0,unmatched=0;
    for(const p of pending){
      const result=await findEligibleResultForPlay(p,results);
      if(!result){
        unmatched++;
        const candidates=results.filter(row=>isSameMarket(row.title,p.market)&&indiaDateFor(row.resultDate)>=clean(p.playDate||indiaDateFor(p.createdAt))).sort((a,b)=>resultPublishedAt(a)-resultPublishedAt(b)).slice(-4);
        const marketTime=await getMarketTime(p.market);
        console.warn("Automatic Demo settlement unmatched Play:",JSON.stringify({
          playId:p._id,market:p.market,playDate:p.playDate,playedAt:p.createdAt,marketTime,
          candidates:candidates.map(row=>({title:row.title,resultText:row.resultText,resultDate:indiaDateFor(row.resultDate),publishedAt:row.publishedAt}))
        }));
        continue;
      }
      try{
        await settleOne(p._id,p,result);
        const row=await read(playsRef().child(p._id));
        if(row&&row.status!=="PENDING"){settled++;if(row.status==="WIN")wins++;else losses++;}
        else failed++;
      }catch(error){failed++;console.error("Manual Demo settlement failed:",p._id,error.message);}
    }
    return {settled,wins,losses,unmatched,failed,pendingAtStart:pending.length};
  }

  async function settleResult(result) {
    if(!result||result.published!==true||result.deleted===true)return {settled:0,wins:0,losses:0,failed:0};
    const market=clean(result.title);
    // Search pending plays for this market across all play dates. A play only
    // qualifies if it was created before this result was actually published.
    const rows=list(await read(playsRef()));
    const pending=[];
    for(const play of rows){
      if(isSameMarket(play.market,market)&&play.status==="PENDING"&&await isPlayEligibleForResult(play,result))pending.push(play);
    }
    const out = { settled: 0, wins: 0, losses: 0, failed: 0 };
    for (const p of pending) {
      try {
        await settleOne(p._id, p, result);
        const after = await read(playsRef().child(p._id));
        if (after && after.status !== "PENDING") {
          out.settled++;
          if (after.status === "WIN") out.wins++; else out.losses++;
        } else {
          out.failed++;
        }
      } catch (error) {
        out.failed++;
        // One damaged/transient Play must not block settlement of other users.
        console.error("Automatic Demo settlement failed for Play:", p._id, error?.message || error);
      }
    }
    console.info("Automatic Firebase Demo settlement:", market, result.resultDate, JSON.stringify(out));
    return out;
  }

  // Admin WhatsApp Play Manager: preserve every entry, including duplicate numbers.
  adminRouter.get("/whatsapp-play/options",adminOnly,async(req,res)=>{
    try{
      const players=list(await read(usersRef())).filter(p=>p.status==="approved").map(p=>({_id:p._id,name:p.name,mobile:p.mobile,walletPoints:Number(p.walletPoints||0)}));
      const playerId=clean(req.query.playerId);
      const account=playerId?await read(usersRef().child(playerId)):null;
      const markets=account?await allowedDemoMarkets(account):[];
      res.setHeader("Cache-Control","no-store").json({players,markets});
    }catch(error){console.error("WhatsApp Play options failed:",error?.message||error);res.status(503).json({error:"Demo User/Market विकल्प लोड नहीं हुए।"});}
  });
  adminRouter.post("/whatsapp-play",adminOnly,async(req,res)=>{
    try{
      const playerId=clean(req.body?.playerId),market=clean(req.body?.market); let playDate=clean(req.body?.playDate)||indiaDate(); const localDate=playDate.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/); if(localDate)playDate=localDate[3]+"-"+localDate[2]+"-"+localDate[1];
      const selections=Array.isArray(req.body?.selections)?req.body.selections:[];
      const rawMessage=String(req.body?.rawMessage||"").slice(0,12000);
      if(!playerId||!market)return res.status(400).json({error:"Demo User और Market चुनें।"});
      if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(playDate))return res.status(400).json({error:"Play की तारीख सही चुनें।"});
      if(!selections.length||selections.length>1000)return res.status(400).json({error:"कम से कम 1 और अधिकतम 1000 नंबर होने चाहिए।"});
      const normalized=selections.map(x=>({number:clean(x?.number).padStart(2,"0"),points:Number(x?.points)}));
      if(normalized.some(x=>!/^\\d{2}$/.test(x.number)||Number(x.number)>99||!Number.isSafeInteger(x.points)||x.points<1||x.points>1000000))return res.status(400).json({error:"किसी नंबर या Points की वैल्यू गलत है।"});
      const total=normalized.reduce((sum,x)=>sum+x.points,0);
      if(!Number.isSafeInteger(total)||total<1||total>100000000)return res.status(400).json({error:"कुल Points सीमा से अधिक हैं।"});
      const accountRef=usersRef().child(playerId),account=await read(accountRef);
      if(!account||account.status!=="approved")return res.status(404).json({error:"Approved Demo User नहीं मिला।"});
      const markets=await allowedDemoMarkets(account);
      if(!markets.some(name=>isSameMarket(name,market)))return res.status(403).json({error:"इस Demo User को चुने हुए Market की अनुमति नहीं है।"});
      const setting=await read(settingsRef())||{enabled:true,minPoints:1,maxPoints:1000000};
      if(setting.enabled===false)return res.status(403).json({error:"Demo Game Admin ने बंद किया है।"});
      if(normalized.some(x=>x.points<Number(setting.minPoints||1)||x.points>Number(setting.maxPoints||1000000)))return res.status(400).json({error:"किसी नंबर के Points Admin की तय सीमा से बाहर हैं।"});
      const debit=await accountRef.transaction(current=>{
        if(!current||current.status!=="approved")return;
        const balance=Number(current.walletPoints||0);
        if(!Number.isSafeInteger(balance)||balance<total)return;
        return {...current,walletPoints:balance-total};
      });
      if(!debit.committed)return res.status(400).json({error:"Demo User का Wallet पर्याप्त नहीं है या अपडेट नहीं हुआ।"});
      const key=playsRef().push().key,stamp=now();
      const numberRate=Number(account.numberRate||97),lineRate=Number(account.lineRate||9.7);
      const rows=normalized.map(x=>({number:x.number,playType:"NUMBER",lineDigit:null,points:x.points,status:"PENDING",numberRate,lineRate}));
      const autoApprovalAt=setting.autoApprovalEnabled===true?new Date(Date.now()+AUTO_APPROVAL_DELAY_MS).toISOString():null;
      const group={playerId,market,gameMode:"WHATSAPP",playType:"GROUP",number:rows[0].number,selections:rows,selectionCount:rows.length,points:total,totalPoints:total,status:"PENDING",playDate,playDateKey:playDate,...dateIndexFields(playerId,playDate),result:"",createdAt:stamp,resolvedAt:null,entrySource:"WHATSAPP_ADMIN",rawMessage,...(autoApprovalAt?{autoApprovalAt}:{})};
      try{
        const txKey=txRef().push().key;
        await db().update({
          ["demoPlays/"+key]:group,
          ["demoTransactions/"+txKey]:{playerId,type:"DEBIT",amount:total,reason:"WhatsApp Admin Play · "+market+" · "+rows.length+" entries · "+key,createdAt:stamp,...timestampIndexFields(playerId,stamp)}
        });
      }catch(error){
        await accountRef.transaction(current=>current?{...current,walletPoints:Number(current.walletPoints||0)+total}:current);
        throw error;
      }
      if(autoApprovalAt)scheduleAutoApproval(key,AUTO_APPROVAL_DELAY_MS);
      const latest=await read(accountRef);
      res.status(201).json({ok:true,playId:key,count:rows.length,totalPoints:total,walletPoints:Number(latest?.walletPoints||0),message:"WhatsApp Play चुने हुए Demo User के खाते में सेव हो गई।"});
    }catch(error){console.error("Admin WhatsApp Play save failed:",error?.message||error);res.status(503).json({error:error?.message||"WhatsApp Play सेव नहीं हो पाई।"});}
  });

  return { router, adminRouter, userRouter, settleResult, settlePendingResults, processAutoApprovalsOnStartup };
}
module.exports = { createFirebaseDemoRoutes };
