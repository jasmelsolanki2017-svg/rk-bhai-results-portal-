(()=>{ 
 const style=document.createElement("style");
 style.textContent=".admin-dashboard-shortcut{position:fixed!important;right:12px!important;bottom:calc(12px + env(safe-area-inset-bottom,0px))!important;z-index:2147483000!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;padding:9px 13px!important;border:1px solid #d6ad55!important;border-radius:999px!important;background:linear-gradient(135deg,#f4d58b,#c99535)!important;color:#17110a!important;font:800 12px/1.2 system-ui,sans-serif!important;text-decoration:none!important;box-shadow:0 4px 16px #0008!important;min-height:36px!important;box-sizing:border-box!important}.admin-dashboard-shortcut:active{transform:scale(.97)}@media(max-width:480px){.admin-dashboard-shortcut{right:9px!important;bottom:calc(9px + env(safe-area-inset-bottom,0px))!important;padding:8px 11px!important;font-size:11px!important;min-height:34px!important}}";
 document.head.appendChild(style);
 const existing=[...document.querySelectorAll('a[href="/admin"],a[href^="/admin?"]')].find(a=>!a.closest("#dashboardSideMenu,[hidden],nav"));
 const link=existing||document.createElement("a");
 link.href="/admin";link.textContent="▦ Admin Dashboard";link.setAttribute("aria-label","Admin Dashboard");link.title="Admin Dashboard";link.classList.add("admin-dashboard-shortcut");
 if(!existing)document.body.appendChild(link);
})();