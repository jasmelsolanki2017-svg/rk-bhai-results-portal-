const express = require("express");

function createPaidAdsRoutes({ mongoose, adminOnly }) {
  const router = express.Router();
  const AdRequest = mongoose.models.PaidAdRequest || mongoose.model("PaidAdRequest", new mongoose.Schema({
    advertiserName: { type: String, required: true, trim: true, maxlength: 80 },
    mobile: { type: String, required: true, match: /^[6-9]\d{9}$/ },
    businessName: { type: String, default: "", trim: true, maxlength: 100 },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    url: { type: String, default: "", trim: true, maxlength: 500 },
    placement: { type: String, enum: ["header", "chart", "footer"], required: true },
    price: { type: Number, default: 0, min: 0, max: 10000000 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    paymentStatus: { type: String, enum: ["pending", "confirmed"], default: "pending", index: true },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
  }, { versionKey: false }));

  async function publishAds() {
    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPO || "jasmelsolanki2017-svg/rk-bhai-results-portal-";
    const branch = "public-data";
    if (!token) throw new Error("Render में GITHUB_TOKEN उपलब्ध नहीं है।");
    const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    const path = "data/advertisements.json";
    const endpoint = "https://api.github.com/repos/" + repo + "/contents/" + path;
    const current = await fetch(endpoint + "?ref=" + branch, { headers });
    let sha = null;
    if (current.ok) sha = (await current.json()).sha;
    else if (current.status !== 404) throw new Error("GitHub JSON पढ़ने में समस्या: HTTP " + current.status);
    const now = new Date();
    const rows = await AdRequest.find({ status: "approved", paymentStatus: "confirmed", startsAt: { $lte: now }, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).lean();
    const ads = rows.map(a => ({
      id: String(a._id), title: a.title, description: a.description, url: a.url || "",
      placement: a.placement, startsAt: a.startsAt, expiresAt: a.expiresAt
    }));
    const content = JSON.stringify({ app: "rk-bhai-results-portal", updatedAt: now.toISOString(), ads }, null, 2) + "\n";
    const response = await fetch(endpoint, {
      method: "PUT", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Publish approved paid advertisements", content: Buffer.from(content, "utf8").toString("base64"), branch, ...(sha ? { sha } : {}) })
    });
    if (!response.ok) throw new Error("GitHub पर विज्ञापन प्रकाशित नहीं हुए: HTTP " + response.status + " " + (await response.text()).slice(0, 220));
    return { published: ads.length };
  }

  function normalizeWebsiteUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw;
    let parsed;
    try { parsed = new URL(candidate); } catch { return null; }
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname || !parsed.hostname.includes(".")) return null;
    return parsed.href;
  }

  function validPayload(b) {
    const mobile = String(b.mobile || "").trim();
    const title = String(b.title || "").trim();
    const description = String(b.description || "").trim();
    const placement = String(b.placement || "");
    const url = normalizeWebsiteUrl(b.url);
    if (!String(b.advertiserName || "").trim() || !/^[6-9]\d{9}$/.test(mobile)) return "नाम और सही 10 अंकों का मोबाइल नंबर भरें।";
    if (!title || !description) return "विज्ञापन का शीर्षक और विवरण भरें।";
    if (!["header", "chart", "footer"].includes(placement)) return "विज्ञापन की जगह चुनें।";
    if (url === null) return "सही वेबसाइट लिंक भरें, जैसे emitrawala.online";
    return "";
  }

  router.post("/api/advertiser/submit", async (req, res) => {
    const b = req.body || {};
    const error = validPayload(b);
    if (error) return res.status(400).json({ error });
    try {
      const item = await AdRequest.create({
        advertiserName: String(b.advertiserName).trim().slice(0, 80),
        mobile: String(b.mobile).trim(),
        businessName: String(b.businessName || "").trim().slice(0, 100),
        title: String(b.title).trim().slice(0, 100),
        description: String(b.description).trim().slice(0, 500),
        url: normalizeWebsiteUrl(b.url) || "",
        placement: b.placement
      });
      res.status(201).json({ ok: true, message: "विज्ञापन अनुरोध भेज दिया गया है। Admin की Approval और Payment पुष्टि के बाद यह लाइव होगा।", requestId: String(item._id) });
    } catch (e) { res.status(500).json({ error: "अनुरोध सेव नहीं हो पाया। कृपया दोबारा कोशिश करें।" }); }
  });

  router.get("/api/admin/paid-ads", adminOnly, async (req, res) => {
    try {
      const items = await AdRequest.find().sort({ createdAt: -1 }).limit(300).lean();
      res.json({ ads: items.map(a => ({ ...a, id: String(a._id) })) });
    } catch { res.status(500).json({ error: "विज्ञापन अनुरोध लोड नहीं हुए।" }); }
  });

  router.post("/api/admin/paid-ads", adminOnly, async (req, res) => {
    const b = req.body || {};
    const error = validPayload({ ...b, advertiserName: b.advertiserName || "Admin", mobile: b.mobile || "9999999999" });
    if (error) return res.status(400).json({ error });
    if (!String(b.title || "").trim() || !String(b.description || "").trim() || !["header", "chart", "footer"].includes(b.placement)) return res.status(400).json({ error: "शीर्षक, विवरण और विज्ञापन की जगह जरूरी है।" });
    if (b.url && normalizeWebsiteUrl(b.url) === null) return res.status(400).json({ error: "सही वेबसाइट लिंक भरें, जैसे emitrawala.online" });
    try {
      const item = await AdRequest.create({
        advertiserName: "Admin", mobile: "9999999999", businessName: String(b.businessName || "").slice(0, 100),
        title: String(b.title).trim().slice(0, 100), description: String(b.description).trim().slice(0, 500),
        url: normalizeWebsiteUrl(b.url) || "", placement: b.placement,
        price: Number(b.price) || 0, status: b.status === "approved" ? "approved" : "pending",
        paymentStatus: b.paymentStatus === "confirmed" ? "confirmed" : "pending",
        startsAt: b.startsAt ? new Date(b.startsAt) : new Date(),
        expiresAt: b.expiresAt ? new Date(b.expiresAt) : null
      });
      if (item.status === "approved" && item.paymentStatus === "confirmed" && item.expiresAt) await publishAds();
      res.status(201).json({ ok: true, id: String(item._id) });
    } catch (e) { res.status(500).json({ error: e.message || "विज्ञापन सेव नहीं हुआ।" }); }
  });

  router.patch("/api/admin/paid-ads/:id", adminOnly, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "विज्ञापन ID गलत है।" });
    const b = req.body || {}, update = { updatedAt: new Date() };
    if ("status" in b) {
      if (!["pending", "approved", "rejected"].includes(b.status)) return res.status(400).json({ error: "Approval status गलत है।" });
      update.status = b.status;
    }
    if ("paymentStatus" in b) {
      if (!["pending", "confirmed"].includes(b.paymentStatus)) return res.status(400).json({ error: "Payment status गलत है।" });
      update.paymentStatus = b.paymentStatus;
    }
    if ("price" in b) update.price = Math.max(0, Math.min(10000000, Number(b.price) || 0));
    if ("startsAt" in b) update.startsAt = new Date(b.startsAt);
    if ("expiresAt" in b) update.expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;
    const item = await AdRequest.findByIdAndUpdate(req.params.id, { $set: update }, { new: true, runValidators: true });
    if (!item) return res.status(404).json({ error: "विज्ञापन नहीं मिला।" });
    try {
      const result = await publishAds();
      res.json({ ok: true, published: result.published });
    } catch (e) { res.status(503).json({ error: "डेटा सेव हुआ, लेकिन GitHub प्रकाशन पूरा नहीं हुआ: " + e.message }); }
  });

  router.delete("/api/admin/paid-ads/:id", adminOnly, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "विज्ञापन ID गलत है।" });
    const item = await AdRequest.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ error: "विज्ञापन नहीं मिला।" });
    try { const result = await publishAds(); res.json({ ok: true, published: result.published }); }
    catch (e) { res.status(503).json({ error: "रिकॉर्ड हट गया, लेकिन GitHub प्रकाशन पूरा नहीं हुआ: " + e.message }); }
  });

  return router;
}
module.exports = { createPaidAdsRoutes };
