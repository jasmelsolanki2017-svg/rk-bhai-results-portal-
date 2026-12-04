const mongoose = require("mongoose");
const { syncPublicSnapshots } = require("./public-snapshot");

const Result = mongoose.model("Result", new mongoose.Schema({
  title: { type: String, required: true },
  resultText: { type: String, required: true },
  resultDate: { type: Date, required: true },
  published: { type: Boolean, default: false },
  deleted: { type: Boolean, default: false },
  sourceUrl: { type: String, default: "" },
  resultSource: { type: String, enum: ["manual", "automatic"], default: "manual" },
  ownerUserId: { type: mongoose.Schema.Types.ObjectId, default: null },
  cityId: { type: mongoose.Schema.Types.ObjectId, default: null },
  createdAt: { type: Date, default: Date.now }
}, { strict: false }));

const City = mongoose.model("PortalCity", new mongoose.Schema({
  cityName: String,
  expectedTime: String,
  status: String
}, { strict: false }));

function indiaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(p => p.type !== "literal").map(p => [p.type, p.value]));
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI secret is missing.");
  if (!process.env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is missing.");
  const now = new Date();
  const indiaTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(now);
  if (indiaTime < "19:00") {
    console.log("India time is before 19:00; no Metro City result will be generated.");
    return;
  }

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    const { year, month, day } = indiaParts(now);
    const dayStart = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const existing = await Result.findOne({
      title: { $regex: "^\\\\s*metro(?:\\\\s+city)?\\\\s*$", $options: "i" },
      resultDate: { $gte: dayStart, $lt: dayEnd }
    }).select("_id resultText").lean();

    if (existing) {
      console.log("Metro City result already exists for India date", year + "-" + month + "-" + day, ":", existing.resultText);
      return;
    }

    const value = Math.floor(Math.random() * 100) + 1;
    const resultText = value === 100 ? "00" : String(value).padStart(2, "0");
    const row = await Result.create({
      title: "Metro City",
      resultText,
      resultDate: new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12)),
      published: true,
      deleted: false,
      sourceUrl: "random-auto://metro-city/daily",
      resultSource: "automatic",
      ownerUserId: null,
      cityId: null
    });
    console.log("Metro City daily random result published:", resultText, year + "-" + month + "-" + day, "id:", String(row._id));

    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPOSITORY || "jasmelsolanki2017-svg/rk-bhai-results-portal-";
    const result = await syncPublicSnapshots({ Result, City, token, repo, branch: "public-data" });
    console.log("GitHub public snapshots refreshed:", JSON.stringify(result));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(async error => {
  console.error("Metro City scheduled job failed:", error);
  try { await mongoose.disconnect(); } catch {}
  process.exitCode = 1;
});
