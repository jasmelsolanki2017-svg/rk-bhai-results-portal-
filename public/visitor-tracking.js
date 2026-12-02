// Visitor tracking is intentionally disabled.
// This prevents public pages from sending visitor, heartbeat, and online-counter
// requests to the Render backend. Existing historical visitor records are untouched.
(() => {
  window.__rkBhaiVisitorTracked = true;
})();
