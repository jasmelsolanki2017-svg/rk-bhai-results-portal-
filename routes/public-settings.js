"use strict";

const express = require("express");
const { getDatabase } = require("../lib/firebase-admin");

function createPublicSettingsRoutes({ adminOnly, mongoose, Announcement, Poster, PopupAd, PopupAdItem, BlinkMessage, ensurePopupAdItems }) {
  const router = express.Router();
  const rootPath = "publicSettings";
  const configured = () => !!(process.env.FIREBASE_SERVICE_ACCOUNT_JSON && process.env.FIREBASE_DATABASE_URL);

  function publicProjection(settings) {
    const source = settings || {};
    const projection = {
      announcement: source.announcement && source.announcement.enabled && source.announcement.message ? source.announcement : { enabled: false },
      poster: source.poster && source.poster.enabled && source.poster.description ? source.poster : { enabled: false },
      popupAd: source.popupAd && source.popupAd.enabled ? source.popupAd : { enabled: false },
      popupAds: {},
      blinkMessages: {}
    };
    for (const [id, item] of Object.entries(source.popupAds || {})) if (item && item.enabled) projection.popupAds[id] = item;
    for (const [id, item] of Object.entries(source.blinkMessages || {})) if (item && item.enabled) projection.blinkMessages[id] = item;
    return projection;
  }

  async function syncPublicSettings(settings) {
    const source = settings || (await getDatabase().ref(rootPath).get()).val() || {};
    await getDatabase().ref("publicSettingsPublic").set(publicProjection(source));
  }

  async function writeSetting(path, value) {
    await getDatabase().ref(rootPath + "/" + path).set(value);
    await syncPublicSettings();
  }

  async function readSettings() {
    const ref = getDatabase().ref(rootPath);
    const current = await ref.get();
    if (current.exists()) {
      const settings = current.val() || {};
      const publicRef = getDatabase().ref("publicSettingsPublic");
      const publicSnap = await publicRef.get();
      if (!publicSnap.exists()) await syncPublicSettings(settings);
      return settings;
    }

    // One-time, non-destructive migration: copy existing Mongo settings into
    // Firebase only when the Firebase namespace has not been initialized.
    if (ensurePopupAdItems) await ensurePopupAdItems();
    const [announcement, poster, popupAds, blinkMessages] = await Promise.all([
      Announcement.findOne().lean(),
      Poster.findOne().lean(),
      PopupAdItem.find().sort({ createdAt: 1, _id: 1 }).lean(),
      BlinkMessage.find().sort({ createdAt: 1, _id: 1 }).lean()
    ]);

    const initial = {
      announcement: announcement ? {
        title: announcement.title || "",
        message: announcement.message || "",
        enabled: !!announcement.enabled,
        updatedAt: announcement.updatedAt ? new Date(announcement.updatedAt).toISOString() : new Date().toISOString()
      } : { title: "", message: "", enabled: false },
      poster: poster ? {
        heading: poster.heading || "",
        description: poster.description || "",
        buttonText: poster.buttonText || "",
        buttonUrl: poster.buttonUrl || "",
        design: poster.design || {},
        enabled: !!poster.enabled,
        updatedAt: poster.updatedAt ? new Date(poster.updatedAt).toISOString() : new Date().toISOString()
      } : { heading: "", description: "", buttonText: "", buttonUrl: "", design: {}, enabled: false },
      popupAds: {},
      blinkMessages: {}
    };

    for (const item of popupAds) {
      const id = String(item._id);
      initial.popupAds[id] = {
        id, title: item.title || "", description: item.description || "",
        imageData: item.imageData || "", buttonText: item.buttonText || "अभी देखें",
        buttonUrl: item.buttonUrl || "", delaySeconds: Number(item.delaySeconds) || 0,
        frequencyMinutes: Number(item.frequencyMinutes) || 0, design: item.design || {},
        enabled: !!item.enabled,
        createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : new Date().toISOString()
      };
    }
    for (const item of blinkMessages) {
      const id = String(item._id);
      initial.blinkMessages[id] = {
        id, title: item.title || "", message: item.message || "", link: item.link || "",
        backgroundColor: item.backgroundColor || "#20170d",
        textColor: item.textColor || "#fff0c2", borderColor: item.borderColor || "#d6ad55",
        speed: Number(item.speed) || 1, enabled: !!item.enabled,
        createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : new Date().toISOString()
      };
    }

    // Re-check before writing so simultaneous first requests do not overwrite
    // a newer settings document created by an administrator.
    const check = await ref.get();
    if (check.exists()) return check.val() || {};
    await ref.set(initial);
    await syncPublicSettings(initial);
    return initial;
  }

  function sortedValues(value) {
    return Object.values(value && typeof value === "object" ? value : {})
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  }

  function handleFailure(error, res, next) {
    console.error("Firebase public settings error:", error && error.message);
    if (!configured()) return next();
    return res.status(503).json({ error: "Firebase Public Settings अभी उपलब्ध नहीं हैं।" });
  }

  router.get("/public/announcement", async (req, res, next) => {
    try {
      const a = (await readSettings()).announcement || {};
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(a.enabled && a.message ? { title: a.title || "", message: a.message, enabled: true } : { enabled: false });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.get("/admin/announcement", adminOnly, async (req, res, next) => {
    try { res.json((await readSettings()).announcement || { enabled: false, title: "", message: "" }); }
    catch (e) { handleFailure(e, res, next); }
  });
  router.put("/admin/announcement", adminOnly, async (req, res, next) => {
    try {
      const { title, message, enabled } = req.body || {};
      if (!String(message || "").trim()) return res.status(400).json({ error: "सूचना का message लिखें।" });
      const value = { title: String(title || "").slice(0, 120), message: String(message || "").slice(0, 1000), enabled: !!enabled, updatedAt: new Date().toISOString() };
      await writeSetting("announcement", value);
      res.json({ ok: true, enabled: value.enabled });
    } catch (e) { handleFailure(e, res, next); }
  });

  router.get("/public/poster", async (req, res, next) => {
    try {
      const p = (await readSettings()).poster || {};
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(p.enabled ? { heading: p.heading || "", description: p.description || "", buttonText: p.buttonText || "", buttonUrl: p.buttonUrl || "", design: p.design || {}, enabled: true } : { enabled: false });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.get("/admin/poster", adminOnly, async (req, res, next) => {
    try { res.json((await readSettings()).poster || { enabled: false, heading: "", description: "", buttonText: "", buttonUrl: "" }); }
    catch (e) { handleFailure(e, res, next); }
  });
  router.put("/admin/poster", adminOnly, async (req, res, next) => {
    try {
      const b = req.body || {};
      if (!String(b.heading || "").trim() && !String(b.description || "").trim()) return res.status(400).json({ error: "Ad का message लिखें।" });
      const buttonUrl = String(b.buttonUrl || "").trim();
      if (buttonUrl && !/^https:\/\//i.test(buttonUrl)) return res.status(400).json({ error: "Button link https:// से शुरू होना चाहिए।" });
      const value = { heading: String(b.heading || "").slice(0, 120), description: String(b.description || "").slice(0, 1000), buttonText: String(b.buttonText || "").slice(0, 50), buttonUrl: buttonUrl.slice(0, 500), design: b.design && typeof b.design === "object" ? b.design : {}, enabled: !!b.enabled, updatedAt: new Date().toISOString() };
      await writeSetting("poster", value);
      res.json({ ok: true, enabled: value.enabled });
    } catch (e) { handleFailure(e, res, next); }
  });

  router.get("/public/popup-ad", async (req, res, next) => {
    try {
      const p = (await readSettings()).popupAd || {};
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json(Object.keys(p).length ? p : { enabled: false });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.get("/admin/popup-ad", adminOnly, async (req, res, next) => {
    try { res.json((await readSettings()).popupAd || { enabled: false, title: "", description: "", imageData: "", buttonText: "अभी देखें", buttonUrl: "", delaySeconds: 0, frequencyMinutes: 0 }); }
    catch (e) { handleFailure(e, res, next); }
  });
  router.put("/admin/popup-ad", adminOnly, async (req, res, next) => {
    try {
      const b = req.body || {}, imageData = typeof b.imageData === "string" ? b.imageData : "";
      if (imageData && (!/^data:image\/(jpeg|png|webp);base64,/i.test(imageData) || imageData.length > 7 * 1024 * 1024)) return res.status(400).json({ error: "केवल JPG, PNG या WebP फोटो (5 MB तक) अपलोड करें।" });
      const buttonUrl = String(b.buttonUrl || "").trim();
      if (buttonUrl && !/^https:\/\//i.test(buttonUrl)) return res.status(400).json({ error: "लिंक https:// से शुरू होना चाहिए।" });
      const old = (await readSettings()).popupAd || {};
      const value = { title: String(b.title || "").slice(0, 120), description: String(b.description || "").slice(0, 500), imageData: imageData || old.imageData || "", buttonText: String(b.buttonText || "अभी देखें").slice(0, 40), buttonUrl: buttonUrl.slice(0, 500), delaySeconds: [0,5,10,15].includes(Number(b.delaySeconds)) ? Number(b.delaySeconds) : 0, frequencyMinutes: [0,10,20,30].includes(Number(b.frequencyMinutes)) ? Number(b.frequencyMinutes) : 0, enabled: !!b.enabled, updatedAt: new Date().toISOString() };
      await writeSetting("popupAd", value);
      res.json({ ok: true, enabled: value.enabled });
    } catch (e) { handleFailure(e, res, next); }
  });

  router.get("/public/popup-ads", async (req, res, next) => {
    try {
      const ads = sortedValues((await readSettings()).popupAds).filter(a => a.enabled).map(({ id, title, description, imageData, buttonText, buttonUrl, delaySeconds, frequencyMinutes, design }) => ({ id, title, description, imageData, buttonText, buttonUrl, delaySeconds, frequencyMinutes, design: design || {} }));
      res.setHeader("Cache-Control", "public, max-age=60");
      res.json({ ads });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.get("/admin/popup-ads", adminOnly, async (req, res, next) => {
    try { res.json({ ads: sortedValues((await readSettings()).popupAds).map(a => ({ ...a, id: a.id })) }); }
    catch (e) { handleFailure(e, res, next); }
  });
  router.post("/admin/popup-ads", adminOnly, async (req, res, next) => {
    try {
      const b = req.body || {}, imageData = String(b.imageData || ""), url = String(b.buttonUrl || "").trim();
      if (imageData && (!/^data:image\/(jpeg|png|webp);base64,/i.test(imageData) || imageData.length > 7 * 1024 * 1024)) return res.status(400).json({ error: "केवल JPG, PNG या WebP फोटो (5 MB तक) अपलोड करें।" });
      if (url && !/^https:\/\//i.test(url)) return res.status(400).json({ error: "लिंक https:// से शुरू होना चाहिए।" });
      const id = new mongoose.Types.ObjectId().toString(), now = new Date().toISOString();
      const value = { id, title: String(b.title || "").slice(0,120), description: String(b.description || "").slice(0,500), imageData, buttonText: String(b.buttonText || "अभी देखें").slice(0,40), buttonUrl: url.slice(0,500), delaySeconds: [0,5,10,15].includes(Number(b.delaySeconds)) ? Number(b.delaySeconds) : 0, frequencyMinutes: [0,10,20,30].includes(Number(b.frequencyMinutes)) ? Number(b.frequencyMinutes) : 0, design: b.design && typeof b.design === "object" ? b.design : {}, enabled: !!b.enabled, createdAt: now, updatedAt: now };
      await getDatabase().ref(rootPath + "/popupAds/" + id).set(value);
      await syncPublicSettings();
      res.status(201).json({ ok: true, id });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.put("/admin/popup-ads/:id", adminOnly, async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: "विज्ञापन ID सही नहीं है।" });
      const ref = getDatabase().ref(rootPath + "/popupAds/" + id), snap = await ref.get();
      if (!snap.exists()) return res.status(404).json({ error: "विज्ञापन नहीं मिला।" });
      const b = req.body || {}, old = snap.val(), u = { ...old, updatedAt: new Date().toISOString() };
      if (typeof b.imageData === "string" && b.imageData) {
        if (!/^data:image\/(jpeg|png|webp);base64,/i.test(b.imageData) || b.imageData.length > 7 * 1024 * 1024) return res.status(400).json({ error: "केवल JPG, PNG या WebP फोटो (5 MB तक) अपलोड करें।" });
        u.imageData = b.imageData;
      }
      if ("buttonUrl" in b) { u.buttonUrl = String(b.buttonUrl || "").trim().slice(0,500); if (u.buttonUrl && !/^https:\/\//i.test(u.buttonUrl)) return res.status(400).json({ error: "लिंक https:// से शुरू होना चाहिए।" }); }
      if ("title" in b) u.title = String(b.title || "").slice(0,120);
      if ("description" in b) u.description = String(b.description || "").slice(0,500);
      if ("buttonText" in b) u.buttonText = String(b.buttonText || "अभी देखें").slice(0,40);
      if ("delaySeconds" in b) u.delaySeconds = [0,5,10,15].includes(Number(b.delaySeconds)) ? Number(b.delaySeconds) : 0;
      if ("frequencyMinutes" in b) u.frequencyMinutes = [0,10,20,30].includes(Number(b.frequencyMinutes)) ? Number(b.frequencyMinutes) : 0;
      if ("design" in b) u.design = b.design && typeof b.design === "object" ? b.design : {};
      if ("enabled" in b) u.enabled = !!b.enabled;
      await ref.set(u); await syncPublicSettings(); res.json({ ok: true, enabled: !!u.enabled });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.delete("/admin/popup-ads/:id", adminOnly, async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: "विज्ञापन ID सही नहीं है।" });
      const ref = getDatabase().ref(rootPath + "/popupAds/" + id), snap = await ref.get();
      if (!snap.exists()) return res.status(404).json({ error: "विज्ञापन नहीं मिला।" });
      await ref.remove(); await syncPublicSettings(); res.json({ ok: true });
    } catch (e) { handleFailure(e, res, next); }
  });

  router.get("/public/blink-messages", async (req, res, next) => {
    try {
      const messages = sortedValues((await readSettings()).blinkMessages).filter(x => x.enabled).map(x => ({ id: x.id, title: x.title, message: x.message, link: x.link || "", backgroundColor: x.backgroundColor, textColor: x.textColor, borderColor: x.borderColor, speed: x.speed }));
      res.setHeader("Cache-Control", "public, max-age=60"); res.json({ messages });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.get("/admin/blink-messages", adminOnly, async (req, res, next) => {
    try { res.json({ messages: sortedValues((await readSettings()).blinkMessages) }); }
    catch (e) { handleFailure(e, res, next); }
  });
  router.post("/admin/blink-messages", adminOnly, async (req, res, next) => {
    try {
      const b = req.body || {}, message = String(b.message || "").trim(), link = String(b.link || "").trim();
      if (!message) return res.status(400).json({ error: "मैसेज लिखें।" });
      if (link && !/^https:\/\//i.test(link)) return res.status(400).json({ error: "वेबसाइट लिंक https:// से शुरू होना चाहिए।" });
      const id = new mongoose.Types.ObjectId().toString(), now = new Date().toISOString();
      const value = { id, title: String(b.title || "").slice(0,100), message: message.slice(0,500), link: link.slice(0,500), backgroundColor: /^#[0-9a-f]{6}$/i.test(b.backgroundColor) ? b.backgroundColor : "#20170d", textColor: /^#[0-9a-f]{6}$/i.test(b.textColor) ? b.textColor : "#fff0c2", borderColor: /^#[0-9a-f]{6}$/i.test(b.borderColor) ? b.borderColor : "#d6ad55", speed: [0.5,0.8,1,1.5,2].includes(Number(b.speed)) ? Number(b.speed) : 1, enabled: !!b.enabled, createdAt: now, updatedAt: now };
      await getDatabase().ref(rootPath + "/blinkMessages/" + id).set(value);
      await syncPublicSettings();
      res.status(201).json({ ok: true, id });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.put("/admin/blink-messages/:id", adminOnly, async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: "मैसेज ID सही नहीं है।" });
      const ref = getDatabase().ref(rootPath + "/blinkMessages/" + id), snap = await ref.get();
      if (!snap.exists()) return res.status(404).json({ error: "मैसेज नहीं मिला।" });
      const b = req.body || {}, u = { ...snap.val(), updatedAt: new Date().toISOString() };
      if ("title" in b) u.title = String(b.title || "").slice(0,100);
      if ("message" in b) { u.message = String(b.message || "").trim().slice(0,500); if (!u.message) return res.status(400).json({ error: "मैसेज खाली नहीं हो सकता।" }); }
      if ("link" in b) { u.link = String(b.link || "").trim().slice(0,500); if (u.link && !/^https:\/\//i.test(u.link)) return res.status(400).json({ error: "वेबसाइट लिंक https:// से शुरू होना चाहिए।" }); }
      for (const k of ["backgroundColor","textColor","borderColor"]) if (k in b) u[k] = /^#[0-9a-f]{6}$/i.test(b[k]) ? b[k] : "#20170d";
      if ("speed" in b) u.speed = [0.5,0.8,1,1.5,2].includes(Number(b.speed)) ? Number(b.speed) : 1;
      if ("enabled" in b) u.enabled = !!b.enabled;
      await ref.set(u); await syncPublicSettings(); res.json({ ok: true });
    } catch (e) { handleFailure(e, res, next); }
  });
  router.delete("/admin/blink-messages/:id", adminOnly, async (req, res, next) => {
    try {
      const id = req.params.id;
      if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: "मैसेज ID सही नहीं है।" });
      const ref = getDatabase().ref(rootPath + "/blinkMessages/" + id), snap = await ref.get();
      if (!snap.exists()) return res.status(404).json({ error: "मैसेज नहीं मिला।" });
      await ref.remove(); res.json({ ok: true });
    } catch (e) { handleFailure(e, res, next); }
  });

  return router;
}

module.exports = { createPublicSettingsRoutes };
