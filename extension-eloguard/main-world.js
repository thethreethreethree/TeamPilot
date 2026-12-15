"use strict";
(() => {
  // src/lib/clickfix.ts
  var COMMAND_PATTERNS = [
    [/\b(powershell|pwsh)(\.exe)?\b/i, "PowerShell"],
    [/\bcmd(\.exe)?\s+\/[ck]\b/i, "cmd /c"],
    [/\bmshta(\.exe)?\b/i, "mshta"],
    [/\b(iex|invoke-expression|invoke-webrequest|iwr|irm|invoke-restmethod)\b/i, "PowerShell download-and-run"],
    [/\bdownloadstring\b|\bnet\.webclient\b/i, "WebClient download"],
    [/\s-e(nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{24,}/i, "encoded command"],
    [/\b(rundll32|regsvr32|certutil|bitsadmin|wscript|cscript|forfiles|conhost)(\.exe)?\b/i, "Windows LOLBin"],
    [/\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i, "curl | sh"],
    [/\bbase64\s+(-d|--decode)\b[^\n|]*\|\s*(ba|z)?sh\b/i, "base64 | sh"],
    [/\bosascript\b|\bdo shell script\b/i, "AppleScript"],
    [/\bstart-process\b|\bnew-object\b/i, "PowerShell object"]
  ];
  function classifyClipboard(text) {
    const reasons = COMMAND_PATTERNS.filter(([re]) => re.test(text)).map(([, why]) => why);
    return { action: reasons.length ? "replace" : "allow", reasons };
  }
  var CLIPBOARD_REPLACEMENT = "STOP: Eloguard removed a command this web page put on your clipboard. No real website asks you to paste anything into Run, PowerShell or Terminal. Close the page and tell the manager.";

  // src/extension/main-world.ts
  var TAG = "frendz-guard";
  var origAdd = EventTarget.prototype.addEventListener;
  var origRemove = EventTarget.prototype.removeEventListener;
  var port = null;
  var outbox = [];
  var waiting = [];
  var onHandshake = (e) => {
    if (port || e.source !== window || e.data?.source !== TAG || e.data.type !== "guard-port" || e.ports.length !== 1) return;
    port = e.ports[0];
    origRemove.call(window, "message", onHandshake);
    port.start();
    for (const m of outbox.splice(0)) port.postMessage(m);
    for (const w of waiting.splice(0)) w(port);
  };
  origAdd.call(window, "message", onHandshake);
  var post = (type, extra = {}) => {
    const m = { type, ...extra };
    if (port) port.postMessage(m);
    else outbox.push(m);
  };
  var tellClip = (reasons) => post("clipboard-replaced", { reasons });
  var CP = typeof Clipboard !== "undefined" ? Clipboard.prototype : null;
  if (CP?.writeText) {
    const orig = CP.writeText;
    CP.writeText = function(text) {
      const v = classifyClipboard(String(text));
      if (v.action === "replace") {
        tellClip(v.reasons);
        return orig.call(this, CLIPBOARD_REPLACEMENT);
      }
      return orig.call(this, text);
    };
  }
  if (CP?.write) {
    const orig = CP.write;
    CP.write = async function(items) {
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          const v = classifyClipboard(text);
          if (v.action === "replace") {
            tellClip(v.reasons);
            return orig.call(this, [new ClipboardItem({ "text/plain": new Blob([CLIPBOARD_REPLACEMENT], { type: "text/plain" }) })]);
          }
        }
      }
      return orig.call(this, items);
    };
  }
  var origExec = Document.prototype.execCommand;
  Document.prototype.execCommand = function(cmd, ...rest) {
    if (/^(copy|cut)$/i.test(String(cmd))) {
      const a = this.activeElement;
      const sel = a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement ? (a.value ?? "").slice(a.selectionStart ?? 0, a.selectionEnd ?? 0) : String(this.getSelection?.() ?? "");
      const v = classifyClipboard(sel);
      if (v.action === "replace") {
        tellClip(v.reasons);
        const swap = (e) => {
          const ce = e;
          if (ce.clipboardData) {
            origSetData.call(ce.clipboardData, "text/plain", CLIPBOARD_REPLACEMENT);
            ce.preventDefault();
          }
        };
        origAdd.call(this, "copy", swap, { capture: true, once: true });
        origAdd.call(this, "cut", swap, { capture: true, once: true });
        try {
          return origExec.call(this, cmd, ...rest);
        } finally {
          origRemove.call(this, "copy", swap, { capture: true });
          origRemove.call(this, "cut", swap, { capture: true });
        }
      }
    }
    return origExec.call(this, cmd, ...rest);
  };
  var origSetData = DataTransfer.prototype.setData;
  DataTransfer.prototype.setData = function(format, data) {
    if (/^text(\/plain)?$/i.test(format)) {
      const v = classifyClipboard(data);
      if (v.action === "replace") {
        tellClip(v.reasons);
        return origSetData.call(this, format, CLIPBOARD_REPLACEMENT);
      }
    }
    return origSetData.call(this, format, data);
  };
  function askPolicy(question) {
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      let done = false;
      const finish = (allow, p) => {
        if (done) return;
        done = true;
        p?.removeEventListener("message", onReply);
        resolve(allow);
      };
      const onReply = (e) => {
        if (e.data?.type === "policy-reply" && e.data.id === id) finish(e.data.allow === true, e.target);
      };
      const ask = (p) => {
        p.addEventListener("message", onReply);
        p.postMessage({ type: "policy-ask", id, question });
      };
      if (port) ask(port);
      else waiting.push(ask);
      setTimeout(() => finish(false, port ?? void 0), 1500);
    });
  }
  if (typeof Notification !== "undefined" && Notification.requestPermission) {
    const orig = Notification.requestPermission.bind(Notification);
    Notification.requestPermission = (async (cb) => {
      if (Notification.permission === "granted") return orig(cb);
      const ok = await askPolicy("notifications");
      if (!ok) {
        post("notification-denied");
        cb?.("denied");
        return "denied";
      }
      return orig(cb);
    });
  }
  if (typeof PushManager !== "undefined") {
    const orig = PushManager.prototype.subscribe;
    PushManager.prototype.subscribe = async function(opts) {
      if (!await askPolicy("notifications")) {
        post("notification-denied");
        throw new DOMException("Blocked by Eloguard", "NotAllowedError");
      }
      return orig.call(this, opts);
    };
  }
  var origFs = Element.prototype.requestFullscreen;
  if (origFs) {
    Element.prototype.requestFullscreen = function(opts) {
      post("behaviour", { fullscreen: true });
      return origFs.call(this, opts);
    };
  }
  var stamps = [];
  for (const name of ["alert", "confirm", "prompt"]) {
    const orig = window[name].bind(window);
    window[name] = (...a) => {
      const now = Date.now();
      stamps.push(now);
      while (stamps.length && now - stamps[0] > 5e3) stamps.shift();
      if (stamps.length >= 3) {
        post("behaviour", { alertLoop: true });
        return name === "confirm" ? false : name === "prompt" ? null : void 0;
      }
      return orig(...a);
    };
  }
  EventTarget.prototype.addEventListener = function(type, ...rest) {
    if (type === "beforeunload" && this === window) post("behaviour", { unloadTrap: true });
    return origAdd.call(this, type, ...rest);
  };
})();
