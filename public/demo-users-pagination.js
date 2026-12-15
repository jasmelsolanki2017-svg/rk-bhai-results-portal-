(() => {
  "use strict";
  const PAGE_SIZE = 10;
  let list, searchInput, statusSelect, pageInfo, prevButton, nextButton, searchTimer;
  const state = window.demoUsersPageState || { page: 1, search: "", status: "ALL" };
  window.demoUsersPageState = state;

  const style = document.createElement("style");
  style.textContent = `
    #demoPlayerRequests > .admin-row[hidden]{display:none!important}
    #demoUsersPagerControls{display:grid;grid-template-columns:minmax(0,1fr) minmax(130px,.55fr);gap:8px;margin:12px 0}
    #demoUsersPagerControls input,#demoUsersPagerControls select{width:100%;min-width:0;padding:10px;border:1px solid #75613e;border-radius:9px;background:#17130d;color:#f4e5bd}
    #demoUsersPager{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0 4px;padding:8px 0}
    #demoUsersPager button{padding:8px 12px;border:1px solid #8c7540;border-radius:8px;background:#211a0d;color:#f4d58b}
    #demoUsersPager button:disabled{opacity:.4}
    #demoUsersPagerInfo{font-size:12px;color:#b9b0a0;text-align:center}
    @media(max-width:420px){#demoUsersPagerControls{grid-template-columns:1fr}#demoUsersPager button{padding:7px 9px}}
  `;
  document.head.appendChild(style);

  function load() {
    if (typeof window.refreshDemoManagement === "function") {
      pageInfo.textContent = "लोड हो रहा है…";
      prevButton.disabled = true;
      nextButton.disabled = true;
      window.refreshDemoManagement().catch(error => {
        pageInfo.textContent = error.message || "Users लोड नहीं हो सके।";
      });
    }
  }

  function setup() {
    list = document.getElementById("demoPlayerRequests");
    if (!list || document.getElementById("demoUsersPagerControls")) return;
    const controls = document.createElement("div");
    controls.id = "demoUsersPagerControls";
    controls.innerHTML = '<input id="demoUsersSearch" type="search" placeholder="नाम, मोबाइल या Email खोजें…" aria-label="Demo User खोजें"><select id="demoUsersStatus" aria-label="Status Filter"><option value="ALL">सभी Status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="disabled">Disabled</option></select>';
    list.parentNode.insertBefore(controls, list);
    const pager = document.createElement("div");
    pager.id = "demoUsersPager";
    pager.innerHTML = '<button type="button" id="demoUsersPrev">‹ पिछला</button><span id="demoUsersPagerInfo">लोड हो रहा है…</span><button type="button" id="demoUsersNext">अगला ›</button>';
    list.parentNode.insertBefore(pager, list.nextSibling);
    searchInput = document.getElementById("demoUsersSearch");
    statusSelect = document.getElementById("demoUsersStatus");
    pageInfo = document.getElementById("demoUsersPagerInfo");
    prevButton = document.getElementById("demoUsersPrev");
    nextButton = document.getElementById("demoUsersNext");
    searchInput.value = state.search || "";
    statusSelect.value = state.status || "ALL";
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.search = searchInput.value.trim();
        state.page = 1;
        load();
      }, 300);
    });
    statusSelect.addEventListener("change", () => {
      state.status = statusSelect.value;
      state.page = 1;
      load();
    });
    prevButton.addEventListener("click", () => {
      if (state.page > 1) { state.page--; load(); }
    });
    nextButton.addEventListener("click", () => {
      state.page++;
      load();
    });
    load();
  }

  window.updateDemoUsersPager = data => {
    if (!pageInfo) return;
    const total = Number(data.total || 0);
    const pages = Number(data.pages || 1);
    state.page = Number(data.page || 1);
    pageInfo.textContent = total
      ? total.toLocaleString("en-IN") + " Users · Page " + state.page + " / " + pages + " · एक बार में " + PAGE_SIZE
      : "कोई User नहीं मिला।";
    prevButton.disabled = state.page <= 1;
    nextButton.disabled = state.page >= pages;
    document.getElementById("demoUsersPager").hidden = pages <= 1;
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  else setup();
})();