// C.A.R.E extension — on-page panel (content script).
//
// WHY this exists (founder feedback, 2026-07-22): the browser-action POPUP auto-closes the moment you click
// the page — which is fatal here, because using the tools means selecting text ON the page. A popup can't be
// "minimizable" or "not auto-close" (that's inherent to popups). So the UI is an injected in-page panel that:
//   • stays open until you close it (does not auto-close),
//   • minimizes to a small floating bubble,
//   • has an explicit ✕ close button.
//
// Injected via chrome.scripting.executeScript(["config.js","adapters.js","content.js"]) from the background
// worker on the toolbar-icon click, sharing their isolated-world globals (getApiBase/getToken/CARE_TOOLS from
// config.js; careAdapterFor from adapters.js). Network calls go through the worker (CORS) — see runTool.
// Style-isolated in a Shadow DOM so the host page's CSS can't touch it and vice-versa.
//
// §3.4 / D1: the panel reads only the text YOU selected, sends it to run the tool, and stores nothing locally.

(() => {
  // ── Idempotent mount: the icon toggles the panel instead of stacking copies ──────────────────────────────
  const HOST_ID = "care-ext-overlay-host";
  // A panel left open across an extension update can no longer reach the extension: Run said "Couldn't reach
  // C.A.R.E. Check your connection." and the icon only hid and showed it (supervisor round 21). Such a panel, or one
  // built by an older version, is replaced on the click; what was typed in it is kept in storage and comes back.
  const runningVersion = (() => {
    try { return chrome.runtime.getManifest().version || ""; } catch { return ""; }
  })();
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (existing.dataset.version === runningVersion && existing.dataset.stale !== "1") {
      // Already mounted → toggle visibility (icon acts as show/hide). ✕ fully removes; this just hides.
      const hidden = existing.style.display === "none";
      existing.style.display = hidden ? "block" : "none";
      return;
    }
    existing.remove();
  }

  let currentSelection = "";
  // Who sent the LAST message in the current selection (founder request 2026-07-23). Set by an
  // adapter that can read it from the DOM (WhatsApp); "unknown" for manual selections and adapters
  // that can't reliably tell. Sent ONLY on the Co-Pilot call, to pick reply-vs-follow-up mode.
  let currentLastSpeaker = "unknown";
  // Resolved from getApiBase() on each render(); used to link the Spawn draft back to the workspace so the tool
  // doesn't dead-end (§1.5.1 workflow continuity). Safe default until the first render resolves it.
  let apiBase = "https://elostate.com";

  // ── What the agent types is never thrown away (founder report 2026-12-24) ────────────────────────────────
  // The Formulate intent and the Coach draft used to live inside the result box, which every outcome redrew: a
  // run's "Running…", an error, and above all an ended sign-in, which rebuilt the whole panel as the Sign in screen
  // and rebuilt it again when the sign-in came back. Each tool's text now lives here, outside anything that is
  // redrawn; the form shows it back, and it is also kept in the extension's own storage (never the page's) until the
  // tool runs, so closing the panel or reloading the page while signing in loses nothing either. Disconnect clears it.
  const DRAFTS_KEY = "careToolDrafts";
  const toolInputs = {};
  // Kept per person and per page (cross-exam round 18). Stored as { owner, pages: { [page]: { at, tools } } }:
  //  - owner is the signed-in person (the token's sub). Text is given back only to that person; a different person
  //    signing in on this browser clears it, so the next rep never sees the last one's words.
  //  - page is where it was typed, so two tabs on two tickets never overwrite or show each other's text.
  // Each save reads the store and changes only this page's entry.
  // Read when the text is typed and when it is given back, never once at load (cross-exam round 19): on a help desk
  // that changes its address without reloading, a key fixed at load filed text typed on the next ticket under the first.
  function pageKey() {
    try { return location.host + location.pathname + location.search + location.hash; } catch { return "page"; }
  }
  const MAX_PAGES = 30;
  function tokenSub(token) {
    try {
      const part = String(token || "").split(".")[1];
      if (!part) return null;
      const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
      return typeof json.sub === "string" ? json.sub : null;
    } catch {
      return null;
    }
  }
  // The person whose panel this is: set from the token, kept after a sign-in ends (the text is still theirs).
  let draftOwner = null;
  // What extension storage holds, as far as this panel can know: read when the panel loads, then kept in step with every
  // change Chrome reports (this panel's saves, another tab's, a removal). The update notice says "kept" only when the
  // box matches what it holds for the page's CURRENT address, which is what the new panel gives back: on a help desk the
  // address changes from one conversation to the next without a reload (cross-exam round 23).
  let storeMirror = { owner: null, pages: {} };
  function keptFor(toolKey) {
    const mine = storeMirror.pages && storeMirror.pages[pageKey()];
    return mine && mine.tools ? mine.tools[toolKey] : undefined;
  }
  function mirrorFrom(v) {
    storeMirror = v && typeof v === "object" && v.pages && typeof v.pages === "object" ? v : { owner: null, pages: {} };
  }
  async function readStore() {
    try {
      const got = await chrome.storage.local.get(DRAFTS_KEY);
      const s = got && got[DRAFTS_KEY];
      if (s && typeof s === "object" && s.pages && typeof s.pages === "object") return s;
    } catch {
      /* storage unavailable */
    }
    return { owner: null, pages: {} };
  }
  // Counts sign-ins heard while the panel is open. One that lands while the kept text is still loading is what the
  // loader judges by, so it cannot hand the next person's typing to the last one (cross-exam round 21).
  let signInsHeard = 0;
  const draftsLoaded = (async () => {
    try {
      let heard = signInsHeard;
      let [store, token] = await Promise.all([readStore(), getToken()]);
      while (heard !== signInsHeard) {
        heard = signInsHeard;
        [store, token] = await Promise.all([readStore(), getToken()]);
      }
      mirrorFrom(store);
      const sub = tokenSub(token);
      draftOwner = sub || store.owner || null;
      // Given back only to the person who typed it. Signed out with nobody to compare: held until a sign-in says who.
      // A sign-in whose person cannot be read from the token is not proven to be the same person either.
      if (store.owner && token && store.owner !== sub) {
        await chrome.storage.local.remove(DRAFTS_KEY);
        mirrorFrom(null);
        draftOwner = sub;
        return;
      }
      const mine = store.pages[pageKey()];
      if (mine && mine.tools && typeof mine.tools === "object") {
        for (const [k, v] of Object.entries(mine.tools)) {
          if (typeof v !== "string") continue;
          if (!(k in toolInputs)) toolInputs[k] = v;
        }
      }
    } catch {
      /* storage unavailable: the text is still kept for as long as the panel is open */
    }
  })();
  let saving = Promise.resolve();
  // Saves one tool's text (or forgets it when empty), leaving every other tool and page as stored: another tab on the
  // same page keeps its own tools (cross-exam round 18).
  function saveDrafts(key) {
    const text = typeof toolInputs[key] === "string" ? toolInputs[key] : "";
    const page = pageKey();
    // One save at a time from this panel, so a slow read never writes an older value over a newer one.
    saving = saving.then(async () => {
      try {
        const store = await readStore();
        // Someone else's kept text is never mixed with this person's.
        const pages = store.owner && draftOwner && store.owner !== draftOwner ? {} : { ...store.pages };
        const tools = { ...((pages[page] && pages[page].tools) || {}) };
        if (text.trim()) tools[key] = text;
        else delete tools[key];
        if (Object.keys(tools).length) pages[page] = { at: Date.now(), tools };
        else delete pages[page];
        const keep = Object.entries(pages).sort((x, y) => (y[1]?.at || 0) - (x[1]?.at || 0)).slice(0, MAX_PAGES);
        const next = { owner: draftOwner || store.owner || null, pages: Object.fromEntries(keep) };
        await chrome.storage.local.set({ [DRAFTS_KEY]: next });
        mirrorFrom(next);
      } catch {
        /* storage unavailable: kept in memory only */
      }
    });
    return saving;
  }
  // The tools view is built once and then only updated: a sign-in that ends or comes back never rebuilds it.
  let toolsMounted = false;

  // ── Shadow host ──────────────────────────────────────────────────────────────────────────────────────────
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.version = runningVersion;
  // Fixed, top-right, above almost everything. The host is a positioning shell; the panel lives in the shadow.
  host.style.cssText =
    "position:fixed;top:16px;right:16px;z-index:2147483646;width:auto;height:auto;margin:0;padding:0;";
  // mode:"closed" so the host page can't read the panel's contents via host.shadowRoot (the rendered output is
  // C.A.R.E analysis the page never had). We keep our own `root` reference regardless.
  const root = host.attachShadow({ mode: "closed" });
  document.documentElement.appendChild(host);

  // ink-950 #09090B ground, ink-900 #18181B panel, ember-400 #FACC15 accent — matches the C.A.R.E surface.
  const style = document.createElement("style");
  style.textContent = `
    :host, * { box-sizing: border-box; }
    .panel {
      width: 360px; max-width: calc(100vw - 32px); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: #18181B; color: #FAFAFA; border: 1px solid rgba(255,255,255,0.10);
      border-radius: 14px; box-shadow: 0 20px 60px -12px rgba(0,0,0,0.65); overflow: hidden;
    }
    .hd { display:flex; align-items:center; gap:8px; padding:12px 12px 12px 14px; cursor:move; user-select:none;
      background:#09090B; border-bottom:1px solid rgba(255,255,255,0.08); }
    .brand { display:flex; align-items:center; gap:8px; font-weight:700; letter-spacing:0.02em; font-size:14px; }
    .dot { width:8px; height:8px; border-radius:50%; background:#3f3f46; box-shadow:0 0 0 0 rgba(250,204,21,0); }
    .dot.on { background:#22c55e; }
    .ver { font-size:10px; color:#71717a; font-weight:500; text-transform:uppercase; letter-spacing:0.08em; }
    .hd-sp { flex:1; }
    .icobtn { width:26px; height:26px; display:grid; place-items:center; border:none; border-radius:7px;
      background:transparent; color:#a1a1aa; cursor:pointer; font-size:15px; line-height:1; }
    .icobtn:hover { background:rgba(255,255,255,0.08); color:#fafafa; }
    .body { padding:14px; max-height:70vh; overflow:auto; }
    .consent { font-size:11px; line-height:1.5; color:#a1a1aa; background:rgba(255,255,255,0.03);
      border:1px solid rgba(255,255,255,0.06); border-radius:9px; padding:9px 11px; margin-bottom:12px; }
    .consent b { color:#e4e4e7; font-weight:600; }
    .primary { width:100%; border:none; border-radius:10px; background:#FACC15; color:#09090B; font-weight:700;
      font-size:14px; padding:11px; cursor:pointer; transition:background .12s; }
    .primary:hover:not(:disabled) { background:#EAB308; }
    button:disabled { opacity:.5; cursor:default; }
    .primary:disabled { opacity:.5; cursor:default; }
    .ghost { width:100%; margin-top:8px; border:1px solid rgba(255,255,255,0.14); border-radius:10px;
      background:transparent; color:#e4e4e7; font-weight:600; font-size:12.5px; padding:9px; cursor:pointer; }
    .ghost:hover:not(:disabled) { background:rgba(255,255,255,0.05); border-color:rgba(255,255,255,0.24); }
    .ghost:disabled { opacity:.45; cursor:not-allowed; }
    .selinfo { font-size:11px; color:#a1a1aa; margin:10px 2px 4px; line-height:1.45; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px; }
    .tool { text-align:left; border:1px solid rgba(255,255,255,0.09); border-radius:10px; background:rgba(255,255,255,0.02);
      color:#fafafa; padding:9px 10px; cursor:pointer; transition:border-color .12s, background .12s; }
    .tool:hover:not(:disabled) { border-color:rgba(250,204,21,0.5); background:rgba(250,204,21,0.06); }
    .tool:disabled { opacity:.55; cursor:default; }
    .t-label { display:block; font-weight:600; font-size:12.5px; }
    .t-desc { display:block; font-size:10.5px; color:#a1a1aa; margin-top:2px; line-height:1.35; }
    .soon { display:inline-block; font-size:8.5px; font-weight:700; letter-spacing:0.06em; color:#FACC15;
      vertical-align:top; margin-left:4px; }
    .result { margin-top:12px; font-size:12.5px; line-height:1.55; color:#e4e4e7; white-space:pre-wrap;
      background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:11px; }
    .rhead { display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; }
    .rlabel { font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.09em; color:#FACC15; }
    .copybtn { font-size:10px; font-weight:600; color:#a1a1aa; background:transparent; border:1px solid rgba(255,255,255,0.14);
      border-radius:6px; padding:2px 8px; cursor:pointer; }
    .copybtn:hover { color:#fafafa; border-color:rgba(255,255,255,0.3); }
    /* Tool input (Coach draft / Formulate intent) + rich result rendering */
    .ilabel { display:block; font-size:11px; color:#a1a1aa; margin:2px 0 6px; }
    .tinput { width:100%; min-height:72px; resize:vertical; font-family:inherit; font-size:12.5px; line-height:1.5;
      color:#fafafa; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); border-radius:9px;
      padding:9px 10px; margin-bottom:9px; }
    .tinput:focus { outline:none; border-color:rgba(250,204,21,0.5); }
    .rnote { font-size:11px; line-height:1.5; color:#a1a1aa; margin-top:8px; white-space:pre-wrap; }
    .cbadge { font-size:9px; font-weight:700; text-transform:uppercase; letter-spacing:0.07em; padding:2px 7px;
      border-radius:999px; margin-right:auto; }
    .cb-correct { background:rgba(34,197,94,0.15); color:#4ade80; }
    .cb-unclear { background:rgba(250,204,21,0.15); color:#FACC15; }
    .cb-unproductive, .cb-negative { background:rgba(248,113,113,0.15); color:#f87171; }
    .csug { margin-top:8px; padding:9px 10px; border-radius:8px; background:rgba(250,204,21,0.06);
      border:1px solid rgba(250,204,21,0.18); color:#fafafa; white-space:pre-wrap; }
    .cprin { font-size:10.5px; color:#71717a; margin-top:8px; font-style:italic; }
    .ttitle { font-weight:700; font-size:13.5px; color:#fafafa; margin-bottom:2px; }
    .tsteps { margin:8px 0 0; padding-left:18px; font-size:12px; line-height:1.5; color:#e4e4e7; }
    .tsteps li { margin-bottom:3px; }
    .ft { display:flex; align-items:center; justify-content:space-between; padding:9px 14px; font-size:11px;
      color:#71717a; border-top:1px solid rgba(255,255,255,0.07); background:#09090B; }
    .link { color:#FACC15; cursor:pointer; text-decoration:none; }
    .link:hover { text-decoration:underline; }
    .hide { display:none !important; }
    .signbar { margin:0 0 10px; padding:9px 10px; border-radius:9px; font-size:12px; line-height:1.5; color:#fde68a;
      background:rgba(250,204,21,0.08); border:1px solid rgba(250,204,21,0.25); }
    .signbar button { margin:6px 0 0; }
    .toolform { margin-top:12px; }
    .spin { display:inline-block; width:10px; height:10px; border:2px solid rgba(250,204,21,0.3);
      border-top-color:#FACC15; border-radius:50%; animation:cspin .7s linear infinite; vertical-align:middle; margin-right:5px; }
    @keyframes cspin { to { transform:rotate(360deg); } }
    /* Minimized bubble */
    .bubble { width:46px; height:46px; border-radius:50%; background:#FACC15; color:#09090B; border:none;
      cursor:pointer; font-weight:800; font-size:15px; display:grid; place-items:center;
      box-shadow:0 10px 30px -8px rgba(0,0,0,0.6); }
    .bubble:hover { background:#EAB308; }
  `;
  root.appendChild(style);

  // ── Markup ───────────────────────────────────────────────────────────────────────────────────────────────
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="panel" id="panel">
      <div class="hd" id="hd">
        <span class="brand"><span class="dot" id="dot"></span> C.A.R.E</span>
        <span class="hd-sp"></span>
        <span class="ver">v0.3</span>
        <button class="icobtn" id="minBtn" title="Minimize">–</button>
        <button class="icobtn" id="closeBtn" title="Close">✕</button>
      </div>
      <div class="body" id="body"></div>
      <div class="ft">
        <span id="apiLabel">elostate.com</span>
        <span id="connState"></span>
      </div>
    </div>
    <button class="bubble hide" id="bubble" title="Open C.A.R.E">C</button>
  `;
  root.appendChild(wrap);

  const $ = (id) => root.getElementById(id);
  // Escape for HTML — &<> AND both quote styles, so esc() is safe in ATTRIBUTE contexts too (e.g.
  // placeholder="${esc(...)}", href="${esc(...)}"), not only element content. The attribute uses are safe
  // today only because their data (static tool config, the configured apiBase) happens to carry no quotes —
  // a quote-unsafe escape one data-source change from an attribute-injection XSS. Quote-escaping is harmless
  // in element content (&quot;/&#39; render as "/'), and the raw copyText (not this) is what wireCopy copies.
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ── Keep keystrokes INSIDE the panel (founder report 2026-07-23: "can't type") ───────────────────────────
  // The panel lives in a CLOSED shadow DOM injected into the host page. Keyboard/input events are composed:true,
  // so without this they bubble OUT of the shadow to the host document — where shadow retargeting makes the
  // event target our host <div> (NOT the textarea). Host apps (Gmail/Outlook and every keyboard-shortcut site)
  // therefore do NOT exempt it from their single-key shortcuts and preventDefault() the character: you can focus
  // the box but nothing types. Fix: stop these events from leaving the shadow root so the host never sees them.
  // We ONLY stopPropagation — NEVER preventDefault — so the textarea's own default (insert the character) is
  // untouched. Attached to the shadow root; the tools' own listeners still fire (they're deeper in the tree).
  // NOTE: this blocks host BUBBLE-phase shortcut handlers (the common case, incl. Gmail). If a host is found to
  // use CAPTURE-phase document shortcuts, escalate to a capture-phase host-element guard — flagged, not assumed.
  ["keydown", "keypress", "keyup", "beforeinput", "input", "paste", "cut"].forEach((type) => {
    root.addEventListener(type, (e) => { e.stopPropagation(); });
  });

  // ── The extension was updated under this panel (supervisor round 21) ─────────────────────────────────────
  // It cannot sign in, run a tool, capture or keep what is typed any more, and it must not say the sign-in ended or
  // the connection failed. It says what happened, stops taking typing, offers a copy of the box, and marks itself so
  // the toolbar icon replaces it with a working panel.
  let stale = false;
  // The progress timer of the run in flight, so an update can stop it (cross-exam round 23).
  let stopActiveProgress = null;
  // How long a cut stream or request waits before deciding the extension is still there (an update clears its id a
  // moment after it closes the connection).
  const STALE_SETTLE_MS = 600;
  function extensionGone() {
    try { return !chrome.runtime || !chrome.runtime.id; } catch { return true; }
  }
  function goStale() {
    if (stale) return;
    stale = true;
    host.dataset.stale = "1";
    host.style.display = "block";
    // A minimized panel opens again, so the notice is seen rather than sitting inside a hidden card.
    if ($("panel")) $("panel").classList.remove("hide");
    if ($("bubble")) $("bubble").classList.add("hide");
    root.querySelectorAll("textarea").forEach((t) => { t.readOnly = true; });
    // The capture checkboxes too: ticking one ran the selection's update, which turned "Capture selected" back on under
    // the notice (cross-exam round 26). And the kept-text line points at tools that no longer work, so it goes.
    root.querySelectorAll("input").forEach((i) => { i.disabled = true; });
    if ($("keptInfo")) $("keptInfo").remove();
    // Copying a finished result needs no extension, so its Copy keeps working (cross-exam round 22).
    root.querySelectorAll("button").forEach((b) => {
      if (!["minBtn", "closeBtn", "bubble", "copyResult"].includes(b.id)) b.disabled = true;
    });
    // Nothing here is connected any more: the dot and Disconnect stop looking live (supervisor round 22).
    if ($("dot")) $("dot").classList.remove("on");
    if ($("connState")) $("connState").textContent = "";
    const body = $("body");
    if (!body) return;
    const box = $("toolInput");
    const typed = box ? box.value : "";
    const toolKey = $("toolForm") ? $("toolForm").dataset.tool : "";
    // "Kept" only when the box text is what storage holds: after a run it is taken out of storage, and a keystroke the
    // update interrupted never reached it (cross-exam round 22).
    const kept = typed.trim() !== "" && !!toolKey && keptFor(toolKey) === typed;
    // A run the update cut off can never finish: its progress stops and says so, rather than spinning under the notice.
    if (stopActiveProgress) stopActiveProgress();
    // A capture still in progress can never finish. It may already have been saved, so it says it may or may not have
    // been, rather than "Capturing…" forever under the notice (cross-exam round 25). Reading is synchronous here, so a
    // capture is the only line that can be cut off (supervisor round 26 found the general "…" branch could not run).
    const selLine = $("selInfo");
    const selText = selLine ? (selLine.textContent || "").trim() : "";
    if (selLine && /^Capturing /.test(selText)) selLine.textContent = "The capture was cut off when the panel stopped working, so it may or may not have been saved. Check the conversation in C.A.R.E before capturing it again.";
    const result = $("result");
    if (result && result.querySelector(".spin")) {
      result.querySelectorAll(".spin").forEach((el) => el.remove());
      const cut = document.createElement("p");
      cut.className = "muted";
      cut.textContent = "This run did not finish: the panel stopped working.";
      result.append(cut);
    }
    const bar = document.createElement("div");
    bar.className = "signbar";
    bar.id = "staleBar";
    bar.setAttribute("role", "alert");
    bar.textContent = !typed.trim()
      ? "C.A.R.E was just updated, so this panel stopped working. Click the C.A.R.E icon in the toolbar to open the new panel."
      : kept
        ? "C.A.R.E was just updated, so this panel stopped working. What you typed is kept: click the C.A.R.E icon in the toolbar to open the new panel."
        : "C.A.R.E was just updated, so this panel stopped working. What is in the box will not be in the new panel: copy it first, then click the C.A.R.E icon in the toolbar.";
    if (typed.trim()) {
      const copy = document.createElement("button");
      copy.className = "ghost";
      copy.id = "staleCopy";
      copy.textContent = "Copy what is in the box";
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(typed);
          copy.textContent = "Copied ✓";
        } catch {
          copy.textContent = "Select the text and press Ctrl+C";
        }
      });
      bar.append(document.createElement("br"), copy);
    }
    const old = $("signBar");
    if (old) old.remove();
    // Next to the box the agent is typing in, as the Sales panel does: at the top of the body it sat above the visible
    // area whenever the panel was scrolled down to the box (supervisor round 25: 1366x768, or a result under the box).
    const form = $("toolForm");
    if (form && !form.classList.contains("hide") && form.parentNode === body) body.insertBefore(bar, form.nextSibling);
    else body.insertBefore(bar, body.firstChild);
    if (typeof bar.scrollIntoView === "function") bar.scrollIntoView({ block: "nearest" });
  }
  // True when the panel can still reach the extension; otherwise it says so and every action stops here.
  function alive() {
    if (stale) return false;
    if (!extensionGone()) return true;
    goStale();
    return false;
  }
  function askWorker(msg) {
    if (!alive()) return;
    try {
      Promise.resolve(chrome.runtime.sendMessage(msg)).catch(() => { if (extensionGone()) goStale(); });
    } catch {
      goStale();
    }
  }

  // ── Minimize / close ─────────────────────────────────────────────────────────────────────────────────────
  $("minBtn").addEventListener("click", () => {
    $("panel").classList.add("hide");
    $("bubble").classList.remove("hide");
  });
  $("bubble").addEventListener("click", () => {
    $("bubble").classList.add("hide");
    $("panel").classList.remove("hide");
  });
  $("closeBtn").addEventListener("click", () => host.remove()); // full unmount; icon re-injects next time

  // ── Drag the header so the panel never traps the content underneath it ───────────────────────────────────
  (() => {
    const hd = $("hd");
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
    hd.addEventListener("mousedown", (e) => {
      if (e.target.closest(".icobtn")) return;
      dragging = true;
      const r = host.getBoundingClientRect();
      // Switch from right-anchored to left/top-anchored so dragging is absolute.
      host.style.left = r.left + "px";
      host.style.top = r.top + "px";
      host.style.right = "auto";
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      e.preventDefault();
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      // Clamp to the viewport on ALL sides — the original only did Math.max(0,…) (top-left), so the panel could
      // be dragged off the right/bottom until its header (drag handle + ✕/minimize) was ungrabbable. Keep at
      // least a header's worth on-screen so it's always recoverable without re-injecting.
      const KEEP = 44; // px of the panel that must stay visible
      const maxLeft = Math.max(0, window.innerWidth - KEEP);
      const maxTop = Math.max(0, window.innerHeight - KEEP);
      host.style.left = Math.min(maxLeft, Math.max(0, ox + (e.clientX - sx))) + "px";
      host.style.top = Math.min(maxTop, Math.max(0, oy + (e.clientY - sy))) + "px";
    });
    window.addEventListener("mouseup", () => { dragging = false; });
  })();

  // ── Tool run ─────────────────────────────────────────────────────────────────────────────────────────────
  // The actual network call happens in the background worker (chrome.runtime.sendMessage → "care-tool"), NOT
  // here: a content-script fetch is subject to CORS and would be refused by elostate.com on every host site.
  // The worker holds the token, calls the API, and does the silent refresh + retry. We just render its result.
  // runTool(tool, inputValue): inputValue is the agent's own text for tools that need it (Coach: a draft to
  // grade; Formulate: an intent to shape). For those tools, the first call (inputValue undefined) renders an
  // input form; its Run button re-invokes runTool with the typed value. The other tools run on the selection.
  // Streaming Co-Pilot (2026-08-09, mirrors Sales Coach). Wire contract with the server + worker: reply and the
  // move-naming line are separated by this marker; the streaming reader shows everything BEFORE it as the forming
  // reply. C.A.R.E's output is UNCHANGED — no dash sanitizer, no voice change; only the delivery streams.
  const REASONING_MARKER_CARE = "===REASONING===";
  function replyBeforeMarkerCare(text) {
    const idx = text.indexOf(REASONING_MARKER_CARE);
    if (idx >= 0) return text.slice(0, idx).replace(/\s+$/, "");
    for (let n = Math.min(REASONING_MARKER_CARE.length - 1, text.length); n > 0; n--) {
      if (text.endsWith(REASONING_MARKER_CARE.slice(0, n))) return text.slice(0, text.length - n);
    }
    return text;
  }
  // Honest staged progress (mirrors Sales Coach): cycles the real phases so the wait reads as work, not a hang.
  function startProgressCare(out, label, phases) {
    // A dead panel starts nothing: it would put a spinner back under the update bar (supervisor round 23).
    if (stale) return () => {};
    let i = 0;
    const paint = () => {
      out.innerHTML = `<div class="rlabel">${esc(label)}</div><span class="spin"></span>${esc(phases[i % phases.length])}`;
    };
    paint();
    const timer = setInterval(() => {
      i += 1;
      paint();
    }, 1500);
    const stop = () => {
      clearInterval(timer);
      if (stopActiveProgress === stop) stopActiveProgress = null;
    };
    stopActiveProgress = stop;
    return stop;
  }
  // Stream the Co-Pilot reply over a Port, rendering it as it forms; on any failure fall back to the proven
  // non-stream request path (runTool with noStream=true), which renders the result OR the real error honestly.
  function runCopilotStreaming(tool, out, onDone) {
    const stopProgress = startProgressCare(out, tool.label, ["Reading the conversation…", "Drafting your reply…"]);
    let port;
    try {
      port = chrome.runtime.connect({ name: "care-copilot-stream" });
    } catch {
      stopProgress();
      runTool(tool, undefined, true);
      return;
    }
    let acc = "";
    let settled = false;
    const cleanup = () => {
      stopProgress();
      try {
        port.disconnect();
      } catch {
        /* already gone */
      }
    };
    const finishWith = (reply, reasoning) => {
      if (settled) return;
      settled = true;
      cleanup();
      renderResult(out, tool.label, reply || replyBeforeMarkerCare(acc), reasoning ? `<div class="rnote">Move: ${esc(reasoning)}</div>` : "");
      if (onDone) onDone(); // terminal success → release the run latch (the fallback path releases via the request finally)
    };
    // checkFirst: the stream was cut, not refused. An update closes it a moment before the extension reads as gone, so
    // a plain request sent at once went to the new version, was billed, and its answer had nowhere to land (supervisor
    // round 23). The panel looks again after a moment, and a dead panel says so instead of asking again.
    const fallback = (checkFirst) => {
      if (settled) return;
      settled = true;
      cleanup();
      const go = () => {
        if (stale || extensionGone()) {
          goStale();
          if (onDone) onDone();
          return;
        }
        runTool(tool, undefined, true);
      };
      if (checkFirst) setTimeout(go, STALE_SETTLE_MS);
      else go();
    };
    port.onDisconnect.addListener(() => {
      if (!settled) fallback(true);
    });
    port.onMessage.addListener((m) => {
      if (settled || !m || stale) return;
      if (m.type === "delta") {
        acc += m.text || "";
        const shown = replyBeforeMarkerCare(acc);
        if (shown) {
          stopProgress();
          out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>${esc(shown)}<span class="spin"></span>`;
        }
      } else if (m.type === "done") {
        finishWith(m.reply, m.reasoning);
      } else if (m.type === "error") {
        fallback();
      }
    });
    const start = { type: "start", endpoint: tool.endpoint, conversation: currentSelection };
    if (currentLastSpeaker === "agent" || currentLastSpeaker === "customer") start.lastSpeaker = currentLastSpeaker;
    try {
      port.postMessage(start);
    } catch {
      fallback(true);
    }
  }

  // One run at a time (mirror of the sales-panel fix). runTool is async and the tool buttons aren't disabled,
  // so a rep double-clicking a slow tool would spawn two Ports / two concurrent LLM streams racing on #result
  // AND double the metered spend. Latch on the PRIMARY entry only — the streaming fallback re-calls
  // runTool(..., noStream=true) as a continuation of the same run, so it must NOT re-latch (that would deadlock
  // the fallback); the request-path finally releases the latch the primary took.
  let careToolBusy = false;
  // A capture C.A.R.E did not answer may have been saved, and another press saves the thread again: the next "Capture
  // selected" reads "Capture again anyway" until a capture gets an answer (sweep 2026-12-25). Kept per page, so moving
  // to another ticket in the same panel starts plain (cross-exam round 38, D7).
  // Every page with a capture held, keyed on origin and path, so a query change or an in-page anchor on the same ticket
  // keeps it, and an answer on one ticket frees only that ticket (cross-exam round 39, D4 and survivor 1). A hash that
  // is a route stays in the key: hash-routed apps (Gmail's #inbox/<id>, "#/tickets/42") keep every thread on one path,
  // and dropping it made a lost capture on one thread hold every thread, and an answer on any thread free the one that
  // may have saved (review round 41).
  const captureHeldPages = new Set();
  // A query inside the hash ("#inbox/<id>?compose=new", a compose popout in Gmail) is cut off like the page's own
  // query, so opening a popout keeps the thread's hold (review round 44).
  const routeHash = (hash) => {
    const h = String(hash || "").replace(/^#!?/, "").split("?")[0];
    if (!h) return "";
    // A path ("inbox/FMfcg…", "/tickets/42") or a long opaque id with a digit in it is a route; "#reply" is an anchor.
    return h.includes("/") || (/^[A-Za-z0-9_-]{12,}$/.test(h) && /\d/.test(h)) ? "#" + h : "";
  };
  const capturePageKey = (href) => {
    try {
      const u = new URL(href);
      return u.origin + u.pathname + routeHash(u.hash);
    } catch {
      const str = String(href);
      const at = str.indexOf("#");
      return str.split(/[?#]/)[0] + (at >= 0 ? routeHash(str.slice(at)) : "");
    }
  };
  const captureMaySavedHere = () => captureHeldPages.has(capturePageKey(location.href));
  const MAY_HAVE_SAVED = "C.A.R.E did not answer, so the capture may have been saved. Check the C.A.R.E app before capturing it again.";

  // ── A run whose answer was lost stays held (sweep 2026-12-26) ─────────────────────────────────────────────
  // No tool saves its answer. A press that got no answer, a 2xx cut off, a 5xx or 408 with no sentence of its own, or
  // the server's 409 "still being worked on" may still be running there, and pressing again paid the model twice. That
  // tool's Run now stays held with a plain line until the route's maxDuration (60 s on every tool route) plus 15 s from
  // the press, then frees with one sentence. Held in the extension's own storage, so closing and opening the panel
  // inside that window keeps it held. Nothing typed is touched.
  // A 504 or 408 on a tool whose route takes a run claim (`claimed` in config.js) is different (review round 48): the
  // platform stopped the function at its maxDuration, so it never let go of its claim, and the server answers the next
  // press "still being worked on" until the claim goes stale, 60 s after that. Held until the press plus 60 + 60 + 15 s,
  // with the web's stoppedRunLine sentence (src/lib/http/lostAnswer.ts).
  // The server's claim is keyed on the conversation sent, so a hold is too (review round 48): a lost Dissect on one
  // thread no longer holds Dissect on another. Held as "<tool>|<key of the conversation>"; a hold stored by an earlier
  // version under the bare tool key still reads, and holds that tool on every thread until its time passes.
  const HOLDS_KEY = "careToolHolds";
  const RUN_HOLD_MS = (60 + 15) * 1000;
  const STOPPED_HOLD_MS = (60 + 60 + 15) * 1000;
  // holdKey → { until, busy, stopped }: busy when the server said a run is already going, stopped when the platform
  // stopped the run (a 504 or 408 on a claimed route).
  const toolHolds = {};
  const holdTimers = {};
  const toolByKey = (key) => CARE_TOOLS.find((t) => t.key === key);
  // A short key for the exact text sent, never the text itself: two FNV-1a hashes and the length. A collision only
  // holds one tool on one more thread.
  function threadKey(text) {
    const s = String(text || "");
    let a = 0x811c9dc5;
    let b = 0x9747b28c;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 2246822519);
    }
    return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0") + "." + s.length;
  }
  // A tool that takes text (Ask Coach's draft, Formulate's intent) is held on that text too (review round 49): the
  // server's claim for Ask Coach is keyed on the conversation AND the draft (careCoachRunKey), so a hold on the
  // conversation alone kept an edited draft off for up to 135 s although the server would take it. The text is the
  // trimmed one the press sends.
  const threadHoldKey = (tool, text) => tool.key + "|" + threadKey(text);
  const holdKeyFor = (tool, text, input) =>
    tool.input ? threadHoldKey(tool, text) + "|" + threadKey(String(input == null ? "" : input).trim()) : threadHoldKey(tool, text);
  // What is typed in a tool's box now, as a press would send it.
  const currentInput = (tool) => (tool.input ? String(toolInputs[tool.key] || "").trim() : "");
  const toolOfHoldKey = (key) => toolByKey(String(key).split("|")[0]);
  const liveHold = (h) => (h && typeof h.until === "number" && h.until > Date.now() ? h : null);
  // The hold on this tool for the conversation that is read now and the text typed, or an earlier version's hold: on the
  // conversation alone (a tool that takes text, before review round 49), or on every thread (the bare tool key).
  function heldFor(tool, text = currentSelection, input = currentInput(tool)) {
    const found = [toolHolds[holdKeyFor(tool, text, input)], tool.input ? toolHolds[threadHoldKey(tool, text)] : null, toolHolds[tool.key]]
      .map(liveHold)
      .filter(Boolean);
    return found.reduce((a, b) => (a && a.until >= b.until ? a : b), null);
  }
  // Whether a hold stored under `key` is one heldFor reads for the conversation read now and the text typed.
  const holdShownNow = (tool, key) =>
    key === tool.key || key === holdKeyFor(tool, currentSelection, currentInput(tool)) || (!!tool.input && key === threadHoldKey(tool, currentSelection));
  function heldUntil(tool) {
    const h = heldFor(tool);
    return h ? h.until : 0;
  }
  function holdClock(until) {
    try {
      return new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
    } catch {
      return "about a minute from now";
    }
  }
  function heldLine(tool, h) {
    // The same words as stoppedRunLine (src/lib/http/lostAnswer.ts), then when it frees.
    if (h.stopped) {
      return `${tool.label} stopped before it finished, so it stays off until the server has let go of that run, and nothing is paid for twice. It frees at ${holdClock(h.until)}.`;
    }
    return h.busy
      ? `${tool.label} is still being worked on. It stays held until ${holdClock(h.until)}, so it is not paid for twice.`
      : `${tool.label} did not answer, so it may still be working. It stays held until ${holdClock(h.until)}, so it is not paid for twice.`;
  }
  function freedLine(tool) {
    return `${tool.label} did not come back. You can ask for it again.`;
  }
  // One line per tool, in its own box that no result redraws, so running another tool never hides it. `held` marks a
  // line that says the tool is held, so reading another thread can take it away.
  function setHoldLine(tool, text, held) {
    const box = $("holdInfo");
    if (!box) return;
    let line = box.querySelector(`[data-hold="${tool.key}"]`);
    if (!text) {
      if (line) line.remove();
      return;
    }
    if (!line) {
      line = document.createElement("p");
      line.className = "selinfo";
      line.setAttribute("role", "status");
      line.dataset.hold = tool.key;
      box.append(line);
    }
    line.textContent = text;
    if (held) line.dataset.held = "1";
    else delete line.dataset.held;
  }
  // The tool's own Run: the grid button for a tool that runs straight away, the form's Run for one that takes text.
  // A held tool that takes text still opens its form, so what was typed can be read.
  function paintHold(tool) {
    if (stale) return;
    const held = !!heldUntil(tool);
    const btn = root.querySelector(`.tool[data-i="${CARE_TOOLS.indexOf(tool)}"]`);
    if (btn && !tool.input && tool.endpoint) btn.disabled = held || !currentSelection;
    const form = $("toolForm");
    if (form && form.dataset.tool === tool.key && $("toolRun")) $("toolRun").disabled = held;
  }
  // Every tool against the conversation read now: a held tool shows its line, and a held line from another thread goes.
  function paintHolds() {
    if (stale) return;
    for (const tool of CARE_TOOLS) {
      const h = heldFor(tool);
      paintHold(tool);
      if (h) setHoldLine(tool, heldLine(tool, h), true);
      else {
        const line = $("holdInfo") && $("holdInfo").querySelector(`[data-hold="${tool.key}"]`);
        if (line && line.dataset.held === "1") line.remove();
      }
    }
  }
  let holdsSaving = Promise.resolve();
  // Writes a hold, or (cleared) takes this one out: a newer hold a reopened panel wrote for the tool is left alone.
  function storeHold(key, value, cleared) {
    holdsSaving = holdsSaving.then(async () => {
      try {
        const got = await chrome.storage.local.get(HOLDS_KEY);
        const all = { ...((got && got[HOLDS_KEY]) || {}) };
        if (value) all[key] = value;
        else if (all[key] && cleared && all[key].until === cleared.until) delete all[key];
        await chrome.storage.local.set({ [HOLDS_KEY]: all });
      } catch {
        /* storage unavailable: held for as long as the panel is open */
      }
    });
    return holdsSaving;
  }
  function scheduleFree(key) {
    clearTimeout(holdTimers[key]);
    const h = toolHolds[key];
    const tool = toolOfHoldKey(key);
    if (!h || !tool) return;
    holdTimers[key] = setTimeout(() => {
      if (toolHolds[key] !== h) return;
      // Said only when this hold was the one shown for the conversation read now.
      const shown = holdShownNow(tool, key);
      delete toolHolds[key];
      void storeHold(key, null, h);
      paintHold(tool);
      if (stale || !shown) return;
      const next = heldFor(tool);
      setHoldLine(tool, next ? heldLine(tool, next) : freedLine(tool), !!next);
    }, Math.max(0, h.until - Date.now()));
  }
  // `text` is the conversation the press sent; `stopped` is a 504 or 408 on a claimed route (review round 48); `input` is
  // the text a tool that takes text sent (review round 49).
  function holdTool(tool, pressedAt, busy, text, stopped, input) {
    const key = holdKeyFor(tool, text, input);
    const h = stopped
      ? { until: pressedAt + STOPPED_HOLD_MS, busy: false, stopped: true }
      : { until: pressedAt + RUN_HOLD_MS, busy: !!busy };
    toolHolds[key] = h;
    void storeHold(key, h);
    paintHold(tool);
    if (holdShownNow(tool, key)) setHoldLine(tool, heldLine(tool, h), true);
    scheduleFree(key);
  }
  // The text in a tool's box changed (review round 49): its Run and its line follow the hold on that text.
  function repaintHold(tool) {
    if (stale) return;
    paintHold(tool);
    const h = heldFor(tool);
    if (h) setHoldLine(tool, heldLine(tool, h), true);
    else {
      const line = $("holdInfo") && $("holdInfo").querySelector(`[data-hold="${tool.key}"]`);
      if (line && line.dataset.held === "1") line.remove();
    }
  }
  // A hold from a panel that was closed inside its window comes back with this one; one whose time has passed is gone.
  const holdsLoaded = (async () => {
    try {
      const got = await chrome.storage.local.get(HOLDS_KEY);
      const all = (got && got[HOLDS_KEY]) || {};
      let pruned = false;
      for (const [key, h] of Object.entries(all)) {
        const tool = toolOfHoldKey(key);
        if (tool && h && typeof h.until === "number" && h.until > Date.now() && h.until <= Date.now() + STOPPED_HOLD_MS) {
          toolHolds[key] = h.stopped ? { until: h.until, busy: false, stopped: true } : { until: h.until, busy: !!h.busy };
          scheduleFree(key);
        } else {
          delete all[key];
          pruned = true;
        }
      }
      if (pruned) await chrome.storage.local.set({ [HOLDS_KEY]: all });
    } catch {
      /* storage unavailable */
    }
  })();
  // The route's own sentence when it wrote one; the worker's "network" is a word, not a sentence.
  const sentenceOf = (data) => {
    const said = data && typeof data.error === "string" ? data.error.trim() : "";
    return said && said !== "network" ? said : "";
  };
  // A 2xx that carries one of the tools' answers. Anything else is a body cut off on the way.
  const answered = (data) =>
    !!data && (data.suppressed === true || !!data.dissect || !!data.coach || !!data.task ||
      (typeof data.reply === "string" && !!data.reply) || typeof data.summary === "string" || typeof data.result === "string");
  async function runTool(tool, inputValue, noStream) {
    const out = $("result");
    if (!out || !alive()) return;
    const primary = !noStream;
    if (primary) {
      if (careToolBusy) return;
      careToolBusy = true;
    }
    const release = () => {
      careToolBusy = false;
    };
    out.classList.remove("hide");
    if (!tool.endpoint) {
      out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>This tool isn't wired up yet — it's shipping in a later build phase.`;
      if (primary) release();
      return;
    }
    if (!currentSelection) {
      out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>Highlight the conversation on the page first, then click “Read my selected text”.`;
      if (primary) release();
      return;
    }
    // Tools that grade/shape the AGENT's OWN words ask for them first (Coach: draft, Formulate: intent). The form has
    // its own section above the result, so the typed text stays on screen through the run and whatever it ends in.
    if (tool.input && inputValue == null) {
      renderInputForm(tool);
      out.classList.add("hide");
      out.innerHTML = "";
      if (primary) release(); // showing the form isn't a run — release so the form's submit can re-enter
      return;
    }
    if (!tool.input && primary) hideInputForm();
    // Held: an earlier press may still be running and would be paid for again (sweep 2026-12-26).
    if (heldFor(tool, currentSelection, inputValue)) {
      paintHold(tool);
      setHoldLine(tool, heldLine(tool, heldFor(tool, currentSelection, inputValue)), true);
      if (primary) release();
      return;
    }
    setHoldLine(tool, "");
    const pressedAt = Date.now();
    // The conversation this press sends: the hold it may leave is keyed on it (review round 48).
    const sentText = currentSelection;
    // Co-Pilot streams the reply as it forms (perceived-speed fix). Falls back to the request path below on any
    // failure, so streaming can never break the working flow. Other tools use the request path directly.
    if (tool.key === "copilot" && !noStream && chrome.runtime && typeof chrome.runtime.connect === "function") {
      runCopilotStreaming(tool, out, release); // stream owns the release (finishWith; or fallback → request finally)
      return;
    }
    out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div><span class="spin"></span>Running…`;

    // Request path (primary-direct OR the noStream fallback continuation): the finally releases the run latch on
    // EVERY exit (network catch, no-resp, 401/402/non-2xx, success), so a failure never wedges the panel busy.
    try {
      let resp;
      try {
      const msg = { type: "care-tool", endpoint: tool.endpoint, conversation: currentSelection };
      if (tool.input && inputValue) msg[tool.input.key] = inputValue;
      // Co-Pilot only: tell the server who spoke last so it picks reply-vs-follow-up mode. Scoped to
      // this one tool because the other tools' request schemas are .strict() and reject extra keys.
      if (tool.key === "copilot") msg.lastSpeaker = currentLastSpeaker;
      resp = await chrome.runtime.sendMessage(msg);
    } catch {
      // The extension can still read as present at the moment an update cuts the request: look again before saying
      // to check the connection, which would be untrue advice under the update bar (supervisor round 23).
      if (!extensionGone()) await new Promise((r) => setTimeout(r, STALE_SETTLE_MS));
      if (stale || extensionGone()) return goStale();
      // The worker may have sent it before the channel closed: held, never "couldn't reach" (sweep 2026-12-26).
      out.classList.add("hide");
      out.innerHTML = "";
      holdTool(tool, pressedAt, false, sentText, false, inputValue);
      return;
    }
    if (stale) return;
    if (!resp || resp.status === 0) {
      out.classList.add("hide");
      out.innerHTML = "";
      holdTool(tool, pressedAt, false, sentText, false, inputValue);
      return;
    }

    const { status, data = {} } = resp;
    if (status === 401) {
      // The worker already tried a silent refresh and cleared the session if it truly expired. Said here, with a Sign
      // in that opens its own small window; the panel is NOT rebuilt, so what was typed stays where it is.
      out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>${esc(signedOutLine(tool))}`;
      out.dataset.signedOut = "1";
      showSignInBar();
      return;
    }
    if (status === 402) {
      // Honesty (founder audit 2026-07-23 Finding 3 + 2026-07-27): don't promise a self-serve trial that
      // doesn't exist. AND — now that the auto-trial exists — distinguish a tenant whose 14-day trial ENDED
      // (they HAD it) from one whose plan never included it. Saying "your plan doesn't include it" to someone
      // who just had a working trial is a lie; `entitlement.trialEnded` carries the truth from the server.
      // Both variants route to the admin WITHOUT naming a self-serve action that doesn't exist — "upgrade
      // the plan" / "enable it as a button" would re-introduce the Finding-3 "door that isn't there" gap,
      // because the paid write-path is unbuilt (the admin escalates to ELOSTATE, they don't click a toggle).
      const ended = data?.entitlement?.trialEnded === true;
      const msg = ended
        ? "Your 14-day C.A.R.E trial has ended. Contact your workspace admin to keep using C.A.R.E."
        : "Your plan doesn't include the C.A.R.E extension. Contact your workspace admin to enable it.";
      out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>${esc(msg)}`;
      return;
    }
    // Still running, or no answer worth the name: held (sweep 2026-12-26). A refusal with a sentence shows the sentence.
    const busyRun = status === 409 && data?.building === true;
    if (busyRun || ((status >= 500 || status === 408) && !sentenceOf(data)) || (status >= 200 && status < 300 && !answered(data))) {
      out.classList.add("hide");
      out.innerHTML = "";
      holdTool(tool, pressedAt, busyRun, sentText, !busyRun && !!tool.claimed && (status === 504 || status === 408), inputValue);
      return;
    }
    if (status < 200 || status >= 300) {
      out.innerHTML = `<div class="rlabel">${esc(tool.label)}</div>${esc(sentenceOf(data) || "Something went wrong.")}`;
      return;
    }

    // §3.4 control window (Spawn during a team's month-1 baseline) — honest, not an error.
    if (data.suppressed) {
      renderResult(out, tool.label, data.message || "This tool is in your team's month-1 control window right now.");
      return;
    }
    if (data.dissect) {
      const d = data.dissect;
      const text = d.hasSignal
        ? `PROBLEM: ${d.problem?.statement || ""}\nWhy it matters: ${d.problem?.whyItMatters || ""}\n\n` +
          `ROOT CAUSE: ${d.rootCause || ""}\n\nOUTSIDE VIEW: ${d.outsideView || ""}\n\n` +
          `GUIDING QUESTION: ${d.guidingQuestion || ""}`
        : "Not enough in the selected text to dissect a clear problem yet — select more of the conversation.";
      renderResult(out, tool.label, text);
    } else if (data.coach) {
      renderCoach(out, tool.label, data.coach);
    } else if (data.task) {
      renderTask(out, tool.label, data.task);
    } else if (typeof data.reply === "string" && data.reply) {
      // Co-Pilot / Formulate: the customer-facing reply is the copyable output; the "move" reasoning is an
      // internal note shown below and DELIBERATELY excluded from the copy so it never lands in the customer's inbox.
      renderResult(out, tool.label, data.reply, data.reasoning ? `<div class="rnote">Move: ${esc(data.reasoning)}</div>` : "");
    } else {
      renderResult(out, tool.label, data.summary || data.result || "");
    }
    // Ran: the text stays in the form for another try, but is no longer kept past a reload.
    if (tool.input && String(toolInputs[tool.key] || "").trim() === String(inputValue || "").trim()) {
      const kept = toolInputs[tool.key];
      delete toolInputs[tool.key];
      saveDrafts(tool.key);
      toolInputs[tool.key] = kept;
    }
    } finally {
      release();
    }
  }

  // Input form for tools that need the agent's own words, in its own section (#toolForm) that no result, error or
  // sign-in redraws. It shows back whatever was typed for this tool before; every keystroke is kept (toolInputs).
  // Run is disabled logic is simple: empty → refocus.
  function renderInputForm(tool) {
    const form = $("toolForm");
    if (!form) return;
    if ($("keptInfo")) $("keptInfo").remove();
    const inp = tool.input;
    if (form.dataset.tool !== tool.key) {
      form.innerHTML =
        `<div class="rlabel">${esc(tool.label)}</div>` +
        `<label class="ilabel">${esc(inp.label)}</label>` +
        `<textarea class="tinput" id="toolInput" rows="4" maxlength="${Number(inp.max) || 8000}" placeholder="${esc(inp.placeholder)}"></textarea>` +
        `<button class="primary" id="toolRun">Run ${esc(tool.label)}</button>`;
      form.dataset.tool = tool.key;
      const ta = form.querySelector("#toolInput");
      const runBtn = form.querySelector("#toolRun");
      if (ta) {
        ta.value = toolInputs[tool.key] || "";
        ta.addEventListener("input", () => {
          if (!alive()) return;
          toolInputs[tool.key] = ta.value;
          saveDrafts(tool.key);
          repaintHold(tool);
        });
      }
      if (runBtn) runBtn.addEventListener("click", () => {
        const v = ((ta && ta.value) || "").trim();
        if (!v) { if (ta) ta.focus(); return; }
        toolInputs[tool.key] = ta.value;
        runTool(tool, v);
      });
    }
    form.classList.remove("hide");
    paintHold(tool);
    const ta = form.querySelector("#toolInput");
    if (ta) ta.focus();
  }
  // Another tool was picked: the form steps aside, and its text stays kept for when that tool is opened again.
  function hideInputForm() {
    const form = $("toolForm");
    if (!form) return;
    form.classList.add("hide");
    form.innerHTML = "";
    delete form.dataset.tool;
  }

  // ── Signed out while working: say so in place, never rebuild ─────────────────────────────────────────────
  function signedOutLine(tool) {
    return tool && tool.input
      ? "Your sign-in has ended. Sign in above — it opens in a small window, and what you typed stays here. Then press Run again."
      : "Your sign-in has ended. Sign in above — it opens in a small window, and this panel stays as it is. Then run the tool again.";
  }
  function showSignInBar() {
    if ($("signBar")) return;
    const body = $("body");
    if (!body) return;
    const bar = document.createElement("div");
    bar.className = "signbar";
    bar.id = "signBar";
    bar.setAttribute("role", "status");
    bar.innerHTML =
      `Your sign-in has ended. What you typed and read here stays as it is.` +
      `<br><button class="primary" id="signBarBtn">Sign in (opens a small window)</button>`;
    body.insertBefore(bar, body.firstChild);
    bar.querySelector("#signBarBtn").addEventListener("click", () => askWorker({ type: "open-connect" }));
  }
  function signedBackIn() {
    const bar = $("signBar");
    if (bar) bar.remove();
    const out = $("result");
    if (out && out.dataset.signedOut === "1") {
      delete out.dataset.signedOut;
      out.innerHTML = `<div class="rlabel">Signed in</div>You're signed in again. ${$("toolForm") && !$("toolForm").classList.contains("hide") ? "Press Run to try it again." : "Pick the tool again."}`;
    }
  }

  // Render a plain-text result with a Copy button (the copy is `copyText`); `extraHtml` is appended as an
  // internal note that is shown but NOT copied. After a result the agent's next move is to paste it into their
  // reply — copying out is the workflow-continuity step (§1.5.1).
  function renderResult(out, label, copyText, extraHtml) {
    out.innerHTML =
      `<div class="rhead"><span class="rlabel">${esc(label)}</span>` +
      `<button class="copybtn" id="copyResult">Copy</button></div>${esc(copyText)}` +
      (extraHtml || "");
    wireCopy(out, copyText);
  }

  // Coach review (grade a draft vs the books): classification badge + affirmation, and when flagged a copyable
  // suggested revision with the book-grounded WHY. The copyable text is the revision — the agent's next move is
  // to send it; if nothing needs improving, the affirmation is copyable so the panel always has a Copy target.
  function renderCoach(out, label, coach) {
    const cls = String(coach.classification || "");
    // The classification goes into a CLASS ATTRIBUTE below. esc() escapes <&> but NOT quotes, so it is not
    // sufficient for attribute context. The server validator already allowlists classification to these four,
    // but the panel must not RELY on that gate for its own safety — map to a known suffix here so nothing
    // unexpected can ever reach the attribute (defence in depth). The visible text still shows esc(cls).
    const KNOWN_CLASS = new Set(["correct", "unclear", "unproductive", "negative"]);
    const clsSuffix = KNOWN_CLASS.has(cls) ? cls : "";
    const imp = coach.needsImprovement && coach.improvement ? coach.improvement : null;
    const copyText = imp ? String(imp.suggestedRevision || "") : String(coach.affirmation || "Reads well — no change suggested.");
    let body = "";
    if (coach.affirmation) body += `<div class="rnote">${esc(coach.affirmation)}</div>`;
    if (imp) {
      body += `<div class="csug">${esc(imp.suggestedRevision || "")}</div>`;
      if (imp.whyContext) body += `<div class="rnote">${esc(imp.whyContext)}</div>`;
      if (imp.whySentence) body += `<div class="rnote">${esc(imp.whySentence)}</div>`;
      const p = imp.principleCited;
      if (p && p.name) {
        body += `<div class="cprin">${esc(p.name)}${p.book ? ` — ${esc(p.book)}` : ""}${p.sectionRef ? ` (${esc(p.sectionRef)})` : ""}</div>`;
      }
    }
    out.innerHTML =
      `<div class="rhead"><span class="rlabel">${esc(label)}</span>` +
      `<span class="cbadge cb-${clsSuffix}">${esc(cls || "reviewed")}</span>` +
      `<button class="copybtn" id="copyResult">Copy</button></div>` + body;
    wireCopy(out, copyText);
  }

  // Spawn task result — a DRAFT (not yet persisted, §3.3): title + description + numbered steps, copyable as a
  // block. The agent finalizes it in their C.A.R.E workspace (the honest boundary — see the spawn route header).
  function renderTask(out, label, task) {
    const steps = Array.isArray(task.steps) ? task.steps : [];
    const stepsHtml = steps.map((s) => `<li>${esc(String(s))}</li>`).join("");
    const copyText =
      `${task.title || ""}\n\n${task.description || ""}\n\n` +
      steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    out.innerHTML =
      `<div class="rhead"><span class="rlabel">${esc(label)} — draft</span>` +
      `<button class="copybtn" id="copyResult">Copy</button></div>` +
      `<div class="ttitle">${esc(String(task.title || ""))}</div>` +
      `<div class="rnote">${esc(String(task.description || ""))}</div>` +
      (stepsHtml ? `<ol class="tsteps">${stepsHtml}</ol>` : "") +
      `<div class="rnote">Draft only — copy it, then finish creating it in C.A.R.E: ` +
      `<a class="link" href="${esc(apiBase)}/dashboard/operations" target="_blank" rel="noopener noreferrer">Open C.A.R.E →</a></div>`;
    wireCopy(out, copyText);
  }

  // Wire the Copy button in a rendered result to copy `text` (never the internal notes).
  function wireCopy(out, text) {
    const btn = out.querySelector("#copyResult");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied ✓";
        setTimeout(() => { btn.textContent = "Copy"; }, 1500);
      } catch {
        btn.textContent = "Press Ctrl+C"; // some pages block programmatic clipboard; the text is selectable
      }
    });
  }

  // Set the working text (from a manual selection or a per-site adapter) and reflect it in the UI.
  // Cap manual selections at the same 20k the adapters (textFrom) and the server schema
  // (z.string().max(20_000)) use — so highlighting a very long page truncates gracefully here instead of being
  // sent whole and 400'd by the server (which the user would only see as "Something went wrong").
  const SELECTION_MAX = 20000;
  function setSelection(text, note, lastSpeaker) {
    const trimmed = (text || "").trim();
    const capped = trimmed.length > SELECTION_MAX;
    // Keep the RECENT tail, not the oldest head (matches the adapters): a highlighted conversation
    // runs oldest → newest, and the tools need the most recent context. slice(0, …) dropped it.
    currentSelection = capped ? trimmed.slice(-SELECTION_MAX) : trimmed;
    // Manual selection can't know who spoke last → "unknown" (the server then determines it and
    // defaults to reply, so nothing regresses). An adapter may pass a reliable value.
    currentLastSpeaker =
      lastSpeaker === "agent" || lastSpeaker === "customer" ? lastSpeaker : "unknown";
    const info = $("selInfo");
    if (info) {
      if (currentSelection) {
        // Show a bounded PREVIEW of what was captured, not just the count. readAdapter() auto-extracts via a
        // per-site selector that is reasoned, not runtime-verified — a wrong match returns plausible non-empty
        // garbage (sidebar chrome instead of the thread), and a bare "Read 47 characters" looks identical for a
        // right grab and a wrong one, so the user would act on garbage without knowing. A preview makes a wrong
        // grab self-evident → the user re-highlights manually (the always-correct path). The honesty thesis
        // applied to INPUT: never let the user act on wrongly-captured context believing it's right. textContent
        // (below), so the page's own text can't inject markup. (Mirrors the Sales Coach extension's capture-
        // preview fix; the RCD multi-message capture already previews per message.)
        const preview = currentSelection.replace(/\s+/g, " ").trim().slice(0, 90);
        info.textContent =
          `Read ${currentSelection.length.toLocaleString()} characters${capped ? " (trimmed to fit)" : ""} — “${preview}${currentSelection.length > 90 ? "…" : ""}”. Pick a tool.`;
      } else {
        info.textContent = note || "Nothing selected — highlight the conversation on the page, then click again.";
      }
    }
    // A held tool stays held on the conversation it was pressed on, and only there (review round 48).
    root.querySelectorAll(".tool[data-endpoint]").forEach((b) => {
      const t = CARE_TOOLS[Number(b.dataset.i)];
      b.disabled = !currentSelection || (!!t && !t.input && !!heldUntil(t));
    });
    paintHolds();
  }

  function readSelection() {
    setSelection(window.getSelection ? window.getSelection().toString() : "", null);
  }

  // Per-site adapter: pull the open conversation from the DOM. Empty result → tell the user to select manually
  // (§3.4 — never fabricate; degrade to the universal path).
  function readAdapter(adapter) {
    let text = adapter.extract();
    // Capture who spoke last where the adapter can tell (best-effort; missing method → "unknown").
    let last = "unknown";
    try {
      if (typeof adapter.lastSpeaker === "function") last = adapter.lastSpeaker();
    } catch {
      /* never let a role-signal miss break the read (§3.4 degrade, never fabricate) */
    }
    // UNIVERSAL fallback: if the site adapter matched nothing (e.g. Instagram after it reshuffled its obfuscated
    // markup), read the visible conversation generically before asking the user to highlight manually. Keeps
    // C.A.R.E in sync with the Sales Coach extension (founder: don't differ from the original system).
    if (!text || !text.trim()) {
      try {
        const uni = typeof universalExtract === "function" ? universalExtract() : "";
        if (uni && uni.trim()) { text = uni; last = "unknown"; }
      } catch {
        /* degrade to the manual-highlight note below */
      }
    }
    setSelection(
      text,
      `Couldn't auto-read this ${adapter.label} — highlight it on the page and use “Read my selected text”.`,
      last
    );
  }

  // Capture RCD (Raw Conversation Data) — the FULL conversation (text + per-message attribution + media)
  // sent to the C.A.R.E app, where it appears at the bottom (§ founder build 2026-07-26). Flow:
  //   1. adapter.extractRCD() → structured messages (falls back to the current text selection as one msg).
  //   2. POST the structure (text + media METADATA) to the ingest route via the worker → signed upload URLs.
  //   3. Fetch each media's bytes HERE (page context, where blob:/session URLs are valid) and PUT them
  //      DIRECTLY to the Supabase signed URL (CORS-permitted; bytes never hit the worker or the API limit).
  // Media byte upload is BEST-EFFORT: a fetch/CORS/tainted-canvas miss leaves the metadata row intact, so
  // the app shows the filename/placeholder rather than failing the whole capture (§3.4 degrade).
  // RUNTIME-UNVERIFIED: third-party media fetching varies by site; must be confirmed in a real browser.
  // Read an already-rendered image's bytes via canvas → base64. This is NOT a network call (it reads
  // pixels of an <img> the page already loaded), so it respects the content-script no-direct-network
  // invariant. Cross-origin images without CORS taint the canvas and toDataURL throws → return null
  // (that media stays metadata-only). Same-origin / blob: images (e.g. WhatsApp) read fine. Re-encodes
  // to JPEG (lossy, drops alpha) — acceptable for a capture preview. Caps dimensions to bound payload.
  function imageBytesBase64(url) {
    try {
      if (!url) return null;
      let img = null;
      for (const el of document.querySelectorAll("img")) {
        if ((el.currentSrc || el.src) === url) { img = el; break; }
      }
      if (!img || !img.complete || !img.naturalWidth) {
        // Diagnostic (why a thumbnail didn't sync — visible in the extension console during testing).
        console.warn("[care rcd] image not found / not loaded on the page for capture:", url);
        return null;
      }
      const MAX = 1600;
      const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9); // throws SecurityError if the canvas is tainted
      return (dataUrl.split(",")[1]) || null;
    } catch (e) {
      // The common case: a cross-origin image without CORS taints the canvas → toDataURL throws
      // SecurityError. Log it so "images didn't sync" is diagnosable (that media stays metadata-only).
      console.warn("[care rcd] couldn't read image bytes (likely cross-origin/tainted canvas):", e && e.name);
      return null; // tainted cross-origin or any failure → skip, keep the metadata row
    }
  }

  async function captureRcd() {
    if (!alive()) return;
    const info = $("selInfo");
    const say = (t) => { if (info) info.textContent = t; };

    const adapter = (typeof careAdapterFor === "function") ? careAdapterFor(location.hostname) : null;
    let messages = [];
    if (adapter && typeof adapter.extractRCD === "function") {
      try { messages = adapter.extractRCD() || []; } catch { messages = []; }
    }
    if (!messages.length) {
      const text = (currentSelection || "").trim();
      if (!text) { say("Nothing to capture — highlight the conversation (or open a supported channel), then Capture."); return; }
      messages = [{ role: "unknown", sender: "", text, media: [] }];
    }
    // Founder 2026-07-26: don't dump the whole thread — let the user SELECT which messages to save.
    renderCaptureSelection(messages, adapter);
  }

  // The selection step: list every extracted message with a checkbox (all checked by default) so the user
  // picks exactly what to capture, then "Capture selected" saves that subset (founder 2026-07-26). Rendered
  // into the result panel; inline styles so it can't be broken by a host page's CSS (shadow DOM already
  // isolates us, but the panel's own classes are minimal).
  function renderCaptureSelection(messages, adapter) {
    const result = $("result");
    const info = $("selInfo");
    if (!result) { void doCapture(messages, adapter); return; } // no panel container → capture all
    const mini = "font-size:10px;padding:3px 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.14);background:transparent;color:#a1a1aa;cursor:pointer;";
    const rows = messages.map((m, i) => {
      const who = m.role === "agent" ? "You" : m.role === "customer" ? "Customer" : (m.sender ? esc(String(m.sender).slice(0, 40)) : "—");
      const nMedia = Array.isArray(m.media) ? m.media.length : 0;
      const snippet = esc((m.text || "").replace(/\s+/g, " ").trim().slice(0, 90)) || (nMedia ? "(media only)" : "(empty)");
      return `<label style="display:flex;gap:8px;align-items:flex-start;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.06);cursor:pointer;">
        <input type="checkbox" class="capcb" data-i="${i}" checked style="margin-top:3px;flex:0 0 auto;">
        <span style="flex:1;min-width:0;">
          <span style="font-size:10px;font-weight:600;color:#FACC15;">${who}</span>${nMedia ? ` <span style="font-size:9px;color:#a1a1aa;">📎${nMedia}</span>` : ""}
          <span style="display:block;font-size:11px;color:#d4d4d8;line-height:1.35;">${snippet}</span>
        </span>
      </label>`;
    }).join("");
    const anyImages = messages.some(
      (m) => Array.isArray(m.media) && m.media.some((md) => md && md.type === "image" && md.url)
    );
    result.classList.remove("hide");
    result.innerHTML = `
      <div style="font-size:11px;font-weight:600;color:#fafafa;margin-bottom:6px;">Select what to capture <span id="capCount" style="color:#a1a1aa;font-weight:400;"></span></div>
      <div style="display:flex;gap:8px;margin-bottom:6px;"><button id="capAll" style="${mini}">All</button><button id="capNone" style="${mini}">None</button></div>
      <div style="max-height:210px;overflow-y:auto;border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:0 6px;margin-bottom:8px;">${rows}</div>
      <div id="capImgPerm" style="display:none;font-size:10px;color:#a1a1aa;background:rgba(250,204,21,0.08);border:1px solid rgba(250,204,21,0.25);border-radius:8px;padding:7px 9px;margin-bottom:8px;line-height:1.4;">This thread has images. Third-party images need a one-time permission to capture — otherwise they save as filenames only. <button id="capEnableImg" style="${mini}margin-top:5px;color:#FACC15;border-color:rgba(250,204,21,0.4);">Enable image capture</button></div>
      ${captureMaySavedHere() ? `<div id="capMaySaved" role="status" style="font-size:10px;color:#FACC15;margin-bottom:6px;line-height:1.4;">The last capture of this page got no answer and may have been saved. Check the C.A.R.E app before capturing it again.</div>` : ""}
      <div style="display:flex;gap:8px;"><button id="capDo" class="ghost" style="flex:1;">${captureMaySavedHere() ? "Capture again anyway" : "Capture selected"}</button><button id="capCancel" class="ghost" style="flex:0 0 auto;">Cancel</button></div>`;
    // Only nudge for the permission when the thread actually has images AND it isn't already granted (asking
    // the worker, since chrome.permissions isn't reachable here). The grant itself must happen on an
    // extension page — the worker opens permission.html — because the user gesture can't cross the message hop.
    if (anyImages) {
      chrome.runtime.sendMessage({ type: "care-image-perm-status" }).then((s) => {
        if (s && s.granted) return; // already granted → no nudge, capture will sync images
        const box = $("capImgPerm");
        if (box) box.style.display = "block";
        const btn = $("capEnableImg");
        if (btn) btn.addEventListener("click", () => {
          askWorker({ type: "care-open-image-permission" });
          btn.textContent = "Approve in the new tab, then re-capture";
          btn.disabled = true;
        });
      }).catch(() => {});
    }
    const cbs = () => Array.from(result.querySelectorAll(".capcb"));
    const upd = () => { const n = cbs().filter((c) => c.checked).length; const el = $("capCount"); if (el) el.textContent = `(${n} of ${messages.length})`; const go = $("capDo"); if (go) go.disabled = n === 0; };
    cbs().forEach((c) => c.addEventListener("change", upd));
    if ($("capAll")) $("capAll").addEventListener("click", () => { cbs().forEach((c) => (c.checked = true)); upd(); });
    if ($("capNone")) $("capNone").addEventListener("click", () => { cbs().forEach((c) => (c.checked = false)); upd(); });
    if ($("capCancel")) $("capCancel").addEventListener("click", () => {
      result.classList.add("hide"); result.innerHTML = "";
      if (info) info.textContent = adapter ? `Click above to read the open ${esc(adapter.label)}, or highlight part of it.` : "Highlight a conversation on the page, then click above.";
    });
    if ($("capDo")) $("capDo").addEventListener("click", () => {
      const chosen = cbs().filter((c) => c.checked).map((c) => messages[parseInt(c.getAttribute("data-i"), 10)]).filter(Boolean);
      if (!chosen.length) return;
      result.classList.add("hide"); result.innerHTML = "";
      void doCapture(chosen, adapter);
    });
    upd();
  }

  async function doCapture(messages, adapter) {
    if (!alive()) return;
    const info = $("selInfo");
    const say = (t) => { if (info) info.textContent = t; };

    // Image bytes: a third-party image on the page is CROSS-ORIGIN, so the content-script canvas read
    // taints and throws (SecurityError) — that is why "image capture wasn't working." The WORKER can fetch
    // it cross-origin, but only once the user grants the optional <all_urls> host permission.
    //
    // We CANNOT request that permission here: chrome.permissions is not exposed to content scripts, and
    // the user gesture does NOT survive a sendMessage hop to the worker (MV3) — so the grant must happen on
    // an extension page (see permission.html, opened from renderCaptureSelection's "Enable image capture").
    // Here we only ASK the worker whether it's ALREADY granted (chrome.permissions.contains works in the
    // worker). Granted → the worker fetches the bytes; not granted → the canvas fallback (same-origin only,
    // cross-origin stays metadata-only). Either way the capture itself succeeds.
    const hasImages = messages.some(
      (m) => Array.isArray(m.media) && m.media.some((md) => md && md.type === "image" && md.url)
    );
    let imgPerm = false;
    if (hasImages) {
      try {
        const s = await chrome.runtime.sendMessage({ type: "care-image-perm-status" });
        imgPerm = !!(s && s.granted);
      } catch {
        imgPerm = false;
      }
      // The panel stopped working while the permission was read (supervisor round 26): nothing was sent, and the notice
      // already says so. Saying "Capturing…" now would sit under it for ever.
      if (stale) return;
    }

    // Build the ingest payload (text + per-message attribution + media METADATA). The media URL is
    // sent as provenance; the BYTES are not uploaded from here — content.js must make no direct
    // network calls (CORS/security architecture invariant, extensionWorker.test.ts), and the worker
    // can't read page-scoped blob: URLs. Byte sync is a worker-side follow-up gated on the
    // host-permissions decision (see the RCD spec). Rows are created now; the app shows the filename
    // until bytes land.
    const imageUrlByRef = new Map(); // ref → source URL, for reading image bytes via canvas after ingest
    const payloadMessages = messages.slice(0, 500).map((m, i) => {
      const media = (Array.isArray(m.media) ? m.media : []).slice(0, 50).map((md, j) => {
        const ref = `m${i}_${j}`;
        if (md && md.type === "image" && md.url) imageUrlByRef.set(ref, md.url);
        return {
          ref,
          type: md && md.type ? md.type : "file",
          filename: md && md.filename ? String(md.filename).slice(0, 300) : null,
          alt: md && md.alt ? String(md.alt).slice(0, 2000) : null,
          sourceUrl: md && md.url ? String(md.url).slice(0, 4000) : null,
        };
      });
      return {
        seq: i,
        role: m.role === "agent" || m.role === "customer" ? m.role : "unknown",
        sender: m.sender ? String(m.sender).slice(0, 300) : null,
        text: (m.text || "").slice(0, 20000),
        media,
      };
    });

    say(`Capturing ${payloadMessages.length} message(s)…`);
    const payload = {
      channel: adapter && adapter.key ? adapter.key : "manual",
      sourceUrl: location.href.slice(0, 4000),
      messages: payloadMessages,
    };

    const capPage = capturePageKey(location.href);
    let resp;
    try {
      resp = await chrome.runtime.sendMessage({ type: "care-rcd-ingest", payload });
    } catch {
      if (!extensionGone()) await new Promise((r) => setTimeout(r, STALE_SETTLE_MS));
      if (stale || extensionGone()) return goStale();
      // The worker may have sent the capture before the message channel closed (supervisor round 38).
      captureHeldPages.add(capPage);
      say(MAY_HAVE_SAVED);
      return;
    }
    if (stale) {
      // The answer came after the panel stopped working (supervisor round 26). A saved capture says so. Anything else
      // keeps the cut-off line, which already says to check C.A.R.E before capturing again; no Sign in bar, which cannot
      // work from a retired panel.
      if (resp && resp.status >= 200 && resp.status < 300) {
        say(`Captured ${payloadMessages.length} message(s) before the panel stopped working. Open the C.A.R.E app to view it.`);
      }
      return;
    }
    if (resp && resp.status === 401) {
      // Signed out: say so with the Sign in bar, without rebuilding the panel; the thread is still on the page to capture.
      say("Your sign-in has ended, so nothing was saved. Sign in above (a small window opens), then press Capture again.");
      showSignInBar();
      return;
    }
    const sentence = resp && resp.data && typeof resp.data.error === "string" ? resp.data.error.trim() : "";
    if (!resp || resp.status === 0 || ((resp.status >= 500 || resp.status === 408) && !sentence)) {
      // No answer, or a gateway failure with no sentence after the request went out: the capture may be saved. Never
      // the worker's own "network" word as the sentence. A 5xx that says what failed is C.A.R.E answering, and its
      // sentence is shown (cross-exam round 38, D3).
      captureHeldPages.add(capPage);
      say(MAY_HAVE_SAVED);
      return;
    }
    captureHeldPages.delete(capPage);
    if (resp.status < 200 || resp.status >= 300) {
      say((resp.data && resp.data.error) || "Couldn't save the capture.");
      return;
    }

    // Phase 2c: upload IMAGE bytes. Two paths, best-effort — a failed image just leaves its metadata row
    // (filename placeholder); non-image media stays metadata-only either way:
    //   1. Permission granted → the WORKER fetches the image cross-origin and PUTs it (care-rcd-fetch-and-
    //      upload). This is the path that makes third-party images actually work.
    //   2. No permission (declined / API absent) → the content-script canvas read (care-rcd-upload). Works
    //      only for same-origin images; cross-origin ones taint and are skipped.
    const uploads = (resp.data && resp.data.uploads) || [];
    let synced = 0;
    let imageTotal = 0;
    for (const up of uploads) {
      const imgUrl = imageUrlByRef.get(up.ref);
      if (!imgUrl || !up.signedUrl) continue;
      imageTotal++;
      if (imgPerm) {
        try {
          const r = await chrome.runtime.sendMessage({
            type: "care-rcd-fetch-and-upload",
            imageUrl: imgUrl,
            signedUrl: up.signedUrl,
          });
          if (r && r.ok) { synced++; continue; }
        } catch {
          /* fall through to the canvas attempt */
        }
      }
      const b64 = imageBytesBase64(imgUrl);
      if (!b64) continue;
      try {
        const r = await chrome.runtime.sendMessage({
          type: "care-rcd-upload",
          signedUrl: up.signedUrl,
          dataBase64: b64,
          contentType: "image/jpeg",
        });
        if (r && r.ok) synced++;
      } catch {
        /* best-effort: metadata row persists */
      }
    }
    const attachments = uploads.length;
    let tail = "";
    if (imageTotal > 0) tail = ` · ${synced}/${imageTotal} image(s) synced`;
    else if (attachments > 0) tail = ` · ${attachments} attachment(s) recorded`;
    say(`Captured ${payloadMessages.length} message(s)${tail}. Open the C.A.R.E app to view it.`);
  }

  // ── Views ────────────────────────────────────────────────────────────────────────────────────────────────
  // Text kept from before (an update, a reload, a sign-in) comes back only when its tool is opened, and a tool opens only
  // after a conversation is read: the panel says it is there and how to get it, rather than looking empty (supervisor
  // round 24). Gone once a tool form is opened.
  function keptLine() {
    const names = CARE_TOOLS.filter((t) => t.input && typeof toolInputs[t.key] === "string" && toolInputs[t.key].trim()).map((t) => t.label);
    if (!names.length) return "";
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `<div class="selinfo" id="keptInfo">What you typed earlier on this page is kept. Read the conversation, then open ${esc(list)} to get it back.</div>`;
  }
  function toolsView() {
    const grid = CARE_TOOLS.map((t, i) => {
      const soon = t.endpoint ? "" : `<span class="soon">SOON</span>`;
      const dis = t.endpoint ? "" : "disabled";
      return `<button class="tool" data-i="${i}" ${t.endpoint ? 'data-endpoint="1"' : ""} ${dis}>
        <span class="t-label">${esc(t.label)}${soon}</span><span class="t-desc">${esc(t.desc)}</span></button>`;
    }).join("");
    // On a known platform, offer one-click "Read this <thread>" (adapter); everywhere else, selection only.
    const adapter = typeof careAdapterFor === "function" ? careAdapterFor(location.hostname) : null;
    const adapterBtn = adapter
      ? `<button class="primary" id="readAdapterBtn">Read this ${esc(adapter.label)}</button>
         <button class="ghost" id="readSelBtn">Read my selected text instead</button>`
      : `<button class="primary" id="readSelBtn">Read my selected text</button>`;
    $("body").innerHTML = `
      <div class="consent">The tools read the ${adapter ? "conversation you point us at" : "text you have <b>selected</b>"} and process it to help you — <b>nothing is stored</b>. <b>Capture</b> is different: it <b>saves</b> the full thread (text + media) to your C.A.R.E app so your team can see it.</div>
      ${adapterBtn}
      <button class="ghost" id="captureBtn">Capture conversation → C.A.R.E</button>
      <div class="selinfo" id="selInfo">${adapter ? `Click above to read the open ${esc(adapter.label)}, or highlight part of it.` : "Highlight a conversation on the page, then click above."}</div>
      ${keptLine()}
      <div class="grid">${grid}</div>
      <div id="holdInfo"></div>
      <div class="toolform hide" id="toolForm"></div>
      <div class="result hide" id="result"></div>`;
    if (adapter) $("readAdapterBtn").addEventListener("click", () => readAdapter(adapter));
    // Capture stores the full thread (text + media) to the C.A.R.E app (RCD). mousedown+preventDefault so a
    // click doesn't collapse the page selection before extractRCD/selection reads it (same reason as readSel).
    $("captureBtn").addEventListener("mousedown", (e) => {
      e.preventDefault();
      void captureRcd();
    });
    // Capture on mousedown + preventDefault so clicking the button doesn't steal focus and COLLAPSE the page
    // selection before we read it (the classic rich-text-toolbar problem). Without this, "Read my selected
    // text" would often read empty on the very flow it exists for.
    $("readSelBtn").addEventListener("mousedown", (e) => {
      e.preventDefault();
      readSelection();
    });
    root.querySelectorAll(".tool").forEach((btn) => {
      btn.addEventListener("click", () => runTool(CARE_TOOLS[Number(btn.dataset.i)]));
    });
    paintHolds();
    // Start empty on adapter sites (the user chooses which to read); on generic sites, seed from any selection.
    if (adapter) setSelection("", `Click above to read the open ${adapter.label}, or highlight part of it.`);
    else readSelection();
  }

  function connectView() {
    $("body").innerHTML = `
      <div class="consent">Sign in with your C.A.R.E account to use the tools on this page. The extension needs a
        paid plan or an active trial.</div>
      <button class="primary" id="signInBtn">Sign in (opens a small window)</button>
      <div class="selinfo">Sign in there and this panel connects by itself; the window closes and you are back here.</div>`;
    $("signInBtn").addEventListener("click", () => {
      // Content scripts can't open tabs; ask the background worker to open the one-click connect page.
      askWorker({ type: "open-connect" });
    });
  }

  // Header always follows the sign-in; the body is built once. An ended sign-in adds a bar above the tools and a
  // returning one removes it — neither redraws the tools, the read conversation or anything typed (2026-12-24).
  async function render() {
    const base = await getApiBase();
    apiBase = base;
    $("apiLabel").textContent = base.replace(/^https?:\/\//, "");
    const token = await getToken();
    await draftsLoaded;
    await holdsLoaded;
    // A token that cannot be read because the extension is gone is not an ended sign-in.
    if (!token && extensionGone()) return goStale();
    if (token) {
      $("dot").classList.add("on");
      $("connState").innerHTML = `<span class="link" id="dcBtn">Disconnect</span>`;
      if (!toolsMounted) {
        toolsView();
        toolsMounted = true;
      } else {
        signedBackIn();
      }
      $("dcBtn").addEventListener("click", async () => {
        if (!alive()) return;
        // Disconnect is chosen: back to the Sign in screen, and the kept tool text goes with the session.
        toolsMounted = false;
        for (const k of Object.keys(toolInputs)) delete toolInputs[k];
        // Queued behind any save still in flight, so that save cannot write the text back after it was removed.
        saving = saving.then(() => chrome.storage.local.remove([DRAFTS_KEY])).catch(() => {});
        await saving;
        await chrome.storage.local.remove(["careToken", "careRefreshToken"]);
        render();
      });
    } else {
      $("dot").classList.remove("on");
      $("connState").textContent = "Not connected";
      if (toolsMounted) showSignInBar();
      else connectView();
    }
  }

  // Re-render if the token lands while the panel is open (e.g. the connect tab hands off in the background).
  // One listener per page, however many times the panel is opened and closed (cross-exam round 18).
  const onStorage = (changes, area) => {
    if (area === "local" && changes[DRAFTS_KEY]) mirrorFrom(changes[DRAFTS_KEY].newValue);
    if (area !== "local" || !changes.careToken) return;
    if (!document.getElementById(HOST_ID)) return;
    signInsHeard += 1;
    const next = changes.careToken.newValue;
    const sub = tokenSub(next);
    if (next && draftOwner && sub !== draftOwner) {
      // A different person signed in on this browser: nothing of the last person's stays on screen or in storage,
      // not their typed text, not the conversation the panel read for them, not their results.
      for (const k of Object.keys(toolInputs)) delete toolInputs[k];
      // Queued behind any save still in flight (cross-exam round 19), so that save cannot write the words back after.
      saving = saving.then(() => chrome.storage.local.remove(DRAFTS_KEY)).catch(() => {});
      toolsMounted = false;
    }
    if (sub) draftOwner = sub;
    render();
  };
  if (window.__careStorageListener) {
    try { chrome.storage.onChanged.removeListener(window.__careStorageListener); } catch { /* already gone */ }
  }
  window.__careStorageListener = onStorage;
  chrome.storage.onChanged.addListener(onStorage);

  // Noticed within a moment even when nothing is pressed, so the agent is told before typing more into a dead panel.
  const staleWatch = setInterval(() => {
    if (!host.isConnected) return clearInterval(staleWatch);
    if (!alive()) clearInterval(staleWatch);
  }, 1500);

  render();
})();
