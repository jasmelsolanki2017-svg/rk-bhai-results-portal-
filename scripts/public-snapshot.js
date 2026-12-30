const crypto = require("crypto");

async function syncPublicSnapshots({ Result, City, token, repo, branch = "public-data", months = null }) {
  if (!token) throw new Error("GITHUB_TOKEN is not configured.");
  const headers = {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
  const baseUrl = "https://api.github.com/repos/" + repo + "/contents/";
  const api = async (path, options = {}) => fetch(baseUrl + path + (options.method ? "" : "?ref=" + encodeURIComponent(branch)), {
    ...options,
    headers: { ...headers, ...(options.headers || {}) }
  });
  const [approvedCities, hiddenCities] = await Promise.all([
    City.find({ status: "approved" }).select("cityName expectedTime").sort({ cityName: 1 }).lean(),
    City.find({ status: { $in: ["hidden", "rejected"] } }).select("cityName").lean()
  ]);
  const cityKey = value => {
    const key = String(value || "").trim().replace(/\\s+/g, " ").toLocaleLowerCase("en");
    return key === "metro" || key === "metro city" ? "metro city" : key;
  };
  const approvedCityKeys = new Set(approvedCities.map(city => cityKey(city.cityName)));
  const hiddenCityKeys = new Set(hiddenCities.map(city => cityKey(city.cityName)).filter(key => key && !approvedCityKeys.has(key)));
  const approvedCityIds = approvedCities.map(city => city._id);
  const filter = {
    published: true,
    deleted: { $ne: true },
    $or: [{ ownerUserId: null }, { ownerUserId: { $exists: false } }, { cityId: { $in: approvedCityIds } }]
  };
  const projection = "title resultText resultDate sourceUrl verificationMeta createdAt publishedAt";
  const partialMonths = Array.isArray(months) && months.length ? [...new Set(months.map(value => String(value).slice(0, 7)).filter(value => /^\d{4}-\d{2}$/.test(value)))] : null;
  let rows = [];
  if (partialMonths) {
    const monthRows = await Promise.all(partialMonths.map(month => {
      const start = new Date(month + "-01T00:00:00.000Z");
      const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      return Result.find({ ...filter, resultDate: { $gte: start, $lt: end } }).select(projection).sort({ resultDate: -1, title: 1 }).limit(20000).lean();
    }));
    rows = monthRows.flat();
  } else {
    rows = await Result.find(filter).select(projection).sort({ resultDate: -1, title: 1 }).limit(20000).lean();
  }
  // Keep historical records intact in the database, but never publish hidden/rejected cities.
  rows = rows.filter(row => !hiddenCityKeys.has(cityKey(row.title)));
  const results = rows.map(row => ({
    _id: String(row._id),
    title: row.title,
    resultText: row.resultText,
    resultDate: row.resultDate,
    sourceUrl: row.sourceUrl || "",
    verificationMeta: row.verificationMeta || null,
    createdAt: row.createdAt || null,
    publishedAt: row.publishedAt || null
  }));

  const cityMap = new Map();
  for (const city of approvedCities) {
    cityMap.set(String(city.cityName).trim().toLocaleLowerCase("en"), {
      cityName: city.cityName, expectedTime: ["ganganagar", "ganganagar city"].includes(String(city.cityName || "").trim().toLocaleLowerCase("en")) ? "20:20" : ["metro", "metro city"].includes(String(city.cityName || "").trim().toLocaleLowerCase("en")) ? "19:00" : (city.expectedTime || "")
    });
  }
  const resultTitles = partialMonths ? await Result.distinct("title", filter) : rows.map(row => row.title);
  for (const title of resultTitles) {
    const key = cityKey(title);
    if (key && !hiddenCityKeys.has(key) && !cityMap.has(key)) cityMap.set(key, { cityName: String(title).trim(), expectedTime: "" });
  }
  const cities = [...cityMap.values()].sort((a, b) => a.cityName.localeCompare(b.cityName));

  const byMonth = new Map();
  for (const row of results) {
    const date = new Date(row.resultDate);
    if (Number.isNaN(date.getTime())) continue;
    const month = date.toISOString().slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month).push(row);
  }

  const todayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const todayStart = new Date(todayKey + "T00:00:00.000Z");
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);
  const tomorrowStart = new Date(todayStart.getTime() + 86400000);
  let recentRows = results.filter(row => {
    const date = new Date(row.resultDate);
    return date >= yesterdayStart && date < tomorrowStart;
  });
  if (partialMonths) {
    const freshRecentRows = await Result.find({ ...filter, resultDate: { $gte: yesterdayStart, $lt: tomorrowStart } })
      .select(projection).sort({ resultDate: -1, title: 1 }).limit(20000).lean();
    recentRows = freshRecentRows.map(row => ({
      _id: String(row._id), title: row.title, resultText: row.resultText, resultDate: row.resultDate,
      sourceUrl: row.sourceUrl || "", verificationMeta: row.verificationMeta || null,
      createdAt: row.createdAt || null, publishedAt: row.publishedAt || null
    }));
  }

  async function existingFile(path) {
    const response = await api(path);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("GitHub lookup failed for " + path + ": HTTP " + response.status);
    const data = await response.json();
    let value = null;
    if (data.content && data.encoding === "base64") {
      try { value = JSON.parse(Buffer.from(data.content, "base64").toString("utf8")); }
      catch { value = null; }
    }
    return { sha: data.sha || null, value };
  }
  function sameSnapshotData(previous, next) {
    if (!previous || typeof previous !== "object") return false;
    const clean = value => {
      const copy = { ...value };
      delete copy.generatedAt;
      return JSON.stringify(copy);
    };
    return clean(previous) === clean(next);
  }
  function blobSha(content) {
    const buffer = Buffer.from(content, "utf8");
    return crypto.createHash("sha1").update("blob " + buffer.length + "\0").update(buffer).digest("hex");
  }
  async function putJson(path, value, message, existing) {
    const current = existing || null;
    if (current?.value && sameSnapshotData(current.value, value) && current.value.generatedAt) {
      value = { ...value, generatedAt: current.value.generatedAt };
    }
    const content = JSON.stringify(value, null, 2) + "\n";
    let currentSha = current?.sha || null;
    // Render and GitHub Actions can publish snapshots at the same time.
    // Refresh the blob SHA and retry on GitHub's 409 conflict instead of
    // aborting the entire snapshot batch (which would leave recent JSON stale).
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (currentSha && blobSha(content) === currentSha) return "unchanged";
      const payload = {
        message, content: Buffer.from(content, "utf8").toString("base64"), branch
      };
      if (currentSha) payload.sha = currentSha;
      const response = await api(path, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (response.ok) return "updated";
      const errorText = await response.text();
      if (response.status === 409 && attempt < 4) {
        currentSha = (await existingFile(path))?.sha || null;
        continue;
      }
      throw new Error("GitHub write failed for " + path + ": HTTP " + response.status + " " + errorText.slice(0, 300));
    }
    throw new Error("GitHub write conflict retries exhausted for " + path);
  }

  let existingMonths = [];
  if (!partialMonths) {
    const directoryResponse = await api("data/monthly");
    if (directoryResponse.ok) {
      const entries = await directoryResponse.json();
      existingMonths = Array.isArray(entries) ? entries.filter(entry => entry.type === "file" && /^\d{4}-\d{2}\.json$/.test(entry.name)) : [];
    } else if (directoryResponse.status !== 404) {
      throw new Error("GitHub monthly snapshot directory lookup failed: HTTP " + directoryResponse.status);
    }
  } else {
    for (const month of partialMonths) if (!byMonth.has(month)) byMonth.set(month, []);
    existingMonths = await Promise.all(partialMonths.map(async month => {
      const file = await existingFile("data/monthly/" + month + ".json");
      return file ? { name: month + ".json", sha: file.sha, value: file.value } : null;
    }));
    existingMonths = existingMonths.filter(Boolean);
  }
  const existingByName = new Map(existingMonths.map(entry => [entry.name, entry]));
  let updated = 0;
  let unchanged = 0;
  for (const [month, monthRows] of byMonth) {
    if (partialMonths && !partialMonths.includes(month)) continue;
    const fileName = month + ".json";
    const listed = existingByName.get(fileName);
    const existing = listed?.value
      ? { sha: listed.sha, value: listed.value }
      : await existingFile("data/monthly/" + fileName);
    if (!monthRows.length && existing?.sha) {
      const response = await api("data/monthly/" + fileName, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Remove empty monthly results snapshot " + fileName, sha: existing.sha, branch })
      });
      if (!response.ok) throw new Error("GitHub delete failed for " + fileName + ": HTTP " + response.status + " " + (await response.text()).slice(0, 300));
      updated++;
    } else if (monthRows.length) {
      const status = await putJson("data/monthly/" + fileName,
        { app: "rk-bhai-results-portal", generatedAt: new Date().toISOString(), month, results: monthRows },
        "Update monthly results snapshot " + month, existing);
      if (status === "updated") updated++; else unchanged++;
    }
    existingByName.delete(fileName);
  }

  let deleted = 0;
  for (const [fileName, entry] of existingByName) {
    const response = await api("data/monthly/" + fileName, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Remove empty monthly results snapshot " + fileName,
        sha: entry.sha,
        branch
      })
    });
    if (!response.ok) throw new Error("GitHub delete failed for " + fileName + ": HTTP " + response.status + " " + (await response.text()).slice(0, 300));
    deleted++;
  }

  const cityFile = await existingFile("data/public-cities.json");
  const recentFile = await existingFile("data/recent-results.json");
  const cityStatus = await putJson(
    "data/public-cities.json",
    { app: "rk-bhai-results-portal", generatedAt: new Date().toISOString(), cities },
    "Update public city list",
    cityFile
  );
  const recentStatus = await putJson(
    "data/recent-results.json",
    { app: "rk-bhai-results-portal", generatedAt: new Date().toISOString(), results: recentRows },
    "Update recent public results snapshot",
    recentFile
  );
  console.log(
    "Monthly public snapshots synced:",
    updated, "updated,", unchanged, "unchanged,", deleted, "removed;",
    "recent:", recentRows.length, "records;",
    "cities:", cities.length, "cities;",
    "metadata:", cityStatus, recentStatus
  );
  return { updated, unchanged, deleted, recentCount: recentRows.length, cityCount: cities.length };
}

module.exports = { syncPublicSnapshots };
