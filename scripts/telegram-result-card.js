const sharp = require("sharp");

function xml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  })[ch]);
}

function indiaDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "आज";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC", day: "2-digit", month: "long", year: "numeric"
  }).format(date);
}

// Keep automatic Telegram cards visually identical to the approved Admin share card.
async function createResultCardPng(title, resultText, resultDate) {
  const market = xml(String(title || "").toUpperCase().slice(0, 24));
  const result = String(resultText || "—").slice(0, 12);
  const safeResult = xml(result);
  const date = xml(indiaDate(resultDate));
  const resultFont = result.length > 8 ? 170 : result.length > 5 ? 210 : 250;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#21172f"/><stop offset=".52" stop-color="#101827"/><stop offset="1" stop-color="#080d18"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="48%" r="60%">
        <stop offset="0" stop-color="#d5a046" stop-opacity=".20"/><stop offset="1" stop-color="#d5a046" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="panel" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#30233d"/><stop offset=".5" stop-color="#49351d"/><stop offset="1" stop-color="#30233d"/>
      </linearGradient>
    </defs>
    <rect width="1080" height="1350" fill="url(#bg)"/>
    <rect width="1080" height="1350" fill="url(#glow)"/>
    <rect x="34" y="34" width="1012" height="1282" fill="none" stroke="#d6a84f" stroke-width="7"/>
    <rect x="54" y="54" width="972" height="1242" fill="none" stroke="#ffe1a5" stroke-opacity=".38" stroke-width="2"/>
    <g text-anchor="middle" font-family="Arial, sans-serif">
      <text x="540" y="170" font-size="66" font-weight="bold" fill="#f6d58d">👑 Satta king 👑</text>
      <text x="540" y="232" font-size="42" font-weight="bold" fill="#ffffff">RESULTS PORTAL</text>
      <path d="M170 292 H910" stroke="#d6a84f" stroke-width="3"/>
      <text x="540" y="385" font-size="44" font-weight="bold" fill="#ffffff">TODAY'S RESULT</text>
      <text x="540" y="520" font-size="76" font-weight="bold" fill="#f6d58d">${market}</text>
      <text x="540" y="590" font-size="36" fill="#e4e9f2">${date}</text>
      <rect x="115" y="665" width="850" height="335" rx="34" fill="url(#panel)" stroke="#e0b75f" stroke-width="4"/>
      <text x="540" y="735" font-size="36" font-weight="bold" fill="#f7dfaa">PUBLISHED RESULT</text>
      <text x="540" y="925" font-size="${resultFont}" font-weight="bold" fill="#ffffff">${safeResult}</text>
      <path d="M170 1050 H910" stroke="#d6a84f" stroke-width="3"/>
      <text x="540" y="1120" font-size="36" font-weight="bold" fill="#f6d58d">MORE RESULTS &amp; OLD RECORDS</text>
      <text x="540" y="1280" font-size="26" fill="#c5a66c">THANK YOU FOR YOUR SUPPORT</text>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { createResultCardPng };
