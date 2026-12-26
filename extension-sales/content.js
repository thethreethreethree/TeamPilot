// Sales Coach extension — on-page panel (content script).
//
// Injected (with config.js + adapters.js) on the toolbar-icon click; they share one isolated world, so this
// reads SALES_TOOLS / getApiBase / getToken / salesAdapterFor as bare globals. Network calls go through the
// background worker (CORS): this posts {type:"sales-tool", …} and renders {status,data}.
//
// A FOCUSED port of ../extension/content.js — the C.A.R.E RCD-capture + media-upload UI is intentionally
// DROPPED (sales has only the text tools). ⚠️ RUNTIME-UNVERIFIED (shadow DOM / Chrome APIs, no browser in the
// build sandbox); confirmed live by the founder, same posture as the C.A.R.E panel.

(function () {
  const HOST_ID = "sales-coach-ext-overlay-host";

  // Toggle: a second toolbar click hides or shows the panel. It used to remove it, which threw away the read
  // conversation and anything typed (founder report 2026-12-24); ✕ still removes it, and the typed text is kept.
  // A panel left open across an extension update can no longer reach the extension: its buttons throw and it reads
  // every sign-in as ended (supervisor round 21). Such a panel, or one built by an older version, is replaced on the
  // click instead of toggled; what was typed in it is kept in storage and comes back in the new one.
  const runningVersion = (() => {
    try { return chrome.runtime.getManifest().version || ""; } catch { return ""; }
  })();
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (existing.dataset.version === runningVersion && existing.dataset.stale !== "1") {
      existing.style.display = existing.style.display === "none" ? "" : "none";
      return;
    }
    existing.remove();
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.version = runningVersion;
  host.style.cssText =
    "position:fixed;top:16px;right:16px;z-index:2147483647;width:360px;max-width:calc(100vw - 32px);";
  // Closed shadow root: the host page can't read the panel's contents.
  const root = host.attachShadow({ mode: "closed" });
  document.documentElement.appendChild(host);

  // ── Keep keystrokes INSIDE the panel (port of the C.A.R.E guard; founder IG report 2026-08-09) ───────────
  // The panel lives in a shadow DOM injected into the host page. Keyboard/input events are composed:true, so
  // without this they bubble OUT of the shadow to the host document — where shadow retargeting makes the target
  // our host <div>, so keyboard-shortcut sites do NOT exempt it. On Instagram a bare "n" typed in the guidance
  // box reached IG's document handler and refreshed the message dashboard (founder-reported); on Gmail/Outlook
  // the parent C.A.R.E extension hit the same class ("can't type"). Fix: stop these events leaving the shadow
  // root so the host never sees them. We ONLY stopPropagation — NEVER preventDefault — so the textarea still
  // types normally. This is the SALES half of the guard the C.A.R.E client already has (a dropped-port-guard).
  ["keydown", "keypress", "keyup", "beforeinput", "input", "paste", "cut"].forEach((type) => {
    root.addEventListener(type, (e) => {
      e.stopPropagation();
    });
  });

  // ── The extension was updated under this panel (supervisor round 21) ─────────────────────────────────────
  // It cannot sign in, run a tool or keep what is typed any more, and it must not say the sign-in ended or the
  // connection failed. It says what happened, stops taking typing, offers a copy of the box, and marks itself so the
  // toolbar icon replaces it with a working panel.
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
    host.style.display = "";
    // A minimized panel opens again, so the notice is seen rather than sitting inside a hidden card.
    const card = root.getElementById("sc-panel");
    const bubble = root.getElementById("sc-bubble");
    if (card) card.classList.remove("sc-hide");
    if (bubble) bubble.classList.add("sc-hide");
    root.querySelectorAll("textarea").forEach((t) => { t.readOnly = true; });
    // "Typing here now replaces it" is untrue in a read-only box (cross-exam round 26): the kept note goes.
    const keptNote = root.getElementById("sc-keptnote");
    if (keptNote) keptNote.remove();
    root.querySelectorAll("button.sc-tool, button.sc-run, #sc-upload, #sc-restart").forEach((b) => { b.disabled = true; });
    const box = root.getElementById("sc-inval");
    const typed = box ? box.value : "";
    const toolKey = box && box.parentElement ? box.parentElement.dataset.tool : "";
    // "Kept" only when the box text is what storage holds for this page: after a run it is taken out of storage, and a
    // keystroke the update interrupted never reached it (cross-exam round 22).
    const kept = typed.trim() !== "" && !!toolKey && keptFor(toolKey) === typed;
    const out = root.getElementById("sc-out");
    if (!out) return;
    // A run the update cut off can never finish: its progress line stops repainting (which used to wipe this notice
    // 1.5 seconds later) and says so (cross-exam round 23). A reply already written stays.
    if (stopActiveProgress) stopActiveProgress();
    // A read still in progress ("Reading “chat.txt”…") can never finish either: it says so (cross-exam round 25).
    const readLine = root.getElementById("sc-selinfo");
    if (readLine && /…$/.test((readLine.textContent || "").trim())) readLine.textContent = "Reading was cut off: the panel stopped working.";
    out.querySelectorAll(".sc-prog").forEach((p) => {
      p.className = "sc-muted sc-stopped";
      p.textContent = "This run did not finish: the panel stopped working.";
    });
    // A reply cut off while it was being written keeps the words it has, loses its blinking caret, and says it is only
    // the start (supervisor round 24: it went on blinking as if more were coming).
    out.querySelectorAll(".sc-caret").forEach((c) => {
      const reply = c.parentElement;
      c.remove();
      if (reply && !(reply.nextElementSibling && reply.nextElementSibling.classList.contains("sc-cut"))) {
        const cut = document.createElement("p");
        cut.className = "sc-muted sc-cut";
        cut.textContent = "This run did not finish: the panel stopped working. What is shown is only the start of the reply.";
        reply.after(cut);
      }
    });
    // Advice left from before ("Highlight the thread, or use Upload conversation", "pick a tool") points at buttons
    // that no longer work: it is dimmed, so the notice is what reads (supervisor round 26).
    Array.from(out.children)
      .filter((el) => el.matches("p.sc-muted:not(.sc-cut):not(.sc-stopped)"))
      .forEach((p) => p.classList.add("sc-moot"));
    const said = !typed.trim()
      ? "The Sales Coach was just updated, so this panel stopped working. Click the Sales Coach icon in the toolbar to open the new panel."
      : kept
        ? "The Sales Coach was just updated, so this panel stopped working. What you typed is kept: click the Sales Coach icon in the toolbar to open the new panel."
        : "The Sales Coach was just updated, so this panel stopped working. What is in the box will not be in the new panel: copy it first, then click the Sales Coach icon in the toolbar.";
    // Above what the panel already shows, never in place of it: a finished reply the rep has not copied yet stays to
    // copy (cross-exam round 22; getting it back would cost another run).
    const notice = document.createElement("div");
    notice.id = "sc-stalenote";
    notice.innerHTML =
      `<p class="sc-err" role="alert">${said}</p>` +
      (typed.trim() ? `<button class="sc-copy" id="sc-copy-typed">Copy what is in the box</button>` : "");
    out.prepend(notice);
    const copy = root.getElementById("sc-copy-typed");
    if (copy) copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(typed);
        copy.textContent = "Copied ✓";
      } catch {
        copy.textContent = "Select the text and press Ctrl+C";
      }
    });
  }
  // True when the panel can still reach the extension; otherwise it says so and every action stops here.
  function alive() {
    if (stale) return false;
    if (!extensionGone()) return true;
    goStale();
    return false;
  }
  function openConnect() {
    if (!alive()) return;
    try {
      Promise.resolve(chrome.runtime.sendMessage({ type: "open-connect" })).catch(() => { if (extensionGone()) goStale(); });
    } catch {
      goStale();
    }
  }

  // Working text for the tools + who spoke last (drives the co-pilot reply/follow-up mode).
  let currentSelection = "";
  let lastSpeaker = null; // "agent" | "customer" | null(unknown)
  // True when the current text came from an UPLOADED file (not the page). Tools re-capture the page before
  // running (so there's no manual "Capture" button — capture is automatic + fresh), but MUST NOT clobber an
  // upload with the page content, so the re-capture is skipped while this is set.
  let capturedFromUpload = false;

  // ── What the rep types is never thrown away (founder report 2026-12-24) ──────────────────────────────────
  // Each tool's text (Suggested Response guidance, the Coach draft, the Formulate intent) lives here, outside the
  // input area that switching tools rebuilt, and in the extension's own storage (never the page's) until the tool
  // runs, so closing the panel or reloading the page while signing in loses nothing.
  const DRAFTS_KEY = "salesToolDrafts";
  const toolInputs = {};
  // Kept per person and per page, one tool at a time (cross-exam round 18; the same store as the C.A.R.E panel):
  // stored as { owner, pages: { [page]: { at, tools } } }. Given back only to the person who typed it; a different
  // person signing in on this browser clears it. Two tabs never overwrite or show each other's text.
  // Read when the text is typed and when it is given back, never once at load (cross-exam round 19): on a site that
  // changes its address without reloading (Gmail, a CRM) a key fixed at load filed text typed on the next conversation
  // under the first one.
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
  let draftOwner = null;
  // Moves on whenever a different person signs in, so a restore that was waiting for a sign-in never gives the last
  // person's words to the next one.
  let ownerGen = 0;
  // Opened while signed out: what was kept is not shown until a sign-in proves it is the same person (supervisor
  // round 19). Given back the moment that sign-in arrives.
  let restorePending = false;
  // What extension storage holds, as far as this panel can know: read when the panel loads, then kept in step with every
  // change Chrome reports (this panel's saves, another tab's, a removal). The update notice says "kept" only when the
  // box matches what it holds for the page's CURRENT address, which is what the new panel gives back: Gmail and most
  // CRMs change the address from one conversation to the next without a reload (cross-exam round 23).
  let storeMirror = { owner: null, pages: {} };
  function keptFor(toolKey) {
    const mine = storeMirror.pages && storeMirror.pages[pageKey()];
    return mine && mine.tools ? mine.tools[toolKey] : undefined;
  }
  function mirrorFrom(v) {
    storeMirror = v && typeof v === "object" && v.pages && typeof v.pages === "object" ? v : { owner: null, pages: {} };
  }
  function restoreKept(store) {
    const mine = store.pages[pageKey()];
    if (mine && mine.tools && typeof mine.tools === "object") {
      for (const [k, v] of Object.entries(mine.tools)) {
        if (typeof v !== "string") continue;
        if (!(k in toolInputs)) toolInputs[k] = v;
      }
    }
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
      let token = typeof getToken === "function" ? await getToken() : null;
      const store = await readStore();
      while (heard !== signInsHeard) {
        heard = signInsHeard;
        token = typeof getToken === "function" ? await getToken() : null;
      }
      mirrorFrom(store);
      const sub = tokenSub(token);
      draftOwner = sub || store.owner || null;
      // A sign-in whose person cannot be read from the token is not proven to be the same person either.
      if (store.owner && token && store.owner !== sub) {
        await chrome.storage.local.remove(DRAFTS_KEY);
        mirrorFrom(null);
        draftOwner = sub;
        return;
      }
      if (!token) {
        restorePending = true;
        return;
      }
      restoreKept(store);
    } catch {
      /* storage unavailable: kept for as long as the panel is open */
    }
  })();
  let saving = Promise.resolve();
  function saveDrafts(key) {
    const text = typeof toolInputs[key] === "string" ? toolInputs[key] : "";
    const page = pageKey();
    saving = saving.then(async () => {
      try {
        const store = await readStore();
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
        /* kept in memory only */
      }
    });
    return saving;
  }
  // An upload refused because the sign-in ended: kept, so it can be read again after signing in without choosing the
  // file again.
  let pendingUpload = null;
  const SIGN_IN_LABEL = "Sign in (opens a small window)";
  // Ran: the text stays in the box for another try, but is no longer kept past a reload.
  function ranWith(tool, inputValue) {
    if (!tool || !tool.input || !toolInputs[tool.key] || toolInputs[tool.key].trim() !== String(inputValue || "").trim()) return;
    const kept = toolInputs[tool.key];
    delete toolInputs[tool.key];
    saveDrafts(tool.key);
    toolInputs[tool.key] = kept;
  }
  // MANUAL escape hatch: the page text selection captured at the instant the rep presses a tool button. A click
  // deselects page text, so we snapshot on mousedown (which fires first). If the rep had highlighted something,
  // the tool coaches THAT exact text instead of auto-capturing — the recourse when auto grabs the wrong thing.
  let selectionAtMousedown = "";

  const MAX_CHARS = 20000;
  // The page address the conversation was read on: a hold shows on the toolbar only while the page is still that one,
  // since the next press reads the page again (review round 48). holdsReady: the hold block below has run.
  let selectionPage = "";
  let holdsReady = false;
  const setSelection = (text, who) => {
    const raw = String(text || "");
    const wasTrimmed = raw.length > MAX_CHARS; // tell the rep if we truncated — never silently coach on a cut thread (§3.4)
    // Keep the RECENT TAIL, not the oldest head (mirrors the C.A.R.E parent + the adapters): a conversation runs
    // oldest → newest and the tools need the most recent context ("what's the next move" reads the latest turns).
    // Matters most for an UPLOADED long conversation (a full exported chat) — head-trimming would coach on the
    // oldest 20k and drop the recent messages. slice(0,…) was a port-gap from C.A.R.E (which uses slice(-MAX)).
    currentSelection = raw.slice(-MAX_CHARS);
    selectionPage = pageKey();
    lastSpeaker = who === "agent" || who === "customer" ? who : null;
    if (holdsReady) paintHolds();
    const el = root.getElementById("sc-selinfo");
    if (el) {
      const trimmed = currentSelection.trim();
      const n = trimmed.length;
      if (!n) {
        el.textContent = "No conversation captured yet";
      } else {
        // Show a short preview, not just the count. A Tier-2 adapter selector can match the WRONG nodes and
        // return plausible non-empty garbage (the selectors are reasoned, not runtime-verified). A bare count
        // ("47 characters captured") looks the same for a right grab and a wrong one — so the rep can't tell the
        // panel captured sidebar chrome instead of the thread, and would coach on garbage (the §3.4 honesty rule
        // applied to INPUT: never let the rep act on wrongly-captured context believing it's right). A preview
        // makes a wrong grab self-evident → the rep re-highlights manually (the always-correct path). textContent,
        // so the page's own text can't inject markup.
        const preview = trimmed.replace(/\s+/g, " ").slice(0, 90);
        el.textContent =
          `${n} characters captured${wasTrimmed ? " (trimmed to fit)" : ""} — “${preview}${trimmed.length > 90 ? "…" : ""}”`;
      }
    }
  };

  // Read the open conversation: prefer a per-site adapter (adapters.js), else the universal reader, else the
  // user's manual selection. Always a PAGE capture → clear the upload flag.
  function captureConversation() {
    capturedFromUpload = false;
    const adapter =
      typeof salesAdapterFor === "function" ? salesAdapterFor(location.hostname) : null;
    if (adapter && typeof adapter.extract === "function") {
      try {
        const text = adapter.extract();
        if (text && text.trim()) {
          setSelection(text, typeof adapter.lastSpeaker === "function" ? adapter.lastSpeaker() : null);
          return;
        }
      } catch {
        /* fall through to the universal reader, then manual */
      }
    }
    // No site adapter matched (e.g. Instagram after a markup change, or any unsupported chat site): read the
    // visible conversation generically. This is what makes auto-capture "always work" — the Chrome DOM read is
    // universal; only the targeting was site-specific. lastSpeaker unknown → the server determines it.
    try {
      const uni = typeof universalExtract === "function" ? universalExtract() : "";
      if (uni && uni.trim()) {
        setSelection(uni, null);
        return;
      }
    } catch {
      /* fall through to manual */
    }
    // Last resort: the user's manual highlight (always correct, never fabricated).
    setSelection(window.getSelection ? window.getSelection().toString() : "", null);
  }

  // Upload a conversation FILE (PDF/DOCX/TXT the rep exported from a chat) when the page can't be auto-scanned.
  // The server extracts the text; we then treat it exactly like a captured conversation. A File can't cross
  // chrome.runtime.sendMessage, so we base64 the bytes and the worker rebuilds a multipart upload.
  const UPLOAD_MAX_BYTES = 4 * 1024 * 1024; // mirror the server's 4 MB cap — reject early, before the round-trip
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error || new Error("read failed"));
      reader.onload = () => {
        // readAsDataURL → "data:<mime>;base64,<b64>"; strip the prefix to the bare base64.
        const s = String(reader.result || "");
        const comma = s.indexOf(",");
        resolve(comma >= 0 ? s.slice(comma + 1) : s);
      };
      reader.readAsDataURL(file);
    });
  }
  async function handleUpload(ev) {
    if (!alive()) return;
    const input = ev.target;
    const file = input && input.files && input.files[0];
    const info = root.getElementById("sc-selinfo");
    if (!file) return;
    if (file.size > UPLOAD_MAX_BYTES) {
      if (info) info.textContent = "That file is larger than 4 MB — upload a smaller file or paste the text.";
      input.value = "";
      return;
    }
    if (info) info.textContent = `Reading “${file.name}”…`;
    let b64;
    try {
      b64 = await fileToBase64(file);
    } catch {
      if (info) info.textContent = "Couldn't read that file.";
      input.value = "";
      return;
    }
    input.value = ""; // let the rep re-upload the same file if needed
    await extractUpload({ filename: file.name, mime: file.type, b64 });
  }

  async function extractUpload(upload) {
    if (!alive()) return;
    const info = root.getElementById("sc-selinfo");
    let resp;
    try {
      resp = await chrome.runtime.sendMessage({
        type: "sales-extract",
        endpoint: "/api/coach/extension/extract",
        filename: upload.filename,
        mime: upload.mime,
        b64: upload.b64,
      });
    } catch {
      // Looked at again after a moment: an update cuts the request before the extension reads as gone (round 23).
      if (!extensionGone()) await new Promise((r) => setTimeout(r, STALE_SETTLE_MS));
      if (stale || extensionGone()) return goStale();
      if (info) info.textContent = "Couldn't reach the Sales Coach to read that file.";
      return;
    }
    if (stale) return;
    if (resp && resp.status === 401) {
      // Kept: after signing in, one press reads the same file again. Nothing opens by itself.
      pendingUpload = upload;
      if (info) {
        info.textContent = `Your sign-in has ended, so “${upload.filename}” was not read yet. Sign in, then read it again — no need to choose it again. `;
        const signIn = document.createElement("button");
        signIn.className = "sc-run";
        signIn.textContent = SIGN_IN_LABEL;
        signIn.addEventListener("click", openConnect);
        const again = document.createElement("button");
        again.className = "sc-run";
        again.textContent = `Read “${upload.filename}” again`;
        again.addEventListener("click", () => {
          const p = pendingUpload;
          pendingUpload = null;
          if (p) void extractUpload(p);
        });
        info.append(signIn, " ", again);
      }
      return;
    }
    pendingUpload = null;
    if (!resp || resp.status < 200 || resp.status >= 300 || !resp.data || !resp.data.text) {
      if (info) info.textContent = (resp && resp.data && resp.data.error) || "Couldn't read that file.";
      return;
    }
    // Uploaded conversation → lastSpeaker unknown (server determines). setSelection shows the preview + trims.
    setSelection(resp.data.text, null);
    capturedFromUpload = true; // so a tool run won't re-capture the PAGE over this upload
  }

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
    );

  // Render each tool's result shape (mirrors the server return shapes).
  function renderResult(toolKey, data) {
    if (!data) return `<p class="sc-muted">No response.</p>`;
    if (data.error) return `<p class="sc-err">${esc(data.error)}</p>`;

    if (toolKey === "dissect") {
      const d = data.dissect || {};
      if (!d.hasSignal) return `<p class="sc-muted">Not enough here to read yet.</p>`;
      const strengths = (d.strengths || [])
        .map((s) => `<li><b>${esc(s.point)}</b> — “${esc(s.excerpt)}”</li>`)
        .join("");
      return `
        ${d.summary ? `<p>${esc(d.summary)}</p>` : ""}
        ${strengths ? `<p class="sc-h">What's working</p><ul>${strengths}</ul>` : ""}
        ${d.opportunity ? `<p class="sc-h">The opportunity</p><p>${esc(d.opportunity)}</p>` : ""}
        ${d.nextMove ? `<p class="sc-h">Next move</p><p>${esc(d.nextMove)}</p>` : ""}
        ${d.guidingQuestion ? `<p class="sc-q">${esc(d.guidingQuestion)}</p>` : ""}`;
    }
    // Suggested Response returns { reply, reasoning }. The reply is the copyable, customer-facing output; the
    // "Move" reasoning is an internal note shown but DELIBERATELY excluded from the copy so it never lands in the
    // prospect's inbox (mirrors the C.A.R.E panel — copying out is the workflow-continuity step).
    if (toolKey === "suggested") {
      if (!data.reply) return `<p class="sc-muted">Couldn't draft a suggested response. Try again.</p>`;
      return `
        <div class="sc-rhead"><span class="sc-h">Suggested response</span><button class="sc-copy" id="sc-copy">Copy</button></div>
        <p class="sc-rev">${esc(data.reply)}</p>
        ${data.reasoning ? `<p class="sc-q">Move: ${esc(data.reasoning)}</p>` : ""}`;
    }
    return `<pre>${esc(JSON.stringify(data, null, 2))}</pre>`;
  }

  // The copyable, customer-facing text for a result (or "" if none). Held in a JS closure and passed to
  // wireCopy — never placed in an HTML attribute, so quotes in the draft can't break escaping. The "Move"
  // reasoning is intentionally NOT copyable (internal note only).
  function copyTextFor(toolKey, data) {
    if (!data) return "";
    if (toolKey === "suggested" && typeof data.reply === "string") return data.reply;
    return "";
  }

  // Wire the result's Copy button. navigator.clipboard can throw (page blocks it / not focused) — guard it and
  // fall back to a "select + Ctrl+C" hint; the text stays selectable either way. (browser-APIs-that-throw lens.)
  function wireCopy(out, text) {
    const btn = out.querySelector("#sc-copy");
    if (!btn || !text) return;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied ✓";
        setTimeout(() => { btn.textContent = "Copy"; }, 1500);
      } catch {
        btn.textContent = "Press Ctrl+C";
      }
    });
  }

  // Wire contract with the server + worker: the Suggested Response reply and its move-naming line are separated
  // by this marker (must match salesSuggestFormat.REASONING_MARKER). The streaming reader shows everything
  // BEFORE it as the forming reply; the move arrives after. Guarded by a wiring test.
  const REASONING_MARKER = "===REASONING===";
  // Everything before the marker, hiding a PARTIAL marker tail mid-stream so the rep never sees "===REAS".
  function replyBeforeMarker(text) {
    const idx = text.indexOf(REASONING_MARKER);
    if (idx >= 0) return text.slice(0, idx).replace(/\s+$/, "");
    for (let n = Math.min(REASONING_MARKER.length - 1, text.length); n > 0; n--) {
      if (text.endsWith(REASONING_MARKER.slice(0, n))) return text.slice(0, text.length - n);
    }
    return text;
  }

  // Progressive dash cleanup so no em/en dash flashes while streaming (the server sanitizes the FINAL reply via
  // stripAiDashes; must stay in sync with it). Targets only the AI-tell dashes — a normal hyphen is left alone.
  // A tight en dash between two amounts ("$40–$60", "10–15") is a range and reads as "to" here too, so the forming
  // reply does not show two prices until the final, fully cleaned one replaces it (cross-exam round 21).
  // The same reading as the final cleaner for what shows mid-stream: a tight en dash between amounts is a range, and a
  // dash onto an amount after a value word is a minus sign, so "Net: –$5k" never flashes as a gain (round 22).
  // Round 23: the same phone rules and currency signs as the final cleaner (src/lib/text/dashRanges.ts), so "555–1234"
  // never streams as "555 to 1234" and "Net: –₩5000" never as a gain; a percent is a range only onto a percent, and a
  // ticket number only onto a ticket number.
  // The streaming view's dash cleaner is a line-for-line mirror of src/lib/text/dashRanges.ts + stripAiDashes
  // (src/lib/coach/extension/salesSuggestFormat.ts), so a reply reads the same while it forms as when it lands. It was a
  // hand-picked subset and drifted three rounds running (supervisor round 24: "9am–5pm, Mon–Fri" showed as
  // "9am, 5pm, Mon, Fri" until the final text replaced it). A parity test runs a corpus through both; keep them in step.
  const LD_CUR = String.raw`(?:[A-Z]{1,2}\$|[$€£¥₹₩₽₺₦])`;
  const LD_NUM = String.raw`${LD_CUR}?\d[\d,.]*(?:\s?(?:k|K|m|M|bn|am|pm|AM|PM)\b|[A-Za-z]{1,3}\b)?`;
  const LD_NEXT_AMOUNT = String.raw`(?:[A-Z]{1,3}\s?)?${LD_CUR}?\d`;
  const LD_PRICE = String.raw`${LD_CUR}\d[\d,.]*(?:\s?(?:k|K|m|M|bn)\b|[A-Za-z]{1,3}\b)?`;
  const LD_PERIOD = String.raw`(?:[QH][1-4]|FY\d{2,4})\b`;
  const LD_MONTH = String.raw`(?:Jan|January|Feb|February|Mar|March|Apr|April|May|Jun|June|Jul|July|Aug|August|Sep|Sept|September|Oct|October|Nov|November|Dec|December)\b\.?`;
  const LD_DAY = String.raw`(?:Mon|Monday|Tue|Tues|Tuesday|Wed|Wednesday|Thu|Thur|Thurs|Thursday|Fri|Friday|Sat|Saturday|Sun|Sunday)\b\.?`;
  const LD_EN = String.raw`(?:–|-{2,})`;
  const LD_ANY = String.raw`(?:[—–]|-{2,})`;
  const LD_PHONE = /(?<![\d–—-])(\d{3})[–—](\d{3})[–—](\d{4})(?![\d–—-])/g;
  const LD_LOCAL_PHONE = /(?<![\d–—.,$-])(\d{3})[–—](\d{4})(?![\d–—%-]|[.,]\d)/g;
  const LD_SHORT_YEAR = /(?<!\d)((?:19|20)(\d\d))–(\d\d)(?![\d%]|[,.]\d)/g;
  const LD_RANGES = [
    new RegExp(`(${LD_NUM})${LD_EN}(?=${LD_NEXT_AMOUNT}|${LD_MONTH})`, "g"),
    new RegExp(`(\\d[\\d,.]*\\s?%)${LD_EN}(?=\\d[\\d,.]*\\s?%)`, "g"),
    new RegExp(`(#\\d+)${LD_ANY}(?=#\\d)`, "g"),
    new RegExp(`(${LD_PRICE})—(?=${LD_CUR}\\d)`, "g"),
    /(\d[\d,.]*\s?%)—(?=\d[\d,.]*\s?%)/g,
    /(?<![\d.,%$])(?!(?:19|20)\d\d—)(\d[\d,.]*)—(?=\d[\d,.]*(?![\d,.%]|\s?%))/g,
    /(?<![\d.,%$])(\d[\d,.]*([A-Za-z]{1,3}))—(?=\d[\d,.]*\2\b)/g,
    new RegExp(`(${LD_PRICE})[ \\t]+–[ \\t]+(?=${LD_CUR}\\d)`, "g"),
    new RegExp(`\\b(${LD_PERIOD})${LD_ANY}(?=${LD_PERIOD})`, "g"),
    new RegExp(`\\b(${LD_MONTH})${LD_ANY}(?=${LD_MONTH})`, "g"),
    new RegExp(`\\b(${LD_DAY})${LD_ANY}(?=${LD_DAY})`, "g"),
  ];
  const LD_MINUS = new RegExp(
    String.raw`(^|[(:=][ \t]?|\b(?:to|by|from|of|at|is|was|were|are|hit|reached|minus|down)[ \t])[—–](?=${LD_CUR}?\d)`,
    "gim"
  );
  const LD_SWAP = "\u0000";
  const LD_SIGN_OFF = /^([ \t]*)(?:[—–]|-{2,})[ \t]*([A-Z][\w'.-]*(?:[ \t]+[A-Z][\w'.-]*){0,2})[ \t]*$/gm;
  function stripDashesLive(text) {
    if (!text) return text;
    let out = text
      .replace(/\u0000/g, "")
      .replace(LD_SIGN_OFF, "$1$2")
      .replace(LD_PHONE, "$1-$2-$3")
      .replace(LD_LOCAL_PHONE, "$1-$2")
      .replace(LD_SHORT_YEAR, (m, year, yy, next) => ((Number(yy) + 1) % 100 === Number(next) ? `${year}-${next}` : m));
    for (const re of LD_RANGES) out = out.replace(re, "$1 to ");
    return out
      .replace(/^([ \t]*)[—–][ \t]+/gm, "$1• ")
      .replace(LD_MINUS, "$1-")
      .replace(/\s*-{2,}\s*/g, `${LD_SWAP}, `)
      .replace(/\s*[—–]\s*/g, `${LD_SWAP}, `)
      .replace(new RegExp(`([.!?])\\s*${LD_SWAP},\\s*`, "g"), "$1 ")
      .replace(new RegExp(`,\\s*${LD_SWAP},\\s*`, "g"), ", ")
      .replace(new RegExp(`${LD_SWAP},\\s*([.!?,])`, "g"), "$1")
      .replace(new RegExp(LD_SWAP, "g"), "")
      .replace(/[ \t]{2,}/g, " ");
  }


  // Honest staged progress: cycles the REAL phases while the model works, so the wait reads as active work,
  // not a frozen screen (founder 2026-08-09 — the fix for "it takes a long time" without touching quality).
  // Returns stop(). Shared by the streaming and the request paths.
  function startProgress(el, phases) {
    // A dead panel starts nothing: its first paint would wipe the update notice (supervisor round 23).
    if (stale) return () => {};
    let i = 0;
    const paint = () => {
      el.innerHTML = `<p class="sc-muted sc-prog">${esc(phases[i % phases.length])}</p>`;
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

  // One run at a time. runTool is async (it awaits getToken before doing anything) and the Run button is never
  // disabled, so a rep double-clicking a slow tool — the exact reflex on a "takes a long time" button — would
  // spawn two Ports, two concurrent LLM streams racing on #sc-out, AND double the metered AI spend (the same
  // wasted-spend class as Finding 1.1). Latch BEFORE the first await; a flag set after an await still lets both
  // clicks pass the check. Every terminal path calls release().
  let toolBusy = false;
  async function runTool(tool, inputValue) {
    if (!alive()) return;
    if (toolBusy) return;
    toolBusy = true;
    const release = () => {
      toolBusy = false;
    };
    const out = root.getElementById("sc-out");
    const token = typeof getToken === "function" ? await getToken() : null;
    if (!token && extensionGone()) {
      release();
      return goStale();
    }
    if (!token) {
      // Signed-out state: an explicit Sign-in button (not just text) so the rep can (re)connect if the connect
      // tab was closed or the handoff failed — the auto-open below covers the happy path, the button the retry.
      // The one-line explanation names what sign-in is for (transparency for a conversation-reading tool).
      // Nothing opens by itself any more (founder report 2026-12-24: being switched to another tab mid-work); the
      // button opens a small window that closes itself once signed in, and what was typed stays in the panel.
      out.innerHTML =
        `<p class="sc-muted">Sign in with your account to coach the conversation on this page. What you typed stays here; press ${esc(tool.label)} again once you are signed in.</p>` +
        `<button class="sc-run" id="sc-signin">${esc(SIGN_IN_LABEL)}</button>`;
      out.dataset.signedOut = "1";
      const signinBtn = root.getElementById("sc-signin");
      if (signinBtn) signinBtn.addEventListener("click", openConnect);
      release();
      return;
    }
    // Capture for this run (no manual Capture button): if the rep HIGHLIGHTED text, coach exactly that (the
    // manual escape hatch); otherwise refresh the PAGE read so the tool acts on the CURRENT conversation. Skip
    // entirely when the rep uploaded a file, so we don't clobber their upload.
    if (!capturedFromUpload) {
      if (selectionAtMousedown) setSelection(selectionAtMousedown, null);
      else captureConversation();
    }
    if (!currentSelection.trim()) {
      out.innerHTML = `<p class="sc-muted">Couldn't read the conversation on this page. Highlight the thread, or use “Upload conversation”.</p>`;
      release();
      return;
    }
    // Held: an earlier press on this conversation may still be running and would be paid for again (sweep 2026-12-26).
    // Checked once the page is read, since the hold is keyed on the conversation sent (review round 48).
    if (heldFor(tool)) {
      paintHold(tool);
      setHoldLine(tool, heldLine(tool, heldFor(tool)), true);
      release();
      return;
    }
    setHoldLine(tool, "");
    // Suggested Response streams the reply as it forms (perceived-speed fix). Other tools use the request path.
    // Both show the staged progress state. If streaming isn't available or fails, we fall back to the request
    // path — so this can never break the working flow.
    if (tool.key === "suggested" && chrome.runtime && typeof chrome.runtime.connect === "function") {
      runToolStreaming(tool, inputValue, out, release);
      return;
    }
    runToolRequest(tool, inputValue, out, release);
  }

  // Streaming path (Suggested Response): open a Port to the worker, show progress until the first token, then
  // render the reply as it forms. On done → final split render; on error/empty/disconnect → fall back to the
  // proven request path (which renders the real error honestly). settled guards against double-handling.
  function runToolStreaming(tool, inputValue, out, onDone) {
    const stopProgress = startProgress(out, ["Reading the conversation…", "Drafting your response…"]);
    let port;
    try {
      port = chrome.runtime.connect({ name: "sales-suggest-stream" });
    } catch {
      stopProgress();
      runToolRequest(tool, inputValue, out, onDone);
      return;
    }
    let acc = "";
    let started = false;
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
      const data = { reply: reply || replyBeforeMarker(acc), reasoning: reasoning || "" };
      out.innerHTML = renderResult(tool.key, data);
      ranWith(tool, inputValue);
      wireCopy(out, copyTextFor(tool.key, data));
      if (onDone) onDone(); // terminal success → release the run latch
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
        // Hand the latch to the request path — it releases when IT settles, so the latch stays held across the
        // whole stream→fallback→request chain (never released early, so a mid-fallback re-click still can't race).
        runToolRequest(tool, inputValue, out, onDone); // proven path renders the result or the real error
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
        if (!started) started = true;
        acc += m.text || "";
        const shown = stripDashesLive(replyBeforeMarker(acc));
        if (shown) {
          stopProgress();
          out.innerHTML =
            `<div class="sc-rhead"><span class="sc-h">Suggested response</span></div>` +
            `<p class="sc-rev">${esc(shown)}<span class="sc-caret">▍</span></p>`;
        }
      } else if (m.type === "done") {
        finishWith(m.reply, m.reasoning);
      } else if (m.type === "error") {
        // Empty/failed stream → let the non-stream path surface the real cause (status, quota, session).
        fallback();
      }
    });
    const start = { type: "start", endpoint: tool.endpoint, conversation: currentSelection };
    if (tool.input && inputValue) start[tool.input.key] = inputValue;
    if (lastSpeaker) start.lastSpeaker = lastSpeaker;
    try {
      port.postMessage(start);
    } catch {
      fallback(true);
    }
  }

  // Request path (all other tools + the streaming fallback): single request/response with the staged progress
  // state. This is the proven flow — the streaming path degrades to it on any failure.
  async function runToolRequest(tool, inputValue, out, onDone) {
    // try/finally guarantees the run latch releases on EVERY exit (network catch, 402/401/non-2xx, success),
    // so a failed request never wedges the panel into a permanent "busy" that ignores the next click.
    try {
      if (!alive()) return;
      const pressedAt = Date.now();
      const stopProgress = startProgress(
        out,
        tool.key === "suggested"
          ? ["Reading the conversation…", "Drafting your response…"]
          : ["Reading the conversation…", "Analyzing…"]
      );
      // The conversation this press sends: the hold it may leave is keyed on it (review round 48).
      const sentText = currentSelection;
      const msg = { type: "sales-tool", endpoint: tool.endpoint, conversation: sentText };
      if (tool.input && inputValue) msg[tool.input.key] = inputValue;
      if (lastSpeaker) msg.lastSpeaker = lastSpeaker;
      let resp;
      try {
        resp = await chrome.runtime.sendMessage(msg);
      } catch {
        stopProgress();
        // The extension can still read as present at the moment an update cuts the request: look again before saying
        // the connection failed, which would be untrue advice under the update notice.
        if (!extensionGone()) await new Promise((r) => setTimeout(r, STALE_SETTLE_MS));
        if (stale || extensionGone()) return goStale();
        // The worker may have sent it before the channel closed: held, never "couldn't reach" (sweep 2026-12-26).
        out.innerHTML = "";
        holdTool(tool, pressedAt, false, sentText);
        return;
      }
      stopProgress();
      if (stale) return;
      if (resp && resp.status === 402) {
        out.innerHTML = `<p class="sc-err">${esc(resp.data?.error || "Your plan doesn't include the Sales Coach extension.")}</p>`;
        return;
      }
      if (resp && resp.status === 401) {
        // Session expired AND the worker's silent refresh failed (it cleared the token). "Try again" wouldn't
        // help — the rep needs to re-authenticate, so say that and give the button, not a generic error.
        out.innerHTML =
          `<p class="sc-muted">Your sign-in has ended. Sign in again to keep coaching — what you typed stays here; press ${esc(tool.label)} again once you are signed in.</p>` +
          `<button class="sc-run" id="sc-signin">${esc(SIGN_IN_LABEL)}</button>`;
        out.dataset.signedOut = "1";
        const signinBtn = root.getElementById("sc-signin");
        if (signinBtn) signinBtn.addEventListener("click", openConnect);
        return;
      }
      // No answer, a 409 "still being worked on", a 5xx or 408 with no sentence, or a 2xx with no read in it: the run may
      // still be going and is held (sweep 2026-12-26). The worker's fetch failing can be a connection cut after the request
      // went out, so it is held too; a custom local-dev `apiBase` is still named, so a stopped dev server is self-evident.
      const busyRun = !!resp && resp.status === 409 && resp.data?.building === true;
      const status = resp ? resp.status : 0;
      if (!resp || status === 0 || busyRun || ((status >= 500 || status === 408) && !sentenceOf(resp.data)) || (status >= 200 && status < 300 && !answeredFor(tool.key, resp.data))) {
        out.innerHTML = "";
        holdTool(tool, pressedAt, busyRun, sentText, !busyRun && !!tool.claimed && (status === 504 || status === 408));
        if (resp && status === 0 && resp.data?.custom) {
          out.innerHTML = `<p class="sc-muted">A custom API address is set (${esc(resp.data.host || "the backend")}). Make sure that dev server is running, or clear the apiBase override.</p>`;
        }
        return;
      }
      if (!resp || resp.status < 200 || resp.status >= 300) {
        // Surface the REAL cause: our routes return { error } for handled failures; a framework 500/504 has no
        // such field, so show the status (+ any non-JSON body snippet) instead of a generic message, and log the
        // full response so DevTools has it. (§3.4 honesty — don't hide the failure behind "something went wrong".)
        // eslint-disable-next-line no-console
        console.error("[sales-coach] tool request failed:", tool.endpoint, "→ HTTP", resp?.status, resp?.data);
        const detail =
          sentenceOf(resp?.data) ||
          (resp?.data?._nonjson ? `HTTP ${resp?.status}: ${resp.data._nonjson}` : `HTTP ${resp?.status ?? "no response"}`);
        out.innerHTML = `<p class="sc-err">Request failed — ${esc(detail)}. Try again.</p>`;
        return;
      }
      out.innerHTML = renderResult(tool.key, resp.data);
      ranWith(tool, inputValue);
      wireCopy(out, copyTextFor(tool.key, resp.data));
    } finally {
      if (onDone) onDone();
    }
  }

  // Build the panel UI from SALES_TOOLS.
  const tools = Array.isArray(typeof SALES_TOOLS !== "undefined" ? SALES_TOOLS : null) ? SALES_TOOLS : [];
  const toolButtons = tools
    .map(
      (t, i) =>
        `<button class="sc-tool" data-i="${i}" title="${esc(t.desc)}">${esc(t.label)}</button>`
    )
    .join("");

  root.innerHTML = `
    <style>
      :host { all: initial; }
      .sc-card { font-family: system-ui, sans-serif; background:#0b0b0e; color:#e7e7ea; border:1px solid #2a2a30;
        border-radius:14px; box-shadow:0 10px 40px rgba(0,0,0,.5); overflow:hidden; }
      .sc-hd { display:flex; align-items:center; gap:6px; padding:10px 12px; border-bottom:1px solid #22222a; cursor:move; }
      .sc-title { font-weight:700; font-size:13px; flex:1; }
      .sc-x { cursor:pointer; color:#9a9aa2; background:none; border:none; font-size:16px; line-height:1; padding:0 4px; }
      .sc-x:hover { color:#fafafa; }
      .sc-hide { display:none !important; }
      .sc-bubble { position:fixed; top:16px; right:16px; width:44px; height:44px; border-radius:50%; background:#f59e0b;
        color:#09090b; border:none; font-weight:800; font-size:15px; cursor:pointer; box-shadow:0 6px 20px rgba(0,0,0,.5); }
      .sc-bubble:hover { background:#fbbf24; }
      .sc-body { padding:12px; max-height:70vh; overflow:auto; }
      .sc-row { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
      .sc-tool { cursor:pointer; font-size:12px; font-weight:600; color:#09090b; background:#f59e0b; border:none; border-radius:8px; padding:6px 9px; }
      .sc-tool:hover { background:#fbbf24; }
      .sc-tool:disabled, .sc-run:disabled, #sc-upload:disabled, #sc-restart:disabled { opacity:.45; cursor:not-allowed; }
      .sc-cap { cursor:pointer; font-size:12px; color:#e7e7ea; background:transparent; border:1px solid #3a3a42; border-radius:8px; padding:6px 9px; }
      .sc-selinfo { font-size:11px; color:#9a9aa2; margin:4px 0 8px; }
      textarea.sc-in { width:100%; box-sizing:border-box; min-height:64px; background:#141418; color:#e7e7ea; border:1px solid #2a2a30; border-radius:8px; padding:8px; font:inherit; font-size:12px; margin-bottom:6px; }
      .sc-run { cursor:pointer; font-size:12px; font-weight:600; color:#09090b; background:#f59e0b; border:none; border-radius:8px; padding:6px 10px; }
      .sc-out { font-size:12.5px; line-height:1.45; }
      .sc-out p { margin:6px 0; } .sc-out ul { margin:6px 0; padding-left:18px; }
      .sc-h { font-weight:700; font-size:11px; text-transform:uppercase; letter-spacing:.04em; color:#f59e0b; margin-top:10px; }
      .sc-rhead { display:flex; align-items:center; justify-content:space-between; margin-top:10px; }
      .sc-rhead .sc-h { margin-top:0; }
      .sc-copy { font-size:10px; font-weight:600; color:#a1a1aa; background:transparent; border:1px solid #2a2a30; border-radius:6px; padding:2px 8px; cursor:pointer; }
      .sc-copy:hover { color:#fafafa; border-color:#3a3a42; }
      .sc-q { font-style:italic; color:#c9c9cf; border-left:2px solid #3a3a42; padding-left:8px; }
      .sc-rev { background:#141418; border:1px solid #2a2a30; border-radius:8px; padding:8px; white-space:pre-wrap; }
      .sc-muted { color:#9a9aa2; } .sc-err { color:#fca5a5; } .sc-moot { opacity:.45; }
      .sc-prog::after { content:""; animation:sc-dots 1.4s steps(4,end) infinite; }
      @keyframes sc-dots { 0%{content:"";} 25%{content:".";} 50%{content:"..";} 75%{content:"...";} 100%{content:"";} }
      .sc-caret { color:#f59e0b; animation:sc-blink 1s step-start infinite; }
      @keyframes sc-blink { 50% { opacity:0; } }
      @media (prefers-reduced-motion: reduce) { .sc-prog::after, .sc-caret { animation:none; } }
    </style>
    <div class="sc-card" id="sc-panel">
      <div class="sc-hd" id="sc-hd">
        <span class="sc-title">Sales Coach</span>
        <button class="sc-x" id="sc-restart" title="Restart — re-check your sign-in &amp; reload the panel (no need to close it)">↻</button>
        <button class="sc-x" id="sc-min" title="Minimize">–</button>
        <button class="sc-x" id="sc-close" title="Close">✕</button>
      </div>
      <div class="sc-body">
        <div class="sc-row">
          <button class="sc-cap" id="sc-upload" title="Upload a PDF/DOCX/TXT export of the conversation">Upload conversation</button>
          <input type="file" id="sc-file" accept=".pdf,.txt,.docx,.md" style="display:none" />
        </div>
        <div class="sc-selinfo" id="sc-selinfo">Reading the conversation…</div>
        <div class="sc-row" id="sc-tools">${toolButtons}</div>
        <div id="sc-inputwrap"></div>
        <div id="sc-holds"></div>
        <div class="sc-out" id="sc-out"></div>
      </div>
    </div>
    <button class="sc-bubble sc-hide" id="sc-bubble" title="Open Sales Coach">S</button>`;

  root.getElementById("sc-close").addEventListener("click", () => host.remove());

  // Restart / refresh (founder 2026-08-13): after a re-login you shouldn't have to CLOSE and REOPEN the panel.
  // This re-reads your session in place (getToken re-reads chrome.storage.local, so a fresh sign-in is picked up),
  // re-scans the conversation on the page, and returns the panel to a clean ready state. Kept in-place (no
  // executeScript re-inject) because host_permissions only covers elostate.com — a re-inject on the rep's CRM/
  // email tab would depend on activeTab surviving a message-triggered call, which isn't reliable.
  root.getElementById("sc-restart").addEventListener("click", async () => {
    if (!alive()) return;
    const out = root.getElementById("sc-out");
    // A tool is mid-run (audit finding): restarting now would race the live stream on #sc-out and show a false
    // "pick a tool" while the run's toolBusy latch is still set (the next click would be silently ignored). Don't
    // reset while a run is in flight — tell the rep to wait; the run clears the latch when it settles.
    if (toolBusy) {
      if (out) out.innerHTML = `<p class="sc-muted">A tool is still running — let it finish, then hit ↻ again.</p>`;
      return;
    }
    if (out) out.innerHTML = `<p class="sc-muted sc-prog">Refreshing</p>`;
    const token = typeof getToken === "function" ? await getToken() : null;
    if (!token && extensionGone()) return goStale();
    if (!token) {
      if (out) {
        out.innerHTML =
          `<p class="sc-muted">You're signed out. Sign in in the small window that opens; it closes itself and this panel picks it up — no need to close the panel.</p>` +
          `<button class="sc-run" id="sc-signin-refresh">${esc(SIGN_IN_LABEL)}</button>`;
        out.dataset.signedOut = "1";
        const b = root.getElementById("sc-signin-refresh");
        if (b) b.addEventListener("click", openConnect);
      }
      return;
    }
    // Signed in → clear the last result, re-scan the page, and show the ready state.
    if (out) out.innerHTML = `<p class="sc-muted">Refreshed ✓ — pick a tool.</p>`;
    const info = root.getElementById("sc-selinfo");
    if (info) info.textContent = "Reading the conversation…";
    try { captureConversation(); } catch { /* capture is best-effort; a tool run re-captures anyway */ }
  });

  // ── Minimize / restore + drag (ported from the C.A.R.E panel; parity, founder 2026-08-09) ────────────────
  // Minimize collapses the card to a small bubble the rep can click to restore — so the panel gets out of the
  // way without losing it (close is a full unmount). Drag by the header repositions the panel so it never traps
  // the conversation underneath it. The C.A.R.E client has both; the sales fork had dropped them.
  const scPanel = root.getElementById("sc-panel");
  const scBubble = root.getElementById("sc-bubble");
  root.getElementById("sc-min").addEventListener("click", (e) => {
    e.stopPropagation(); // don't let the header's drag-mousedown treat this as a drag start
    scPanel.classList.add("sc-hide");
    scBubble.classList.remove("sc-hide");
  });
  scBubble.addEventListener("click", () => {
    scBubble.classList.add("sc-hide");
    scPanel.classList.remove("sc-hide");
  });
  (() => {
    const hd = root.getElementById("sc-hd");
    let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false;
    hd.addEventListener("mousedown", (e) => {
      if (e.target.closest(".sc-x")) return; // clicks on the min/close buttons are not a drag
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
      // Clamp so at least a header's-worth stays on-screen (the drag handle + min/close), always recoverable.
      const KEEP = 44;
      const maxLeft = Math.max(0, window.innerWidth - KEEP);
      const maxTop = Math.max(0, window.innerHeight - KEEP);
      host.style.left = Math.min(maxLeft, Math.max(0, ox + (e.clientX - sx))) + "px";
      host.style.top = Math.min(maxTop, Math.max(0, oy + (e.clientY - sy))) + "px";
    });
    window.addEventListener("mouseup", () => { dragging = false; });
  })();
  // Upload conversation: a hidden file input opened by the button; the change handler does the extract round-trip.
  root.getElementById("sc-upload").addEventListener("click", () => root.getElementById("sc-file").click());
  root.getElementById("sc-file").addEventListener("change", handleUpload);
  // Snapshot the rep's PAGE selection the instant they press ANY panel button (mousedown fires before the click
  // clears the page selection), so a tool can coach exactly what they highlighted (the manual escape hatch).
  root.addEventListener(
    "mousedown",
    () => {
      try {
        const s = (window.getSelection ? window.getSelection().toString() : "") || "";
        selectionAtMousedown = s.trim().length >= 20 ? s : "";
      } catch {
        selectionAtMousedown = "";
      }
    },
    true
  );

  // ── A run whose answer was lost stays held (sweep 2026-12-26) ─────────────────────────────────────────────
  // No tool saves its answer. A press that got no answer, a 2xx cut off, a 5xx or 408 with no sentence of its own, or
  // the server's 409 "still being worked on" may still be running there, and pressing again paid the model twice. That
  // tool's Run now stays held with a plain line until the route's maxDuration (60 s on both tool routes) plus 15 s from
  // the press, then frees with one sentence. Held in the extension's own storage, so closing and opening the panel
  // inside that window keeps it held. Nothing typed is touched.
  // A 504 or 408 on a tool whose route takes a run claim (`claimed` in config.js) is different (review round 48): the
  // platform stopped the function at its maxDuration, so it never let go of its claim, and the server answers the next
  // press "still being worked on" until the claim goes stale, 60 s after that. Held until the press plus 60 + 60 + 15 s,
  // with the web's stoppedRunLine sentence (src/lib/http/lostAnswer.ts).
  // The server's claim is keyed on the conversation sent, so a hold is too (review round 48): a lost Prospect Intel on
  // one thread no longer holds it on another. Held as "<tool>|<key of the conversation>"; a hold stored by an earlier
  // version under the bare tool key still reads, and holds that tool on every thread until its time passes.
  const HOLDS_KEY = "salesToolHolds";
  const RUN_HOLD_MS = (60 + 15) * 1000;
  const STOPPED_HOLD_MS = (60 + 60 + 15) * 1000;
  // holdKey → { until, busy, stopped }: busy when the server said a run is already going, stopped when the platform
  // stopped the run (a 504 or 408 on a claimed route).
  const toolHolds = {};
  const holdTimers = {};
  // A short key for the exact text sent, never the text itself: two FNV-1a hashes and the length. A collision only
  // holds one tool on one more thread.
  function threadKey(text) {
    const str = String(text || "");
    let a = 0x811c9dc5;
    let b = 0x9747b28c;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = Math.imul(b ^ c, 2246822519);
    }
    return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0") + "." + str.length;
  }
  const holdKeyFor = (tool, text) => tool.key + "|" + threadKey(text);
  const toolOfHoldKey = (key) => tools.find((t) => t.key === String(key).split("|")[0]);
  const liveHold = (h) => (h && typeof h.until === "number" && h.until > Date.now() ? h : null);
  // The hold on this tool for the conversation read now (or an earlier version's hold on every thread).
  function heldFor(tool, text = currentSelection) {
    const mine = liveHold(toolHolds[holdKeyFor(tool, text)]);
    const every = liveHold(toolHolds[tool.key]);
    if (mine && every) return mine.until >= every.until ? mine : every;
    return mine || every;
  }
  // What the toolbar shows: held only while the page is still the one that conversation was read on, so a rep who has
  // moved to another thread can press, and the press reads that thread before it checks.
  function shownHold(tool) {
    if (!capturedFromUpload && selectionPage !== pageKey()) return null;
    return heldFor(tool);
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
  // line that says the tool is held, so moving to another thread can take it away.
  function setHoldLine(tool, text, held) {
    const box = root.getElementById("sc-holds");
    if (!box) return;
    let line = box.querySelector(`[data-hold="${tool.key}"]`);
    if (!text) {
      if (line) line.remove();
      return;
    }
    if (!line) {
      line = document.createElement("p");
      line.className = "sc-muted";
      line.setAttribute("role", "status");
      line.dataset.hold = tool.key;
      box.append(line);
    }
    line.textContent = text;
    if (held) line.dataset.held = "1";
    else delete line.dataset.held;
  }
  // The tool's own Run: its toolbar button for a tool that runs straight away, the box's Run for one that takes text.
  // A held tool that takes text still opens its box, so what was typed can be read.
  function paintHold(tool) {
    if (stale) return;
    const held = !!shownHold(tool);
    const btn = root.querySelector(`.sc-tool[data-i="${tools.indexOf(tool)}"]`);
    if (btn && !tool.input) btn.disabled = held;
    const wrap = root.getElementById("sc-inputwrap");
    const run = root.getElementById("sc-run");
    if (run && wrap && wrap.dataset.tool === tool.key) run.disabled = held;
  }
  // Every tool against the conversation read now and the page shown now: a held line from another thread goes.
  let paintedPage = "";
  function paintHolds() {
    if (stale) return;
    paintedPage = pageKey();
    for (const tool of tools) {
      const h = shownHold(tool);
      paintHold(tool);
      if (h) setHoldLine(tool, heldLine(tool, h), true);
      else {
        const box = root.getElementById("sc-holds");
        const line = box && box.querySelector(`[data-hold="${tool.key}"]`);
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
      const shown = (capturedFromUpload || selectionPage === pageKey()) && (key === tool.key || key === holdKeyFor(tool, currentSelection));
      delete toolHolds[key];
      void storeHold(key, null, h);
      paintHold(tool);
      if (stale || !shown) return;
      const next = shownHold(tool);
      setHoldLine(tool, next ? heldLine(tool, next) : freedLine(tool), !!next);
    }, Math.max(0, h.until - Date.now()));
  }
  // `text` is the conversation the press sent; `stopped` is a 504 or 408 on a claimed route (review round 48).
  function holdTool(tool, pressedAt, busy, text, stopped) {
    const key = holdKeyFor(tool, text);
    const h = stopped
      ? { until: pressedAt + STOPPED_HOLD_MS, busy: false, stopped: true }
      : { until: pressedAt + RUN_HOLD_MS, busy: !!busy };
    toolHolds[key] = h;
    void storeHold(key, h);
    paintHold(tool);
    if (shownHold(tool) === h) setHoldLine(tool, heldLine(tool, h), true);
    scheduleFree(key);
  }
  // The route's own sentence when it wrote one; the worker's "network" is a word, not a sentence.
  function sentenceOf(data) {
    const said = data && typeof data.error === "string" ? data.error.trim() : "";
    return said && said !== "network" ? said : "";
  }
  // A 2xx that carries the tool's answer. Anything else is a body cut off on the way.
  function answeredFor(toolKey, data) {
    if (!data || typeof data !== "object" || data._nonjson !== undefined) return false;
    if (toolKey === "dissect") return !!data.dissect && typeof data.dissect === "object";
    if (toolKey === "suggested") return typeof data.reply === "string";
    return Object.keys(data).length > 0;
  }
  holdsReady = true;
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
      paintHolds();
      if (pruned) await chrome.storage.local.set({ [HOLDS_KEY]: all });
    } catch {
      /* storage unavailable */
    }
  })();

  // Tool buttons: input-bearing tools (coach draft, formulate intent) reveal a textarea + Run; the others run
  // straight on the captured conversation.
  root.querySelectorAll(".sc-tool").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!alive()) return;
      const tool = tools[Number(btn.dataset.i)];
      const wrap = root.getElementById("sc-inputwrap");
      if (tool.input) {
        // The same tool again: its box is already there with what was typed, so it is left alone.
        if (wrap.dataset.tool === tool.key && root.getElementById("sc-inval")) {
          root.getElementById("sc-inval").focus();
          return;
        }
        wrap.innerHTML = `
          <textarea class="sc-in" id="sc-inval" maxlength="${Number(tool.input.max) || 8000}"
            placeholder="${esc(tool.input.placeholder || "")}"></textarea>
          <button class="sc-run" id="sc-run">${esc(tool.label)}</button>`;
        wrap.dataset.tool = tool.key;
        const inval = root.getElementById("sc-inval");
        if (inval) {
          // What was typed for this tool before (switching tools used to wipe it).
          inval.value = toolInputs[tool.key] || "";
          inval.addEventListener("input", () => {
            if (!alive()) return;
            toolInputs[tool.key] = inval.value;
            saveDrafts(tool.key);
          });
          inval.focus(); // auto-focus so the rep types immediately, no extra click (C.A.R.E parity)
          // Opened signed out: text kept from earlier is held back until a sign-in proves it is the same person, so
          // the box looks empty. Said, so nobody thinks it was lost (supervisor round 21).
          if (restorePending) {
            void readStore().then((store) => {
              const kept = store.pages[pageKey()] && store.pages[pageKey()].tools && store.pages[pageKey()].tools[tool.key];
              if (!restorePending || !kept || wrap.dataset.tool !== tool.key || root.getElementById("sc-keptnote")) return;
              const note = document.createElement("p");
              note.className = "sc-selinfo";
              note.id = "sc-keptnote";
              note.textContent = "Text kept from earlier on this page comes back after you sign in. Typing here now replaces it.";
              inval.insertAdjacentElement("afterend", note);
            });
          }
        }
        root.getElementById("sc-run").addEventListener("click", () => {
          // A REQUIRED-input tool must not fire on empty (the server would 400 on the missing field → confusing
          // "something went wrong") — refocus instead. An OPTIONAL input (Suggested Response's guidance) IS
          // allowed empty: a blank Run means "draft from the conversation", which the server handles.
          const ta = root.getElementById("sc-inval");
          const v = ((ta && ta.value) || "").trim();
          if (!v && !tool.input.optional) { if (ta) ta.focus(); return; }
          runTool(tool, v);
        });
        paintHold(tool);
      } else {
        // The box steps aside; its text stays kept for when that tool is opened again.
        wrap.innerHTML = "";
        delete wrap.dataset.tool;
        runTool(tool);
      }
    });
  });

  // Signed in again while the panel is open (the small window handed it over): the sign-in line says so, nothing else
  // on the panel changes.
  // One listener per page, however many times the panel is opened and closed (cross-exam round 18).
  const onStorage = (changes, area) => {
    if (area === "local" && changes[DRAFTS_KEY]) mirrorFrom(changes[DRAFTS_KEY].newValue);
    if (area !== "local" || !changes.salesCoachToken || !changes.salesCoachToken.newValue) return;
    if (!host.isConnected) return;
    signInsHeard += 1;
    // Signed in: the note about held-back text has done its job, whoever signed in.
    const keptNote = root.getElementById("sc-keptnote");
    if (keptNote) keptNote.remove();
    const sub = tokenSub(changes.salesCoachToken.newValue);
    const out = root.getElementById("sc-out");
    if (draftOwner && sub !== draftOwner && restorePending) {
      // Opened signed out, so the last person's kept text was never put on the panel: everything here was typed (or
      // dropped in) by the person who just signed in, and stays (cross-exam round 20). Only the last person's kept
      // text leaves storage; what is on the panel is kept again under the new owner.
      ownerGen += 1;
      restorePending = false;
      draftOwner = sub;
      saving = saving.then(() => chrome.storage.local.remove(DRAFTS_KEY)).catch(() => {});
      for (const k of Object.keys(toolInputs)) saveDrafts(k);
      if (out && out.dataset.signedOut === "1") {
        delete out.dataset.signedOut;
        out.innerHTML = `<p class="sc-muted">You're signed in — pick the tool again; what you typed is still here.</p>`;
      }
      return;
    }
    if (draftOwner && sub !== draftOwner) {
      // A different person signed in on this browser: the last person's typed text and results leave the panel and
      // storage.
      for (const k of Object.keys(toolInputs)) delete toolInputs[k];
      // Queued behind any save still in flight (cross-exam round 19), so that save cannot write the words back after.
      ownerGen += 1;
      restorePending = false;
      saving = saving.then(() => chrome.storage.local.remove(DRAFTS_KEY)).catch(() => {});
      const box = root.getElementById("sc-inval");
      if (box) box.value = "";
      // A file the last person uploaded, and the line about it, leave too; the page is read again in its place.
      pendingUpload = null;
      const info = root.getElementById("sc-selinfo");
      if (info) info.textContent = "";
      if (capturedFromUpload) captureConversation();
      if (out) {
        delete out.dataset.signedOut;
        out.innerHTML = `<p class="sc-muted">Signed in. Pick a tool to start.</p>`;
      }
      draftOwner = sub;
      return;
    }
    if (sub) draftOwner = sub;
    if (restorePending) {
      restorePending = false;
      const gen = ownerGen;
      void readStore().then((store) => {
        if (gen !== ownerGen || (store.owner && store.owner !== sub)) return;
        restoreKept(store);
        const box = root.getElementById("sc-inval");
        const wrap = root.getElementById("sc-inputwrap");
        const key = wrap && wrap.dataset.tool;
        if (box && key && !box.value && typeof toolInputs[key] === "string") box.value = toolInputs[key];
      });
    }
    if (out && out.dataset.signedOut === "1") {
      delete out.dataset.signedOut;
      out.innerHTML = `<p class="sc-muted">You're signed in again — pick the tool again; what you typed is still here.</p>`;
    }
  };
  if (window.__salesStorageListener) {
    try { chrome.storage.onChanged.removeListener(window.__salesStorageListener); } catch { /* already gone */ }
  }
  window.__salesStorageListener = onStorage;
  chrome.storage.onChanged.addListener(onStorage);

  // Noticed within a moment even when nothing is pressed, so the rep is told before typing more into a dead panel.
  // The same watch notices the page moving to another address (another thread in Gmail or a CRM), so a hold left on the
  // last thread stops holding the toolbar there (review round 48).
  const staleWatch = setInterval(() => {
    if (!host.isConnected) return clearInterval(staleWatch);
    if (!alive()) return clearInterval(staleWatch);
    if (pageKey() !== paintedPage) paintHolds();
  }, 1500);

  // Auto-capture once on open (best-effort; the rep can re-capture after selecting).
  void draftsLoaded;
  void holdsLoaded;
  captureConversation();
})();
