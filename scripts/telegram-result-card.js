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

// Shared premium card for Admin, Superuser and automatic Telegram publishing.
async function createResultCardPng(title, resultText, resultDate) {
  const market = xml(String(title || "").toUpperCase().slice(0, 24));
  const result = String(resultText || "—").slice(0, 12);
  const safeResult = xml(result);
  const date = xml(indiaDate(resultDate));
  const resultFont = result.length > 8 ? 166 : result.length > 5 ? 205 : 250;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#101827"/><stop offset=".52" stop-color="#080d17"/><stop offset="1" stop-color="#17120b"/>
      </linearGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#fff0bd"/><stop offset=".32" stop-color="#e7bd65"/><stop offset=".68" stop-color="#b77b25"/><stop offset="1" stop-color="#ffe6a0"/>
      </linearGradient>
      <radialGradient id="halo">
        <stop offset="0" stop-color="#d5a34c" stop-opacity=".22"/><stop offset="1" stop-color="#d5a34c" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="resultPanel" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1d2938"/><stop offset="1" stop-color="#0c121d"/>
      </linearGradient>
      <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="18"/>
      </filter>
    </defs>
    <rect width="1080" height="1350" fill="url(#bg)"/>
    <circle cx="540" cy="700" r="540" fill="url(#halo)"/>
    <circle cx="540" cy="700" r="340" fill="#d5a34c" opacity=".045" filter="url(#shadow)"/>
    <rect x="30" y="30" width="1020" height="1290" rx="34" fill="none" stroke="url(#gold)" stroke-width="5"/>
    <rect x="49" y="49" width="982" height="1252" rx="25" fill="none" stroke="#f4d99b" stroke-opacity=".24" stroke-width="2"/>
    <g fill="url(#gold)">
      <path d="M540 100 L560 135 L601 141 L571 170 L578 211 L540 191 L502 211 L509 170 L479 141 L520 135 Z"/>
      <circle cx="540" cy="100" r="5" fill="#fff4ce"/>
    </g>
    <g text-anchor="middle" font-family="Arial, sans-serif">
      <text x="540" y="270" font-size="76" font-weight="900" letter-spacing="7" fill="url(#gold)">SATTA KING</text>
      <text x="540" y="326" font-size="27" font-weight="bold" letter-spacing="8" fill="#dbe3ef">OFFICIAL RESULTS</text>
      <path d="M185 375 H895" stroke="url(#gold)" stroke-width="3" opacity=".9"/>
      <circle cx="540" cy="375" r="7" fill="#f3d48e"/>
      <text x="540" y="470" font-size="34" font-weight="bold" letter-spacing="5" fill="#d9b66d">TODAY'S RESULT</text>
      <text x="540" y="590" font-size="66" font-weight="bold" fill="#ffffff">${market}</text>
      <text x="540" y="650" font-size="31" fill="#b9c4d4">${date}</text>
      <rect x="115" y="720" width="850" height="365" rx="38" fill="#d5a34c" opacity=".12"/>
      <rect x="125" y="710" width="830" height="365" rx="34" fill="url(#resultPanel)" stroke="url(#gold)" stroke-width="4"/>
      <path d="M185 760 H895" stroke="#d5a34c" stroke-opacity=".55" stroke-width="2"/>
      <text x="540" y="825" font-size="31" font-weight="bold" letter-spacing="5" fill="#e7c77f">PUBLISHED RESULT</text>
      <text x="540" y="1000" font-size="${resultFont}" font-weight="900" fill="#ffffff">${safeResult}</text>
      <path d="M185 1125 H895" stroke="url(#gold)" stroke-width="2" opacity=".7"/>
      <text x="540" y="1190" font-size="29" font-weight="bold" letter-spacing="3" fill="#e8c77e">RESULTS  •  RECORDS  •  UPDATES</text>
      <text x="540" y="1260" font-size="23" letter-spacing="4" fill="#8f9bad">THANK YOU FOR YOUR SUPPORT</text>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { createResultCardPng };
