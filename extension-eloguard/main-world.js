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
  var post = (type, extra = {}) => window.postMessage({ source: TAG, type, ...extra }, "*");
  var tellClip = (reasons) => post("clipboard-replaced", { reasons });
  var clip = navigator.clipboard;
  if (clip?.writeText) {
    const orig = clip.writeText.bind(clip);
    clip.writeText = (text) => {
      const v = classifyClipboard(text);
      if (v.action === "replace") {
        tellClip(v.reasons);
        return orig(CLIPBOARD_REPLACEMENT);
      }
      return orig(text);
    };
  }
  if (clip?.write) {
    const orig = clip.write.bind(clip);
    clip.write = async (items) => {
      for (const item of items) {
        if (item.types.includes("text/plain")) {
          const text = await (await item.getType("text/plain")).text();
          const v = classifyClipboard(text);
          if (v.action === "replace") {
            tellClip(v.reasons);
            return orig([new ClipboardItem({ "text/plain": new Blob([CLIPBOARD_REPLACEMENT], { type: "text/plain" }) })]);
          }
        }
      }
      return orig(items);
    };
  }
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
  var seq = 0;
  function askPolicy(question) {
    const id = `${Date.now()}-${++seq}`;
    return new Promise((resolve) => {
      const onReply = (e) => {
        if (e.source !== window || e.data?.source !== TAG || e.data.type !== "policy-reply" || e.data.id !== id) return;
        window.removeEventListener("message", onReply);
        resolve(e.data.allow === true);
      };
      window.addEventListener("message", onReply);
      post("policy-ask", { id, question });
      setTimeout(() => {
        window.removeEventListener("message", onReply);
        resolve(false);
      }, 1500);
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
  var origAdd = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function(type, ...rest) {
    if (type === "beforeunload" && this === window) post("behaviour", { unloadTrap: true });
    return origAdd.call(this, type, ...rest);
  };
})();
