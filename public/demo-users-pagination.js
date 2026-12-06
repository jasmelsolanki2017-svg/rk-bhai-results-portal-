(() => {
  "use strict";
  const PAGE_SIZE = 5;
  let page = 1;
  let query = "";
  let status = "ALL";
  let list, searchInput, statusSelect, pageInfo, prevButton, nextButton;
  const style = document.createElement("style");
  style.textContent = `
    #demoUsersPagerControls{display:grid;grid-template-columns:minmax(0,1fr) minmax(130px,.55fr);gap:8px;margin:12px 0}
    #demoUsersPagerControls input,#demoUsersPagerControls select{width:100%;min-width:0;padding:10px;border:1px solid #75613e;border-radius:9px;background:#17130d;color:#f4e5bd}
    #demoUsersPager{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0 4px;padding:8px 0}
    #demoUsersPager button{padding:8px 12px;border:1px solid #8c7540;border-radius:8px;background:#211a0d;color:#f4d58b}
    #demoUsersPager button:disabled{opacity:.4}
    #demoUsersPagerInfo{font-size:12px;color:#b9b0a0;text-align:center}
    @media(max-width:420px){#demoUsersPagerControls{grid-template-columns:1fr}#demoUsersPager button{padding:7px 9px}}
  `;
  document.head.appendChild(style);

  function setup() {
    list = document.getElementById("demoPlayerRequests");
    if (!list || document.getElementById("demoUsersPagerControls")) return !!list;
    const controls = document.createElement("div");
    controls.id = "demoUsersPagerControls";
    controls.innerHTML = '<input id="demoUsersSearch" type="search" placeholder="नाम या मोबाइल नंबर खोजें…" aria-label="Demo User खोजें"><select id="demoUsersStatus" aria-label="Status Filter"><option value="ALL">सभी Status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="disabled">Disabled</option></select>';
    list.parentNode.insertBefore(controls, list);
    const pager = document.createElement("div");
    pager.id = "demoUsersPager";
    pager.innerHTML = '<button type="button" id="demoUsersPrev">‹ पिछला</button><span id="demoUsersPagerInfo"></span><button type="button" id="demoUsersNext">अगला ›</button>';
    list.parentNode.insertBefore(pager, list.nextSibling);
    searchInput = document.getElementById("demoUsersSearch");
    statusSelect = document.getElementById("demoUsersStatus");
    pageInfo = document.getElementById("demoUsersPagerInfo");
    prevButton = document.getElementById("demoUsersPrev");
    nextButton = document.getElementById("demoUsersNext");
    searchInput.addEventListener("input", () => { query = searchInput.value.trim().toLocaleLowerCase("hi"); page = 1; render(); });
    statusSelect.addEventListener("change", () => { status = statusSelect.value; page = 1; render(); });
    prevButton.addEventListener("click", () => { if (page > 1) { page--; render(); } });
    nextButton.addEventListener("click", () => { page++; render(); });
    new MutationObserver(() => render()).observe(list, { childList: true });
    render();
    return true;
  }

  function render() {
    if (!list || !pageInfo) return;
    const cards = [...list.querySelectorAll(":scope > .admin-row")];
    const filtered = cards.filter(card => {
      const text = card.textContent.toLocaleLowerCase("hi");
      const statusMatch = status === "ALL" || new RegExp("Status:\\s*" + status + "\\b", "i").test(card.textContent);
      return statusMatch && (!query || text.includes(query));
    });
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(page, pages);
    const visible = new Set(filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
    cards.forEach(card => { card.hidden = !visible.has(card); });
    const empty = list.querySelector(":scope > .demo-users-empty");
    if (empty) empty.remove();
    if (!filtered.length) {
      const message = document.createElement("p");
      message.className = "muted demo-users-empty";
      message.textContent = cards.length ? "इस Search / Filter में कोई User नहीं मिला।" : "अभी कोई Demo registration नहीं है।";
      list.appendChild(message);
    }
    pageInfo.textContent = filtered.length + " Users · Page " + page + " / " + pages;
    prevButton.disabled = page <= 1;
    nextButton.disabled = page >= pages;
    document.getElementById("demoUsersPager").hidden = filtered.length <= PAGE_SIZE;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();