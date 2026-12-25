"use strict";
(() => {
  // src/lib/alert/state.ts
  var MIN_REASON = 10;

  // src/extension/ui/icons.ts
  var s = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  var ICON = {
    shield: s(`<path d="M12 3 5 6v5.5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3Z"/>`),
    shieldCheck: s(`<path d="M12 3 5 6v5.5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>`),
    globe: s(`<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z"/>`),
    key: s(`<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>`),
    message: s(`<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/>`),
    download: s(`<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>`),
    app: s(`<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 12h6M12 9v6"/>`),
    terminal: s(`<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>`),
    bell: s(`<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2ZM10 20a2 2 0 0 0 4 0"/>`),
    alert: s(`<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>`),
    window: s(`<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M6 6h.01M8.5 6h.01"/>`),
    phone: s(`<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>`),
    link: s(`<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>`),
    puzzle: s(`<path d="M9 4h3a2 2 0 1 1 4 0h2v5a2 2 0 1 1 0 4v5h-5a2 2 0 1 0-4 0H4v-5a2 2 0 1 0 0-4V4h5Z"/>`),
    activity: s(`<path d="M3 12h4l3-8 4 16 3-8h4"/>`),
    ban: s(`<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>`),
    grid: s(`<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>`),
    user: s(`<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>`),
    check: s(`<path d="m5 12 5 5 9-10"/>`),
    x: s(`<path d="M6 6l12 12M18 6 6 18"/>`),
    arrowLeft: s(`<path d="M19 12H5M11 6l-6 6 6 6"/>`),
    external: s(`<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>`),
    flag: s(`<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>`),
    lock: s(`<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>`)
  };
  var LOGO = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs>
<linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27272a"/><stop offset="1" stop-color="#09090b"/></linearGradient></defs>
<path d="M24 3 7 9.5v12C7 32 14.2 41.3 24 44.5 33.8 41.3 41 32 41 21.5v-12L24 3Z" fill="url(#eg)" stroke="#facc15" stroke-width="2" stroke-linejoin="round"/>
<path d="m16.5 24 5.2 5.2 10-10.4" fill="none" stroke="#facc15" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  var svgSeq = 0;
  function uniqueIds(svg) {
    const n = ++svgSeq;
    return svg.replace(/id="([^"]+)"/g, `id="$1-${n}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${n})`);
  }
  function statusShield(level) {
    const c = { ok: ["#34c77b", "#15803d"], info: ["#71717a", "#3f3f46"], warn: ["#fb923c", "#c2410c"], bad: ["#f87171", "#dc2626"] }[level];
    const mark = level === "info" ? `<circle cx="32" cy="22" r="3.2" fill="#fff"/><path d="M32 30v14" stroke="#fff" stroke-width="5" stroke-linecap="round"/>` : level === "ok" ? `<path d="m22 33 7 7 13-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` : level === "warn" ? `<path d="M32 21v13" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="32" cy="42" r="3" fill="#fff"/>` : `<path d="m25 25 14 14M39 25 25 39" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`;
    return uniqueIds(`<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="sg-${level}" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient></defs>
<path d="M32 4 9 12.5v16C9 42.5 18.8 55 32 59.5 45.2 55 55 42.5 55 28.5v-16L32 4Z" fill="url(#sg-${level})"/>${mark}</svg>`);
  }

  // src/extension/warning.ts
  var q = new URLSearchParams(location.search);
  var rule = q.get("rule") ?? "lookalike";
  var severity = q.get("severity") ?? "critical";
  var domain = q.get("host") ?? "";
  var platform = q.get("platform") ?? "none";
  var target = q.get("target") ?? "";
  var TITLE = {
    "lookalike": "This is a fake website",
    "known-phishing": "Known phishing site blocked",
    "oauth-consent": "This app was stopped from reaching your account"
  };
  var KIND = {
    "lookalike": "Fake website",
    "known-phishing": "Phishing",
    "oauth-consent": "Account takeover attempt"
  };
  var $ = (id) => document.getElementById(id);
  $("logo").innerHTML = LOGO;
  $("shield").innerHTML = statusShield(severity === "critical" ? "bad" : "warn");
  $("ic-globe").innerHTML = ICON.globe;
  $("ic-back").innerHTML = ICON.arrowLeft;
  var critical = severity === "critical";
  $("title").textContent = critical ? TITLE[rule] ?? "This page was blocked" : rule === "lookalike" ? "This may be a fake website" : "Check this page before you continue";
  $("kind").textContent = `${critical ? "Blocked" : "Warning"} \xB7 ${KIND[rule] ?? "Unsafe page"}`;
  if (!critical) {
    $("kind").className = "pill warn";
    document.body.classList.add("warn");
  }
  document.title = `${critical ? "Blocked" : "Warning"} \xB7 Eloguard`;
  $("domain").textContent = domain;
  $("reason").textContent = q.get("reason") ?? "";
  if (severity === "critical") $("override").remove();
  $("leave").addEventListener("click", () => {
    $("leave").disabled = true;
    // The worker answers false when it could not move the tab: leave on our own, as content.js does.
    chrome.runtime.sendMessage({ type: "leave", alert: { rule, severity, platform, domain, resolution: "left_page", note: "" } }).then((ok) => {
      if (ok !== true) location.replace("about:blank");
    }).catch(() => {
      location.replace("about:blank");
    });
  });
  $("show")?.addEventListener("click", () => {
    $("why").hidden = false;
    $("note").focus();
  });
  $("go")?.addEventListener("click", () => {
    const note = $("note").value.trim();
    if (note.length < MIN_REASON) {
      $("hint").textContent = `Write at least ${MIN_REASON} characters. Your manager will see this.`;
      return;
    }
    const go = $("go");
    if (go.disabled) return;
    go.disabled = true;
    void chrome.runtime.sendMessage({
      type: "allowOnce",
      host: (() => {
        try {
          return new URL(target).hostname;
        } catch {
          return domain;
        }
      })(),
      target,
      alert: { rule, severity, platform, domain, resolution: "overridden", note }
    }).then((ok) => {
      if (ok !== true) {
        $("hint").textContent = "This page cannot be opened from here. Ask the manager.";
      }
    }, () => {
      go.disabled = false;
      $("hint").textContent = "Eloguard is restarting. Try again in a moment.";
    });
  });
  $("mistake").addEventListener("click", async () => {
    $("mistake").disabled = true;
    try {
      await chrome.runtime.sendMessage({ type: "report", report: { domain, kind: "mistake" } });
      $("mistake-msg").textContent = "Reported. The manager will review it.";
    } catch {
      $("mistake").disabled = false;
      $("mistake-msg").textContent = "Could not send. Try again in a moment.";
    }
  });
})();
