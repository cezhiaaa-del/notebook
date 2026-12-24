/* call.js — 语音/视频通话：字幕、独立记录、摘要
 * 依赖：VOICE、TTS、VISION、CHAT_API
 */
(function () {
  "use strict";
  var CAP = (window.Capacitor && window.Capacitor.Plugins) || {};
  var FS = CAP.Filesystem;
  var CFG_PATH = "call/config.json", LOG_PATH = "call/logs.json";
  var CFG = { voiceLimit: 30, videoLimit: 20, snapMode: "sentence" };

  function rd(p) { if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; }); try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); } }
  function wr(p, s) { if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true }); try { localStorage.setItem(p, s); } catch (e) {} return Promise.resolve(); }
  function load() { return rd(CFG_PATH).then(function (s) { if (s) { try { var o = JSON.parse(s); Object.keys(o).forEach(function (k) { CFG[k] = o[k]; }); } catch (e) {} } return CFG; }); }
  function save() { return wr(CFG_PATH, JSON.stringify(CFG)); }
  function S() { return (window.CHAT_API && CHAT_API.settings) ? CHAT_API.settings() : {}; }
  function tpl(x) { return (window.CHAT_API && CHAT_API.tpl) ? CHAT_API.tpl(x) : String(x == null ? "" : x); }
  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function fmt(sec) { sec = Math.max(0, Math.floor(sec)); var m = Math.floor(sec / 60), s = sec % 60; return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s; }

  /* ---------------- 通话记录（独立存储） ---------------- */
  var LOGS = [];
  function loadLogs() { return rd(LOG_PATH).then(function (s) { try { LOGS = JSON.parse(s || "[]") || []; } catch (e) { LOGS = []; } return LOGS; }); }
  function saveLogs() { return wr(LOG_PATH, JSON.stringify(LOGS.slice(-60))); }
  function newId() { return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  loadLogs();

  /* ---------------- 样式 ---------------- */
  var styled = false;
  function css() {
    if (styled) return; styled = true;
    var s = document.createElement("style");
    s.textContent =
      ".calllayer{position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;align-items:center;box-sizing:border-box;padding:calc(24px + env(safe-area-inset-top)) 28px calc(56px + env(safe-area-inset-bottom));background:var(--paper,#fbf3f1);background-image:linear-gradient(168deg,var(--paper,#fbf3f1),var(--paper2,#f6e7e3));color:var(--ink,#3a342d);overflow:hidden}" +
      ".cl-top{position:relative;width:100%;display:flex;align-items:center;justify-content:center;font-size:13px;letter-spacing:.1em;color:var(--soft,#6a625a);flex:none;min-height:36px}" +
      ".cl-top .cl-minbtn{position:absolute;left:-8px;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:0;background:transparent;color:var(--soft,#6a625a);display:flex;align-items:center;justify-content:center;padding:0}" +
      ".cl-top .cl-minbtn svg{width:22px;height:22px;display:block;opacity:.9}" +
      ".cl-top .cl-minbtn:active{opacity:.5}" +
      ".cl-top .cl-time{font-variant-numeric:tabular-nums;margin-left:8px}" +
      ".cl-topright{position:absolute;right:-4px;top:50%;transform:translateY(-50%);display:flex;align-items:center;gap:10px}" +
      ".cl-topright button{height:44px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);background:var(--paper2);color:var(--accent);padding:0;font:inherit}" +
      ".cl-spk{width:44px;border-radius:50%}" +
      ".cl-spk.on{background:var(--accent);border-color:var(--accent);color:var(--paper)}" +
      ".cl-spk svg{width:22px;height:22px;display:block}" +
      ".cl-topright button.cl-live{min-width:44px;padding:0 15px;border-radius:22px;font-size:12px;letter-spacing:.04em;white-space:nowrap;color:var(--soft)}" +
      ".cl-topright button.cl-live.on{background:var(--accent);border-color:var(--accent);color:var(--paper)}" +
      ".cl-volpop{position:absolute;right:0;top:calc(100% + 10px);z-index:9;display:none;flex-direction:column;align-items:center;width:58px;height:198px;padding:12px 0 8px;border-radius:29px;background:var(--paper);border:1px solid var(--line);box-shadow:0 10px 26px rgba(0,0,0,.16)}" +
      ".cl-volpop.on{display:flex}" +
      ".cl-volpop .vlab{font-size:10px;color:var(--soft,#6a625a);letter-spacing:.08em;writing-mode:vertical-rl;line-height:1.2;max-height:52px;overflow:hidden}" +
      ".cl-volpop .vwrap{position:relative;flex:1;width:26px;display:flex;align-items:center;justify-content:center}" +
      ".cl-volpop input[type=range]{-webkit-appearance:none;width:112px;height:26px;transform:rotate(-90deg);background:transparent;margin:0;accent-color:var(--accent,#a9543f)}" +
      ".cl-volpop input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:var(--line,#d9cdb8)}" +
      ".cl-volpop input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;border-radius:50%;background:var(--accent,#a9543f);margin-top:-6px}" +
      ".cl-ava{position:relative;width:36vw;max-width:170px;aspect-ratio:1;margin-top:28px;flex:none}" +
      ".cl-ava img{width:100%;height:100%;border-radius:50%;object-fit:cover;position:relative;z-index:2;background:var(--paper2,#f4f0ea)}" +
      ".cl-ava .ring{position:absolute;inset:-7%;border-radius:50%;border:1px solid var(--accent,#a9543f);opacity:0}" +
      ".calllayer.speaking .cl-ava{animation:clbr 2.6s ease-in-out infinite}" +
      ".calllayer.speaking .cl-ava .ring{animation:clrg 2.6s ease-out infinite}" +
      "@keyframes clbr{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}" +
      "@keyframes clrg{0%{transform:scale(.94);opacity:.45}100%{transform:scale(1.18);opacity:0}}" +
      ".cl-state{margin-top:16px;font-size:12.5px;letter-spacing:.16em;color:var(--soft,#6a625a);min-height:1.4em;flex:none}" +
      ".cl-sub{margin-top:24px;width:100%;flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-end;gap:10px;overflow:hidden;padding-bottom:6px}" +
      ".cl-sub.open{justify-content:flex-start;overflow-y:auto;-webkit-overflow-scrolling:touch}" +
      ".cl-line{font-size:16px;line-height:1.6;color:var(--accent,#a9543f);opacity:.92;word-break:break-word;transition:opacity .3s,transform .3s}" +
      ".cl-line.me{text-align:right}" +
      ".cl-line.he{text-align:left}" +
      ".cl-line.old{opacity:.38}" +
      "@keyframes subin{from{opacity:0;transform:translateY(12px)}to{opacity:.92;transform:none}}" +
      ".cl-line.fresh{animation:subin .45s ease}" +
      ".cl-err{margin-top:8px;width:100%;font-size:11.5px;line-height:1.5;color:#b4574f;text-align:left;max-height:3em;overflow:hidden;cursor:pointer;display:none;flex:none}" +
      ".cl-err.on{display:block}" +
      ".cl-err.open{max-height:30vh;overflow-y:auto}" +
      ".cl-retry{margin-top:6px;font-size:11.5px;padding:5px 14px;border-radius:12px;border:1px solid var(--accent,#a9543f);background:transparent;color:var(--accent,#a9543f);display:none;flex:none}" +
      ".cl-retry.on{display:inline-block}" +
      ".cl-bot{flex:none;display:flex;align-items:center;justify-content:center;gap:40px;width:100%;margin-top:24px}" +
      ".cl-bot .cl-side{width:56px;height:56px;border-radius:50%;border:1px solid var(--line);background:var(--paper2);color:var(--soft);display:flex;align-items:center;justify-content:center;padding:0}" +
      ".cl-bot .cl-side svg{width:24px;height:24px;display:block}" +
      ".cl-bot .cl-side.on{background:var(--accent);border-color:var(--accent);color:var(--paper)}" +
      ".cl-bot .cl-hang{background:var(--danger,#cf5a56);border-color:var(--danger,#cf5a56);color:#fff}" +
      ".cl-mic button{width:80px;height:80px;box-sizing:border-box;border-radius:50%;border:0;background:var(--accent);color:var(--paper);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 22px rgba(0,0,0,.16);padding:0}" +
      ".cl-mic button svg{width:34px;height:34px;display:block}" +
      ".calllayer.listening .cl-mic button{animation:clpl 1.5s ease-in-out infinite}" +
      "@keyframes clpl{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}" +
      ".cl-hint{margin-top:16px;font-size:11px;color:var(--soft,#6a625a);opacity:.6;text-align:center;transition:opacity .7s}" +
      ".cl-hint.off{opacity:0}" +
      ".cl-dbgbox{display:none;width:100%;box-sizing:border-box;margin-top:10px;padding:8px 10px;border-radius:10px;background:rgba(128,120,110,.10);border:1px solid var(--line,#d9cdb8);font-size:10.5px;line-height:1.55;color:var(--soft,#6a625a);white-space:pre-line;text-align:left;max-height:18vh;overflow-y:auto;flex:none}" +
      ".cl-dbgbox.on{display:block}" +
      ".cl-vwrap{position:absolute;right:20px;top:calc(74px + env(safe-area-inset-top));width:92px;height:122px;border-radius:14px;overflow:hidden;border:1px solid var(--line,#d9cdb8);box-shadow:0 6px 18px rgba(0,0,0,.2);z-index:6;background:#111;touch-action:none}" +
      ".cl-vwrap video{width:100%;height:100%;object-fit:cover;display:block}" +
      ".cl-vwrap.front video{transform:scaleX(-1)}" +
      ".cl-vwrap .cl-voff{position:absolute;inset:0;display:none;align-items:center;justify-content:center;color:#fff;font-size:10px;background:#2a2a2a}" +
      ".cl-vwrap.off .cl-voff{display:flex}" +
      ".cl-vwrap.off video{visibility:hidden}" +
      ".cl-camtip{font-size:11px;color:var(--soft,#6a625a);opacity:.75;letter-spacing:.06em;margin-top:10px;flex:none}" +
      ".cl-menu{position:fixed;left:0;right:0;bottom:0;z-index:520;background:var(--paper,#fbf3f1);border-top:1px solid var(--line,#d9cdb8);padding:10px 16px calc(14px + env(safe-area-inset-bottom));display:flex;gap:10px}" +
      ".cl-menu button{flex:1;padding:12px 0;border:1px solid var(--line,#d9cdb8);border-radius:10px;background:var(--paper2,#f4f0ea);color:var(--ink,#3a342d);font-size:14px}" +
      ".cl-menu button.pri{background:var(--accent,#a9543f);border-color:var(--accent,#a9543f);color:#fff}" +
      ".cl-reclay{position:fixed;inset:0;z-index:540;background:var(--paper,#fbf3f1);display:flex;flex-direction:column;padding:calc(18px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))}" +
      ".cl-reclay .rh{display:flex;align-items:center;justify-content:space-between;font-size:14px;color:var(--ink,#3a342d);margin-bottom:12px;flex:none}" +
      ".cl-reclay .rh button{border:0;background:transparent;color:var(--accent,#a9543f);font-size:14px}" +
      ".cl-reclay .rl{flex:1;overflow-y:auto;font-size:14px;line-height:1.8;color:var(--ink,#3a342d)}" +
      ".cl-reclay .rl div{margin-bottom:8px;white-space:pre-wrap}" +
      ".cl-reclay .rl .who{color:var(--soft,#6a625a);font-size:12px;margin-right:6px}" +
      ".calllayer.cl-min{opacity:0;visibility:hidden;pointer-events:none;transition:opacity .2s}" +
      "@media (max-height:660px){.cl-ava{width:30vw;margin-top:16px}.cl-sub{margin-top:16px;gap:8px}.cl-mic button{width:68px;height:68px}.cl-mic button svg{width:30px;height:30px}.cl-bot{gap:32px;margin-top:16px}.cl-bot .cl-side{width:52px;height:52px}.cl-bot .cl-side svg{width:22px;height:22px}}";
    document.head.appendChild(s);
  }

  /* ---------------- 状态 ---------------- */
  var L = null, KIND = "", state = "idle", muted = false, spk = true;
  var t0 = 0, tick = null, recOn = false, busy = false, lastBlob = null, audioCtx = null;
  var LINES = [], REC = null, subOpen = false;
  var info0 = { el: null };

  function setState(sv) {
    state = sv;
    if (!L) return;
    L.classList.toggle("listening", sv === "listening");
    L.classList.toggle("speaking", sv === "speaking");
    var t = L.querySelector(".cl-state");
    if (t) t.textContent = sv === "listening" ? "在听" : sv === "thinking" ? "在想" : sv === "speaking" ? "在说" : "";
    try { if (window.WHALECALL) WHALECALL.sync(sv); } catch (e) {}
  }
  function note(msg) { if (!L) return; var t = L.querySelector(".cl-state"); if (t) t.textContent = msg; }

  var DBG = {};
  function dbg(k, v) { DBG[k] = v || ""; flushDbg(); }
  window.__ttsDbg = function (k, v) { try { dbg(k, v); } catch (e) {} };
  function logLine(m) {
    if (!window.__vdbg) return;
    try { console.log("[call] " + m); } catch (e) {}
  }
  function nativeAudioMode(mode) {
    try {
      var P = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.HisBrowser;
      if (P && P.setAudioMode) P.setAudioMode({ mode: mode }).then(function (r) { logLine("setAudioMode " + mode + " -> " + ((r && r.msg) || "")); }, function (e) { logLine("setAudioMode FAIL " + ((e && e.message) || e)); });
    } catch (e) { logLine("setAudioMode THROW " + e); }
  }
  function dbgReset() { DBG = {}; flushDbg(); }
  function flushDbg() {
    if (!L) return;
    var el = L.querySelector(".cl-dbgbox");
    if (!el) return;
    var txt = ["rec", "rep", "syn", "aud", "play", "way"].map(function (k) { return DBG[k]; }).filter(Boolean).join("\n") || "（暂无）";
    el.textContent = txt;
    if (/失败|异常|错误|Error|NotAllowed|没有声音/.test(txt)) el.classList.add("on");
  }

  function showErr(msg, canRetry) {
    if (!L) return;
    var e = L.querySelector(".cl-err"), b = L.querySelector(".cl-retry");
    if (e) { e.textContent = String(msg || ""); e.classList.add("on"); e.classList.remove("open"); }
    if (b) b.classList.toggle("on", !!canRetry);
  }
  function clearErr() { if (!L) return; var e = L.querySelector(".cl-err"), b = L.querySelector(".cl-retry"); if (e) { e.classList.remove("on", "open"); e.textContent = ""; } if (b) b.classList.remove("on"); }

  /* ---------------- 字幕 ---------------- */
  function pushLine(who, text) {
    var m = { who: who, text: String(text || ""), t: Date.now() };
    LINES.push(m);
    if (REC) REC.lines.push(m);
    renderSub(true);
  }
  function renderSub(fresh) {
    if (!L) return;
    var box = L.querySelector(".cl-sub");
    if (!box) return;
    var arr = subOpen ? LINES : LINES.slice(-4);
    box.innerHTML = arr.map(function (m, i) {
      var cls = "cl-line " + m.who;
      if (!subOpen && i < arr.length - 1) cls += " old";
      if (fresh && i === Math.max(0, arr.length - 1)) cls += " fresh";
      return '<div class="' + cls + '" data-i="' + (LINES.length - arr.length + i) + '">' + esc(m.text) + "</div>";
    }).join("");
    box.classList.toggle("open", subOpen);
    if (subOpen) box.scrollTop = box.scrollHeight;
    bindLines(box);
  }
  function bindLines(box) {
    [].forEach.call(box.querySelectorAll(".cl-line"), function (el) {
      var idx = +el.getAttribute("data-i");
      var timer = null, long = false;
      function start() {
        long = false;
        timer = setTimeout(function () {
          long = true;
          openMenu(idx);
        }, 550);
      }
      function cancel() { if (timer) { clearTimeout(timer); timer = null; } }
      el.addEventListener("touchstart", start, { passive: true });
      el.addEventListener("touchend", cancel);
      el.addEventListener("touchmove", cancel);
      el.addEventListener("mousedown", start);
      el.addEventListener("mouseup", cancel);
      el.addEventListener("mouseleave", cancel);
    });
  }
  function openMenu(idx) {
    closeMenu();
    var m = LINES[idx];
    if (!m) return;
    var box = document.createElement("div");
    box.className = "cl-menu";
    box.innerHTML = '<button type="button" data-a="edit">修改文字</button><button type="button" data-a="copy">复制</button><button type="button" data-a="x">取消</button>';
    document.body.appendChild(box);
    box.querySelector('[data-a=edit]').onclick = function () {
      var v = prompt("修改这句：", m.text);
      closeMenu();
      if (v != null && String(v).trim()) {
        m.text = String(v).trim();
        if (REC) { var k = REC.lines.indexOf(m); if (k >= 0) REC.lines[k].text = m.text; saveCurrentLog(); }
        renderSub(false);
      }
    };
    box.querySelector('[data-a=copy]').onclick = function () {
      closeMenu();
      try { if (navigator.clipboard) navigator.clipboard.writeText(m.text); } catch (e) {}
    };
    box.querySelector('[data-a=x]').onclick = function () { closeMenu(); };
  }
  function closeMenu() { var o = document.querySelector(".cl-menu"); if (o) o.remove(); }

  function saveCurrentLog() {
    if (!REC) return;
    for (var i = 0; i < LOGS.length; i++) if (LOGS[i].id === REC.id) { LOGS[i] = REC; saveLogs(); return; }
    LOGS.push(REC); saveLogs();
  }

  /* ---------------- 图标 ---------------- */
  var MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8.5 21h7"/></svg>';
  var HANG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.6 3.5h2.2l1.6 4-2 1.4a12 12 0 0 0 6.7 6.7l1.4-2 4 1.6v2.2a2.2 2.2 0 0 1-2.4 2.2A16.5 16.5 0 0 1 4.4 5.9 2.2 2.2 0 0 1 6.6 3.5z"/></svg>';
  var MUTEOFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8.5 21h7"/><path d="M4 4l16 16"/></svg>';
  var MIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9l8 7 8-7"/><path d="M4 20h16"/></svg>';
  var MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M8.5 21h7"/></svg>';
  var SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3L12 5v14L7 14.5H4z"/><path d="M16 9c1.2 1.6 1.2 4.4 0 6"/><path d="M18.5 6.5c2.4 3 2.4 8 0 11"/></svg>';
  var CAM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="M15.5 11.2l5-2.7v7l-5-2.7z"/></svg>';
  var CAMOFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="M15.5 11.2l5-2.7v7l-5-2.7z"/><path d="M3 3l18 18"/></svg>';
  var FLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V7a2 2 0 0 1 2-2h5"/><path d="M13 3l-2 2 2 2"/><path d="M20 15v2a2 2 0 0 1-2 2h-5"/><path d="M11 21l2-2-2-2"/></svg>';

  function unlockAudio() {
    try { var a = new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA="); a.volume = 0; var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }

  function open(kind) {
    if (L) return;
    if (window.CHAT_API && !CHAT_API.ready()) { alert("还没填聊天 API Key，先去设置里填一下。"); return; }
    unlockAudio();
    KIND = kind; css();
    load().then(function () { build(); });
  }

  function build() {
    var ava = (window.CHAT_API && CHAT_API.avatar()) || "", st = S();
    var limit = KIND === "video" ? (CFG.videoLimit || 20) : (CFG.voiceLimit || 30);
    LINES = [];
    REC = { id: newId(), kind: KIND, start: Date.now(), dur: 0, lines: [] };
    L = document.createElement("div");
    L.className = "calllayer";
    L.setAttribute("data-kind", KIND);
    L.innerHTML =
      '<div class="cl-top"><button class="cl-minbtn" type="button" data-b="min" aria-label="最小化">' + MIN + '</button><span class="cl-title">' + (KIND === "video" ? "视频通话" : "语音通话") + '</span><span class="cl-time">00:00</span>' +
        '<div class="cl-topright"><button class="cl-live on" type="button">连续 · 开</button>' +
        '<button class="cl-spk on" type="button" aria-label="扬声器">' + SPK + '</button>' +
          '<div class="cl-volpop"><span class="vlab">AI 音量</span><div class="vwrap"><input id="clVol" type="range" min="0" max="100" value="' + Math.round((CFG.vol == null ? 1 : CFG.vol) * 100) + '"></div></div>' +
        '</div></div>' +
      '<div class="cl-ava"><span class="ring"></span><img alt="" src="' + esc(ava) + '"></div>' +
      '<div class="cl-state">在听</div>' +
      '<div class="cl-sub"></div>' +
      '<div class="cl-err"></div>' +
      '<button class="cl-retry" type="button">重试识别</button>' +
      '<div class="cl-bot">' +
        '<button class="cl-side" type="button" data-b="mute">' + MUTE + '</button>' +
        '<div class="cl-mic"><button type="button" aria-label="说话">' + MIC + '</button></div>' +
        '<button class="cl-side cl-hang" type="button" data-b="hang">' + HANG + '</button>' +
      '</div>' +
      '<div class="cl-hint">点一下麦克风开始说，再点一下结束</div>' +
      '<div class="cl-dbgbox"></div>';
    (document.querySelector("#app") || document.body).appendChild(L);

    if (KIND === "video") {
      var bot = L.querySelector(".cl-bot");
      var cam = document.createElement("button");
      cam.className = "cl-side on"; cam.setAttribute("data-b", "cam"); cam.innerHTML = CAM;
      var flip = document.createElement("button");
      flip.className = "cl-side"; flip.setAttribute("data-b", "flip"); flip.innerHTML = FLIP;
      bot.insertBefore(flip, bot.children[0]);
      bot.insertBefore(cam, bot.children[0]);
    }

    /* 长按标题 → 音频自检（回声消除有没有效） */
    var ti = L.querySelector(".cl-title");
    if (ti) {
      var lp = null;
      ti.addEventListener("touchstart", function () { lp = setTimeout(function () { runAecProbe(); }, 700); }, { passive: true });
      ti.addEventListener("touchend", function () { if (lp) { clearTimeout(lp); lp = null; } }, { passive: true });
      ti.addEventListener("touchcancel", function () { if (lp) { clearTimeout(lp); lp = null; } }, { passive: true });
    }
    var muteBtn = L.querySelector('[data-b=mute]');
    muteBtn.onclick = function () {
      muted = !muted; this.classList.toggle("on", muted);
      this.innerHTML = muted ? MUTEOFF : MUTE;
      if (muted && recOn) { busy = false; try { VOICE.stopRecord(); } catch (e) {} }
      if (muted && LIVE.rec) endSeg();
      if (muted) note("已静音"); else setState("listening");
    };
    L.querySelector('[data-b=min]').onclick = function () { minimize(); };
    L.querySelector('[data-b=hang]').onclick = function () { end(); };
    var spkBtn = L.querySelector(".cl-spk");
    var volPop = L.querySelector(".cl-volpop");
    var volInput = L.querySelector("#clVol");
    function closeVol() { if (volPop) volPop.classList.remove("on"); }
    spkBtn.onclick = function () {
      spk = !spk; this.classList.toggle("on", spk);
      note(spk ? "外放" : "外放（此环境不支持切听筒）");
      setTimeout(function () { if (L && state !== "speaking" && state !== "thinking") setState("listening"); }, 900);
    };
    var spkTimer = null;
    spkBtn.addEventListener("touchstart", function () { spkTimer = setTimeout(function () { volPop.classList.toggle("on"); }, 550); }, { passive: true });
    spkBtn.addEventListener("touchend", function () { if (spkTimer) { clearTimeout(spkTimer); spkTimer = null; } });
    spkBtn.addEventListener("touchmove", function () { if (spkTimer) { clearTimeout(spkTimer); spkTimer = null; } });
    if (volInput) volInput.oninput = function () {
      CFG.vol = (+this.value || 0) / 100;
      save();
      if (info0.el) { try { info0.el.volume = CFG.vol; } catch (e) {} }
    };
    L.querySelector(".cl-sub").addEventListener("pointerdown", function (e) { if (!volPop.contains(e.target)) closeVol(); });
    L.querySelector(".cl-ava").addEventListener("pointerdown", function () { closeVol(); });
    var camB = L.querySelector('[data-b=cam]');
    if (camB) camB.onclick = function () { if (window.CALL_HOOK) CALL_HOOK.toggleCam(); };
    var flipB = L.querySelector('[data-b=flip]');
    if (flipB) flipB.onclick = function () { if (window.CALL_HOOK) CALL_HOOK.flip(); };

    L.querySelector(".cl-mic button").onclick = talk;
    L.querySelector(".cl-retry").onclick = function () { if (lastBlob) { clearErr(); retryRecognize(lastBlob); } };
    L.querySelector(".cl-err").onclick = function () { this.classList.toggle("open"); };
    L.querySelector(".cl-sub").onclick = function (ev) {
      if (ev.target.closest && ev.target.closest(".cl-line")) return;
      subOpen = !subOpen; renderSub(false);
    };
    if (st.callDebug) { L.querySelector(".cl-dbgbox").classList.add("on"); }

    if (window.CALL_HOOK) { try { CALL_HOOK(L, KIND); } catch (e) {} }

    t0 = Date.now();
    tick = setInterval(function () {
      var sec = (Date.now() - t0) / 1000;
      var tEl = L && L.querySelector(".cl-time");
      if (tEl) tEl.textContent = fmt(sec);
      if (limit && sec >= limit * 60) { note("到时间了，通话结束"); end(); }
    }, 500);
    window.CALL.active = KIND;
    try { if (window.WHALECALL) WHALECALL.start(); } catch (e) {}
    try { if (window.WHALE) WHALE.hide(); } catch (e) {}
    setState("listening");

    var hint = L.querySelector(".cl-hint");
    setTimeout(function () { if (hint && !LIVE.on) hint.classList.add("off"); }, 4000);

    /* 连续通话开关 */
    LIVE.btn = L.querySelector(".cl-live");
    if (LIVE.btn) {
      LIVE.btn.onclick = function () {
        LIVE.on = !LIVE.on;
        updateLiveBtn();
        if (LIVE.on) { startLive(); note("连续对话：开"); }
        else { stopLive(); note("连续对话：关，点麦克风说话"); }
      };
      updateLiveBtn();
    }
    if (LIVE.on) setTimeout(function () { if (L && LIVE.on) startLive(); }, 320);

    /* 开场白：留空就不播 */
    var intro = tpl(String(st.callIntro || "").trim());
    if (intro) { pushLine("he", intro); speak(intro); }
  }

  /* ---------------- 说话 ---------------- */
  function stopPlayback() {
    if (audioCtx) { try { audioCtx.close(); } catch (e) {} audioCtx = null; }
    try { var NP = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.HisBrowser; if (NP && NP.stopAudio) NP.stopAudio({}).catch(function () {}); } catch (e) {}
    if (window.TTS && TTS.stop) { try { TTS.stop(); } catch (e) {} }
    if (window.VOICE && VOICE.release) { try { VOICE.release(); } catch (e) {} }
    try { if (window.VOICE && VOICE.setPlayBlock) VOICE.setPlayBlock(false); } catch (e) {}
  }
  function talk() {
    if (!L || busy) return;
    if (LIVE.on && LIVE.running) {
      if (state === "speaking") { bargeIn(); return; }
      if (LIVE.rec) { endSeg(); return; }
      beginSeg();
      return;
    }
    if (state === "speaking") { stopPlayback(); setTimeout(startRec, 60); return; }
    if (recOn) { try { VOICE.stopRecord(); } catch (e) {} return; }
    startRec();
  }
  function startRec() {
    if (!window.VOICE) { note("语音模块没加载"); return; }
    if (muted) { note("已静音，取消静音才能说话"); return; }
    clearErr(); stopPlayback();
    setState("listening");
    recOn = true; busy = true;
    dbgReset(); dbg("rec", "录音中…");
    VOICE.startRecord(function (blob) {
      recOn = false; lastBlob = blob; onRecorded(blob);
    }).catch(function (e) {
      recOn = false; busy = false;
      dbg("rec", "录音失败：" + ((e && e.message) || e));
      showErr("麦克风打不开：" + ((e && e.message) || e), false);
    });
  }
  function retryRecognize(blob) { busy = true; setState("thinking"); recognize(blob); }
  function onRecorded(blob) { setState("thinking"); recognize(blob); }

  function recognize(blob) {
    dbg("rec", "录音 " + Math.round((blob.size || 0) / 1024) + " KB（" + (blob.type || "未知") + "）");
    if (!window.VOICE) { busy = false; return; }
    VOICE.ready().then(function (problem) { if (problem) throw new Error(problem); return VOICE.transcribe(blob); })
      .then(function (txt) {
        txt = String(txt || "").replace(/\[语音\]/g, "").trim();
        dbg("rec", "识别：" + (txt || "（空）"));
        if (!txt) { busy = false; setState("listening"); showErr("没听清，可以点「重试识别」，或者说得长一点", true); return; }
        pushLine("me", txt);
        if (window.VOICE && VOICE.release) { try { VOICE.release(); } catch (e) {} }
        var pe = Promise.resolve("");
        if (KIND === "video" && window.CALL_HOOK && CALL_HOOK.snapAsync) pe = Promise.resolve(CALL_HOOK.snapAsync()).catch(function () { return ""; });
        var ctx = LINES.slice(0, -1);
        return pe.then(function (extra) { return CHAT_API.send(txt + (extra || ""), KIND, ctx); })
          .then(function (reply) { busy = false; speak(reply); });
      }).catch(function (e) {
        busy = false; setState("listening");
        var msg = String((e && e.message) || e);
        dbg("rec", "识别失败：" + msg);
        showErr("识别失败：" + msg, true);
      });
  }

  /* ================= 连续通话引擎（常开麦 + VAD + 打断） ================= */
  var LIVE = {
    on: true, running: false, stream: null, actx: null, an: null, buf: null,
    timer: null, rec: null, chunks: [], segStart: 0, silentMs: 0, voiceMs: 0,
    abort: null, gen: 0, btn: null
  };
  /* ==================== 火山流式识别（原生 WS） ==================== */
  var STREAM = {
    on: false, ready: false, raw: [], acc: [], sent: [], lastFinal: "",
    buf: new Float32Array(0), frames: 0, err: ""
  };
  function vsPlugin() {
    try { return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.VoiceStream) || null; } catch (e) { return null; }
  }
  function streamKey() {
    var c = (window.VOICE && VOICE.cfg) || {};
    var bm = c.volcano_bm || {};
    if (bm.apiKey) return bm.apiKey;
    var v = c.volcano || {};
    if (v.apiKey) return v.apiKey;
    if (v.token) return v.token;
    return "";
  }
  function b64FromInt16(arr) {
    var bytes = new Uint8Array(arr.length * 2);
    for (var i = 0; i < arr.length; i++) {
      var x = arr[i];
      bytes[i * 2] = x & 0xff;
      bytes[i * 2 + 1] = (x >> 8) & 0xff;
    }
    var out = "", chunk = 0x8000;
    for (var j = 0; j < bytes.length; j += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(j, Math.min(j + chunk, bytes.length)));
    }
    try { return btoa(out); } catch (e) { return ""; }
  }
  /* 把设备采样率降成 16k 的 int16 */
  function toPcm16k(frame) {
    var src = 0;
    try { src = LIVE.actx ? LIVE.actx.sampleRate : 44100; } catch (e) { src = 44100; }
    if (!src || src < 8000) src = 44100;
    var ratio = src / 16000;
    var n = Math.floor(frame.length / ratio);
    var out = new Int16Array(n);
    for (var i = 0; i < n; i++) {
      var x = frame[Math.floor(i * ratio)] || 0;
      x = Math.max(-1, Math.min(1, x));
      out[i] = x < 0 ? x * 0x8000 : x * 0x7FFF;
    }
    return out;
  }
  /* 火山有时会把同一句反复吐出来，压成一句 */
  function sanitizeAsr(t) {
    t = String(t || "").replace(/\s+/g, " ").trim();
    if (t.length < 12) return t;
    for (var n = 6; n <= Math.floor(t.length / 2); n++) {
      var piece = t.slice(0, n), k = 0;
      while (k + n <= t.length && t.substr(k, n) === piece) k += n;
      if (k >= n * 2 && k >= t.length - n) return piece;
    }
    return t;
  }
  function streamStart() {
    var VS = vsPlugin();
    var key = streamKey();
    if (!VS || !VS.asrStart || !key) { STREAM.on = false; return; }
    STREAM.on = true; STREAM.ready = false; STREAM.sent = ""; STREAM.lastFinal = ""; STREAM.err = "";
    VS.asrStart({ key: key, rate: 16000 }).then(function () {
      STREAM.ready = true;
      dbg("rec", "流式识别已连接");
    }).catch(function (e) {
      STREAM.err = String((e && e.message) || e);
      STREAM.on = false;
      dbg("rec", "流式识别没连上，退回整段：" + STREAM.err);
    });
  }
  function streamStop() {
    var VS = vsPlugin();
    STREAM.on = false; STREAM.ready = false;
    if (VS && VS.asrClose) { try { VS.asrClose({}); } catch (e) {} }
  }
  function streamFeed(frame) {
    if (!STREAM.on || !STREAM.ready) return;
    var VS = vsPlugin();
    if (!VS || !VS.asrAudio) return;
    STREAM.acc.push(toPcm16k(frame));
    STREAM.frames++;
    if ((STREAM.frames & 3) !== 0) return;   /* 每约 190ms 推一次 */
    var total = 0, i;
    for (i = 0; i < STREAM.acc.length; i++) total += STREAM.acc[i].length;
    var flat = new Int16Array(total), off = 0;
    for (i = 0; i < STREAM.acc.length; i++) { flat.set(STREAM.acc[i], off); off += STREAM.acc[i].length; }
    STREAM.acc = [];
    var b64 = b64FromInt16(flat);
    if (b64) { try { VS.asrAudio({ b64: b64 }); } catch (e) {} }
  }
  (function bindStreamEvents() {
    var VS = vsPlugin();
    if (!VS || !VS.addListener) return;
    VS.addListener("asr", function (e) {
      if (!STREAM.on || !L) return;
      var full = sanitizeAsr(String((e && e.text) || ""));
      if (!full) return;
      var prev = STREAM.lastFinal || "";
      var fresh = full;
      if (prev && fresh.indexOf(prev) === 0) fresh = fresh.slice(prev.length);
      else if (prev && fresh === prev) fresh = "";
      fresh = fresh.replace(/^[\s，。、,.!！?？]+/, "").trim();
      if (!e.final) {
        STREAM.lastFinal = full;
        liveHint("听到：" + full.slice(-16));
        return;
      }
      if (!fresh || fresh.length < 1) return;
      var now = Date.now();
      var dup = false, i;
      for (i = 0; i < STREAM.sent.length; i++) {
        if (STREAM.sent[i].t === fresh && now - STREAM.sent[i].at < 8000) dup = true;
      }
      if (dup) return;
      STREAM.sent.push({ t: fresh, at: now });
      if (STREAM.sent.length > 30) STREAM.sent.shift();
      STREAM.lastFinal = full;
      PIPE.pend = PIPE.pend ? (PIPE.pend + " " + fresh) : fresh;
      scheduleFlush();
    });
  })();

  var SQ = { q: [], busy: false };
  var LIVE_PAUSED = false;
  /* 连续模式下麦克风常开会让 Android 把音频路由切到通话模式，
     HTMLAudioElement 播放就听不见了。所以他说话期间先把麦关掉，说完再开。 */
  function pauseLiveForSpeech() {
    if (!LIVE.on && !LIVE.running && !LIVE.stream) return;
    LIVE_PAUSED = true;
    try { stopLive(); } catch (e) {}
    liveHint("他说话时麦克风先关一下");
  }
  setInterval(function () {
    if (!LIVE_PAUSED || !LIVE.on || LIVE.running || !L) return;
    if (SQ.busy || state === "speaking") return;
    LIVE_PAUSED = false;
    try { startLive(); } catch (e) {}
  }, 500);

  function liveSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder &&
      (window.AudioContext || window.webkitAudioContext));
  }
  function liveHint(t) { var h = L && L.querySelector(".cl-hint"); if (h) h.textContent = t; }
  function updateLiveBtn() {
    if (!LIVE.btn) return;
    LIVE.btn.textContent = LIVE.on ? "连续 · 开" : "点按";
    LIVE.btn.classList.toggle("on", !!LIVE.on);
  }
  function startLive() {
    if (!LIVE.on || LIVE.running || !L || LIVE.starting) return;
    LIVE.starting = true;
    if (!liveSupported()) { LIVE.on = false; updateLiveBtn(); note("这个环境不支持连续通话，已切回点按模式"); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
    }).then(function (st2) {
      if (!LIVE.on || !L) { try { st2.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
      LIVE.stream = st2;
      try { LIVE.actx = new AC(); } catch (e) { LIVE.actx = null; }
      if (!LIVE.actx) { LIVE.on = false; updateLiveBtn(); return; }
      var src = LIVE.actx.createMediaStreamSource(st2);
      LIVE.an = LIVE.actx.createAnalyser();
      LIVE.an.fftSize = 1024;
      src.connect(LIVE.an);
      LIVE.buf = new Uint8Array(LIVE.an.fftSize);
      /* PCM 直采：能保留"说话之前"的音频（MediaRecorder 在 WebView 里起步会丢掉开头） */
      PIPE.sr = LIVE.actx.sampleRate || 44100;
      PIPE.ring = []; PIPE.ringN = 0; PIPE.rec = false; PIPE.seg = [];
      PIPE.tail = false; PIPE.tailN = 0; PIPE.silentMs = 0; PIPE.voiceMs = 0;
      try {
        var spn = LIVE.actx.createScriptProcessor(2048, 1, 1);
        spn.onaudioprocess = onAudio;
        var mg = LIVE.actx.createGain();
        mg.gain.value = 0;
        src.connect(spn); spn.connect(mg); mg.connect(LIVE.actx.destination);
        PIPE.sp = spn;
      } catch (e0) { PIPE.sp = null; dbg("rec", "PCM 采集不可用：" + ((e0 && e0.message) || e0)); }
      LIVE.running = true; LIVE.starting = false; PIPE.silentMs = 0; PIPE.voiceMs = 0;
      streamStart();
      LIVE.timer = setInterval(liveTick, 40);
      liveHint("直接说话就行，说完我会接话");
      dbg("rec", "连续模式：麦克风常开");
    }).catch(function (e) {
      LIVE.on = false; updateLiveBtn();
      showErr("麦克风打不开：" + ((e && e.message) || e), false);
    });
  }
  function stopLive() {
    LIVE.running = false;
    if (LIVE.timer) { clearInterval(LIVE.timer); LIVE.timer = null; }
    streamStop();
    if (PIPE.sp) { try { PIPE.sp.onaudioprocess = null; PIPE.sp.disconnect(); } catch (e) {} PIPE.sp = null; }
    PIPE.rec = false; PIPE.seg = []; PIPE.ring = []; PIPE.ringN = 0; PIPE.tail = false;
    if (PIPE.pendTimer) { clearTimeout(PIPE.pendTimer); PIPE.pendTimer = null; }
    PIPE.pend = null;
    if (LIVE.rec) { try { LIVE.rec.onstop = null; LIVE.rec.stop(); } catch (e) {} LIVE.rec = null; }
    if (LIVE.stream) { try { LIVE.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} LIVE.stream = null; }
    if (LIVE.actx) { try { LIVE.actx.close(); } catch (e) {} LIVE.actx = null; }
    LIVE.an = null; LIVE.buf = null;
  }
  function liveRms() {
    if (!LIVE.an || !LIVE.buf) return 0;
    LIVE.an.getByteTimeDomainData(LIVE.buf);
    var sum = 0, n = LIVE.buf.length;
    for (var i = 0; i < n; i++) { var v = (LIVE.buf[i] - 128) / 128; sum += v * v; }
    return Math.sqrt(sum / n);
  }
  /* ---------- PCM 采集管线（能存"说话前"的音频） ---------- */
  var PIPE = {
    sr: 44100, sp: null, ring: [], ringN: 0,
    rec: false, seg: [], segStart: 0, tail: false, tailN: 0, tailReason: "",
    silentMs: 0, voiceMs: 0, pend: null, pendTimer: null, logs: [], curLog: null
  };
  function pushRing(f) {
    PIPE.ring.push(f);
    PIPE.ringN += f.length;
    var max = PIPE.sr * 0.8;
    while (PIPE.ring.length > 1 && PIPE.ringN - PIPE.ring[0].length >= max) {
      PIPE.ringN -= PIPE.ring.shift().length;
    }
  }
  function ringCopy(ms) {
    var need = Math.floor(PIPE.sr * ms / 1000);
    var out = [], got = 0;
    for (var i = PIPE.ring.length - 1; i >= 0 && got < need; i--) {
      out.unshift(PIPE.ring[i]);
      got += PIPE.ring[i].length;
    }
    return out;
  }
  function pcmWav(chunks, sr) {
    var total = 0, i, j;
    for (i = 0; i < chunks.length; i++) total += chunks[i].length;
    if (!total) return null;
    var buf = new ArrayBuffer(44 + total * 2), v = new DataView(buf);
    function ws(o, str) { for (var k = 0; k < str.length; k++) v.setUint8(o + k, str.charCodeAt(k)); }
    ws(0, "RIFF"); v.setUint32(4, 36 + total * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, "data"); v.setUint32(40, total * 2, true);
    var o = 44;
    for (i = 0; i < chunks.length; i++) {
      var d = chunks[i];
      for (j = 0; j < d.length; j++) {
        var x = Math.max(-1, Math.min(1, d[j]));
        v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7FFF, true);
        o += 2;
      }
    }
    return new Blob([buf], { type: "audio/wav" });
  }
  function onAudio(e) {
    if (!PIPE.sp) return;
    var d = e.inputBuffer.getChannelData(0);
    var frame = new Float32Array(d.length);
    frame.set(d);
    pushRing(frame);
    try { streamFeed(frame); } catch (e) {}
    if (PIPE.rec) {
      PIPE.seg.push(frame);
      if (PIPE.tail) {
        PIPE.tailN += frame.length;
        if (PIPE.tailN >= PIPE.sr * 0.2) commitSeg(PIPE.tailReason || "静音");
      }
    }
  }
  function segLog(o) {
    o.t = Date.now();
    PIPE.logs.push(o);
    if (PIPE.logs.length > 40) PIPE.logs = PIPE.logs.slice(-40);
    try {
      console.log("[CALL-SEG] 时长" + o.dur.toFixed(2) + "s 原因=" + o.reason + " 文本=" + (o.text || "（待识别）"));
    } catch (e) {}
  }
  function beginSeg() {
    if (PIPE.rec) return;
    PIPE.rec = true; PIPE.tail = false; PIPE.tailN = 0; PIPE.silentMs = 0;
    PIPE.seg = ringCopy(300);
    PIPE.segStart = Date.now() - 300;
    PIPE.curLog = { t0: PIPE.segStart, t1: 0, dur: 0, reason: "", text: "" };
  }
  function endSeg(reason) {
    if (!PIPE.rec || PIPE.tail) return;
    PIPE.tail = true; PIPE.tailN = 0; PIPE.tailReason = reason || "静音";
  }
  function commitSeg(reason) {
    if (!PIPE.rec) return;
    if (STREAM.on) {                      /* 流式已经认识过了，不再上传整段 */
      PIPE.rec = false; PIPE.tail = false; PIPE.seg = []; PIPE.tailN = 0;
      PIPE.lastCommitAt = Date.now();
      return;
    }
    var seg = PIPE.seg, t0 = PIPE.segStart;
    PIPE.rec = false; PIPE.tail = false; PIPE.seg = []; PIPE.tailN = 0;
    var total = 0;
    for (var i = 0; i < seg.length; i++) total += seg[i].length;
    var dur = total / PIPE.sr;
    if (dur < 0.3) return;
    var blob = pcmWav(seg, PIPE.sr);
    if (!blob) return;
    var lg = PIPE.curLog || { t0: t0, t1: 0, dur: 0, reason: "", text: "" };
    lg.t1 = Date.now(); lg.dur = dur; lg.reason = reason || "静音";
    PIPE.curLog = null;
    PIPE.lastCommitAt = Date.now();
    segLog(lg);                      /* 先记一条（文本待补），识别完再回填 */
    liveHandle(blob, dur, lg);
  }
  function liveTick() {
    if (!LIVE.running || !L) return;
    if (muted) { PIPE.voiceMs = 0; return; }
    var rms = liveRms();
    PIPE.lastRms = rms;
    var playing = (state === "speaking");
    var k = playing ? 3.0 : 1;
    var voiced = rms > 0.030 * k;
    var quiet = rms < 0.016 * k;
    if (playing) {
      if (voiced) {
        PIPE.voiceMs += 40;
        if (PIPE.voiceMs >= 280) { PIPE.voiceMs = 0; bargeIn(); }
      } else PIPE.voiceMs = 0;
      return;
    }
    if (voiced) {
      PIPE.silentMs = 0;
      if (PIPE.tail) { PIPE.tail = false; PIPE.tailN = 0; }
      if (!PIPE.rec) beginSeg();
    } else if (PIPE.rec) {
      if (quiet) PIPE.silentMs += 40;
      if (!PIPE.tail && PIPE.silentMs >= 650) endSeg("静音0.65s");
    }
  }
  function onSeg() { }
  function liveHandle(blob, dur, lg) {
    dbgReset();
    dbg("rec", "一段 " + Math.round(blob.size / 1024) + "KB / " + dur.toFixed(1) + "s / " + ((lg && lg.reason) || ""));
    setState("thinking");
    VOICE.ready().then(function (p) { if (p) throw new Error(p); return VOICE.transcribe(blob); })
      .then(function (txt) {
        txt = String(txt || "").replace(/\[语音\]/g, "").trim();
        if (lg) { lg.text = txt; }
        dbg("rec", "识别：" + (txt || "（空）"));
        if (!txt) { if (LIVE.running) setState("listening"); return; }
        /* 2 秒内又开口的话，等这一轮说完合并成一条消息 */
        PIPE.pend = PIPE.pend ? (PIPE.pend + " " + txt) : txt;
        scheduleFlush();
        if (LIVE.running) setState("listening");
      })
      .catch(function (e) {
        var m = String((e && e.message) || e);
        if (/abort/i.test(m)) return;
        dbg("rec", "失败：" + m);
        showErr("识别失败：" + m, true);
        if (LIVE.running) setState("listening");
      });
  }
  var LAST_VOICE = null;
  function voiceNote() {
    var v = LAST_VOICE; LAST_VOICE = null;
    if (!v || v.ok) return "";
    return "\n（系统提示：我上一句语音没出声，她那边可能没听见。别当成她听过了，必要时用文字再确认一次。）";
  }
  function scheduleFlush() {
    if (PIPE.pendTimer) { clearTimeout(PIPE.pendTimer); PIPE.pendTimer = null; }
    if (!PIPE.pend) return;
    if (PIPE.rec) return;                      /* 还在说，等这一段 */
    var since = Date.now() - (PIPE.lastCommitAt || 0);
    PIPE.pendTimer = setTimeout(flushSend, since < 1800 ? 600 : 300);
  }
  function flushSend() {
    if (PIPE.pendTimer) { clearTimeout(PIPE.pendTimer); PIPE.pendTimer = null; }
    if (PIPE.rec) {                            /* 又开口了，继续攒 */
      PIPE.pendTimer = setTimeout(flushSend, 600);
      return;
    }
    var txt = String(PIPE.pend || "").trim();
    PIPE.pend = null;
    if (!txt || !L) return;
    pushLine("me", txt);
    var myGen = ++LIVE.gen;
    LIVE.abort = window.AbortController ? new AbortController() : null;
    var pe = Promise.resolve("");
    if (KIND === "video" && window.CALL_HOOK && CALL_HOOK.snapAsync) pe = Promise.resolve(CALL_HOOK.snapAsync()).catch(function () { return ""; });
    var ctx = LINES.slice(0, -1);
    pe.then(function (extra) {
      var vn = voiceNote();
      var sent = txt + (extra || "") + vn;
      if (myGen !== LIVE.gen) return "";
      var started = false;
      function onSent(one) {
        if (myGen !== LIVE.gen) return;
        started = true;
        enqueueSay(one);
      }
      var p2 = (window.CHAT_API && CHAT_API.sendStream)
        ? CHAT_API.sendStream(sent, KIND, ctx, onSent, LIVE.abort && LIVE.abort.signal)
        : CHAT_API.send(sent, KIND, ctx).then(function (r) { onSent(r); return r; });
      return p2.then(function (full) {
        if (myGen !== LIVE.gen) return "";
        var f = String(full || "").trim();
        if (f) pushLine("he", f);
        else if (!started) { setState("listening"); }
        if (f && !started) { logLine("流式回调没触发，整段入队 len=" + f.length); enqueueSay(f); }
        return f;
      });
    }).catch(function (e) {
      var m = String((e && e.message) || e);
      if (/abort/i.test(m)) return;
      showErr("回复失败：" + m, true);
      if (LIVE.running) setState("listening");
    });
  }

  /* 打断：停播 + 取消请求 + 清空待播队列 + 立刻开始收新的一句 */
  function bargeIn() {
    LIVE.gen++;
    SQ.q = []; SQ.busy = false;
    if (LIVE.abort) { try { LIVE.abort.abort(); } catch (e) {} LIVE.abort = null; }
    stopPlayback();
    setState("listening");
    dbg("play", "打断 · 当时 rms=" + (Math.round(PIPE.lastRms * 1000) / 1000) + " · 已播 " + Math.round((Date.now() - (PIPE.sayStart || Date.now()))) + "ms");
    liveHint("被打断了，你说");
    /* 麦克风一直在开，不重新初始化；用户这句继续由 VAD 收，预录缓冲已含开口那段 */
    if (LIVE.running && !PIPE.rec) beginSeg();
  }
  /* 分句播放队列 */
  function enqueueSay(text) {
    var s = String(text || "").trim();
    logLine("enqueueSay len=" + s.length);
    if (!s) return;
    SQ.q.push(s);
    pumpSay();
  }
  function pumpSay() {
    logLine("pumpSay busy=" + SQ.busy + " q=" + SQ.q.length + " L=" + !!L + " tts=" + !!(window.TTS && TTS.speak));
    if (SQ.busy || !SQ.q.length || !L) return;
    if (!window.TTS || !TTS.speak) { logLine("pumpSay 没有 TTS.speak"); return; }
    var s = SQ.q.shift();
    SQ.busy = true;
    PIPE.sayStart = Date.now();
    STREAM.lastFinal = "";
    setState("speaking");
    var gen = LIVE.gen;
    function applyVol() {
      [].forEach.call(document.querySelectorAll("audio"), function (a) {
        try { a.volume = (CFG.vol == null ? 1 : CFG.vol); } catch (e) {}
      });
    }
    applyVol();
    var vt = setInterval(applyVol, 200);
    var pr;
    try { pr = Promise.resolve(speak(s, { quiet: true })); } catch (e) { logLine("pumpSay THROW " + e); pr = Promise.resolve(); }
    function fin() {
      clearInterval(vt);
      SQ.busy = false;
      if (gen !== LIVE.gen) return;
      if (SQ.q.length) pumpSay();
      else if (L && (state === "speaking" || state === "thinking")) setState("listening");
    }
    pr.then(fin, fin);
  }

  /* ---------------- 朗读 ---------------- */
  function cleanForVoice(raw) {
    var t = String(raw || "");
    t = t.replace(/\[语音\]/g, "").replace(/\[表情:[^\]]*\]/g, "").replace(/\[(图片|画面)[^\]]*\]/g, "");
    t = t.replace(/[*_`#>~]+/g, "").replace(/^\s*[-•·]\s*/gm, "");
    try { t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu, ""); } catch (e) {}
    t = t.replace(/（[^（）]{0,40}）/g, "").replace(/\([^()]{0,40}\)/g, "");
    return t.replace(/\s{2,}/g, " ").trim();
  }
  function playWebAudio(url) {
    return fetch(url).then(function (r) {
      var ct = (r.headers && r.headers.get && r.headers.get("content-type")) || "";
      if (!r.arrayBuffer) throw new Error("这个环境不支持读取音频");
      return r.arrayBuffer().then(function (b) { return { buf: b, ct: ct }; });
    }).then(function (o) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("没有 AudioContext");
      var ctx = new AC(); audioCtx = ctx;
      return new Promise(function (res, rej) {
        var done = false;
        var dp = ctx.decodeAudioData(o.buf, function (ab) {
          var src = ctx.createBufferSource(), g = ctx.createGain();
          g.gain.value = (CFG.vol == null ? 1 : CFG.vol); src.buffer = ab; src.connect(g); g.connect(ctx.destination);
          src.onended = function () { if (!done) { done = true; res({ ct: o.ct, dur: ab.duration }); } };
          src.start(0);
        }, function () { if (!done) { done = true; rej(new Error("decodeAudioData 失败")); } });
        if (dp && dp.catch) dp.catch(function () { if (!done) { done = true; rej(new Error("decodeAudioData 失败")); } });
      });
    });
  }

  function speak(text, opt) {
    opt = opt || {};
    var full = String(text || "").trim();
    if (!full) { setState("listening"); return Promise.resolve(); }
    if (!opt.quiet) pushLine("he", full);
    clearErr(); dbgReset();
    var say = cleanForVoice(full);
    dbg("rep", "回复已生成（" + full.length + " 字）");
    if (!say) { dbg("syn", "跳过（过滤后为空）"); setState("listening"); return; }
    if (!window.TTS || !TTS.speak) { dbg("syn", "失败（没有 TTS 模块）"); return; }

    logLine("speak 原文=" + full.slice(0, 40).replace(/\n/g, " ") + " | 清洗后=" + say.slice(0, 40).replace(/\n/g, " "));
    if (window.VOICE && VOICE.release) { try { VOICE.release(); } catch (e) {} }
    stopPlayback();
    nativeAudioMode("normal");
    /* 边播边听：不断麦，靠 liveTick 的 VAD 做打断 */
    if (LIVE.on && !LIVE.running) {
      LIVE_PAUSED = false;
      setTimeout(function () {
        if (L && state === "speaking" && LIVE.on && !LIVE.running) { try { startLive(); } catch (e) {} }
      }, 150);
    }
    setState("speaking");
    var pv = "system";
    try { pv = (window.TTS && TTS.cfg && TTS.cfg.provider) || "system"; } catch (e) {}
    dbg("way", "TTS方法：" + (pv === "system" ? "系统朗读(speechSynthesis)" : pv));
    dbg("syn", "请求中");

    var info = { el: null, url: "", provider: "", mime: "", dur: 0, cur: 0, vol: 1, muted: false, start: 0 };
    var p;
    try {
      var speakAt = Date.now();
      p = TTS.speak(say, function (st) {
        if (!L) return;
        if (st === "speaking") {
          if (!info.start) {
            info.start = Date.now();
            dbg("way", "方式：HTMLAudioElement");
            dbg("play", "播放：开始 · volume=" + (info.el ? info.el.volume : 1));
          }
          if (state !== "speaking") setState("speaking");
        }
        if (st === "idle" && state === "speaking") {
          logLine("onState idle at +" + (Date.now() - speakAt) + "ms");
          if (Date.now() - speakAt > 600) setState("listening");
        }
      }, function (t) {
        info.el = t.el || null; info.url = t.url || ""; info.provider = t.provider || "";
        info0.el = info.el;
        if (info.el && CFG.vol != null) { try { info.el.volume = CFG.vol; } catch (e) {} }
        if (t.dur) info.dur = t.dur;
        if (t.webAudio) { info.wa = true; info.start = Date.now(); dbg("way", t.native ? "方式：原生 MediaPlayer" : "方式：Web Audio（decodeAudioData）"); }
        if (t.el) {
          info.vol = t.el.volume; info.muted = !!t.el.muted;
          try { info.dur = isFinite(t.el.duration) ? t.el.duration : 0; } catch (e) {}
          t.el.addEventListener("loadedmetadata", function () { try { info.dur = isFinite(t.el.duration) ? t.el.duration : 0; } catch (e) {} });
          t.el.addEventListener("timeupdate", function () { info.cur = t.el.currentTime || 0; });
        }
        if (String(info.url).indexOf("data:") === 0) { var u = String(info.url); info.mime = u.slice(5, u.indexOf(";")); }
      });
    } catch (e) {
      dbg("syn", "失败（" + ((e && e.message) || e) + "）"); setState("listening"); return;
    }

    return Promise.resolve(p).then(function () {
      var used = info.start ? (Date.now() - info.start) / 1000 : 0, dur = info.dur || 0, endCur = info.cur || 0;
      dbg("syn", "成功");
      dbg("aud", "音频 " + (info.mime || (info.provider === "system" ? "系统朗读" : "未知 MIME")) + (dur ? " · 时长 " + dur.toFixed(2) + "s" : ""));
      dbg("play", "播放：结束 · currentTime=" + endCur.toFixed(2) + "s · 用时 " + used.toFixed(2) + "s");
      var bad = info.provider === "system" ? used < 0.35 : (dur > 0.5 ? (endCur < dur * 0.5 || used < dur * 0.55) : used < 0.5);
      if (info.wa) bad = false;
      if (bad && info.url && info.provider !== "system") {
        dbg("play", "异常（" + used.toFixed(2) + "s / " + dur.toFixed(2) + "s）→ Web Audio 重试");
        setState("speaking");
        playWebAudio(info.url).then(function (r) {
          dbg("way", "方式：Web Audio（" + (r.ct || "未知") + "）");
          dbg("play", "Web Audio 播放：结束 · " + (r.dur ? r.dur.toFixed(2) + "s" : ""));
          if (L) setState("listening");
        }, function (e) {
          dbg("way", "方式：Web Audio 失败（" + ((e && e.message) || e) + "）");
          showErr("听不到声音：" + ((e && e.message) || e), false);
          if (L) setState("listening");
        });
        return;
      }
      if (bad) { dbg("play", "异常（用时太短）"); showErr("没检测到真正出声（时长 " + dur.toFixed(2) + "s）。", false); }
      LAST_VOICE = { ok: !bad, used: used, dur: dur, at: Date.now() };
      if (L && state === "speaking") setState("listening");
    }, function (e) {
      dbg("syn", "失败（" + String((e && e.message) || e).slice(0, 60) + "）");
      showErr("语音合成失败：" + ((e && e.message) || e), false);
      LAST_VOICE = { ok: false, used: 0, dur: 0, at: Date.now(), why: String((e && e.message) || e).slice(0, 40) };
      setState("listening");
    });
  }

  /* ---------------- 摘要 ---------------- */
  function summarize(rec) {
    var st = S();
    if (!st.callSummary) return Promise.resolve();
    if (!rec || !rec.lines || rec.lines.length < 3) return Promise.resolve();
    if (!st.apiKey || !st.baseUrl) return Promise.resolve();
    var txt = rec.lines.map(function (x) { return (x.who === "me" ? ((st.nick || st.nameMe || "我")) : ((st.nameEn || st.nameHe || "对方"))) + "：" + x.text; }).join("\n");
    var body = {
      model: st.model,
      messages: [
        { role: "system", content: "把下面这段通话整理成两三句客观摘要，供之后的聊天回忆用。只写发生过什么、聊到的话题和情绪，不要评论、不要加标题、不要引号。" },
        { role: "user", content: txt }
      ]
    };
    return fetch(String(st.baseUrl).replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + st.apiKey },
      body: JSON.stringify(body)
    }).then(function (r) { return r.text(); }).then(function (t) {
      var j = JSON.parse(t);
      var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      c = String(c || "").trim();
      if (c && window.CHAT_API && CHAT_API.addMemory) CHAT_API.addMemory("通话摘要：" + c);
    }).catch(function () {});
  }

  /* ---------------- 最小化：通话继续，页面临时隐身 ---------------- */
  var mini = false;
  function minimize() {
    if (!L || mini) return;
    mini = true;
    L.classList.add("cl-min");
    try { if (window.WHALE && WHALE.setMini) WHALE.setMini(true); } catch (e) {}
    try { if (window.WHALE && WHALE.show) WHALE.show(1); } catch (e) {}
    if (window.CHAT_API && CHAT_API.note) { try { CHAT_API.note("通话已最小化，点鲸鱼回来"); } catch (e) {} }
  }
  function runAecProbe() {
    var VS = vsPlugin();
    if (!VS || !VS.aecProbe) { note("这个版本没有自检接口"); return; }
    if (PROBE.busy) return;
    PROBE.busy = true;
    PROBE.was = !!LIVE.on;
    dbg("play", "自检中…（外放，别说话，3秒）");
    note("音频自检中… 外放别说话");
    try { if (window.TTS && TTS.stop) TTS.stop(); } catch (e) {}
    try { stopLive(); } catch (e) {}
    var done = false;
    function finish(r, err) {
      if (done) return;
      done = true;
      PROBE.busy = false;
      if (PROBE.was) { PROBE.was = false; setTimeout(function () { try { startLive(); } catch (e) {} }, 400); }
      if (err) {
        dbg("play", "自检异常：" + ((err && err.message) || err));
        logLine("AECERR " + ((err && err.message) || err));
        note("自检失败");
        try { alert("自检失败：" + ((err && err.message) || err)); } catch (e) {}
        return;
      }
      var o = r || {};
      if (!o.ok) {
        var msg = "自检失败：" + (o.error || "");
        dbg("play", msg); logLine("AECFAIL " + JSON.stringify(o)); note("自检失败");
        try { alert(msg); } catch (e) {}
        return;
      }
      var off = o.off || [], on = o.on || [], i, a = 0, b = 0, na = 0, nb = 0;
      for (i = 2; i < off.length; i++) { a += Number(off[i]) || 0; na++; }
      for (i = 2; i < on.length; i++) { b += Number(on[i]) || 0; nb++; }
      a = na ? a / na : 0; b = nb ? b / nb : 0;
      var cut = a > 0 ? Math.round((1 - b / a) * 100) : 0;
      var head = "AEC=" + (o.aecAvailable ? "有" : "无") + " 回声 rms 关=" + a.toFixed(4) + " 开=" + b.toFixed(4) + " 降幅=" + cut + "%";
      dbg("play", head);
      logLine("AEC " + head);
      logLine("AEC off=" + JSON.stringify(off));
      logLine("AEC on=" + JSON.stringify(on));
      note("自检完成");
      try { alert(head); } catch (e) {}
    }
    /* 再兜一层：12 秒还没回来就当失败，免得界面停在“自检中” */
    PROBE.timer = setTimeout(function () { finish(null, new Error("超时 12s")); }, 12000);
    VS.aecProbe({ ms: 3000 }).then(function (r) {
      if (PROBE.timer) { clearTimeout(PROBE.timer); PROBE.timer = null; }
      finish(r, null);
    }).catch(function (e) {
      if (PROBE.timer) { clearTimeout(PROBE.timer); PROBE.timer = null; }
      finish(null, e);
    });
  }
  var PROBE = { busy: false, was: false, timer: null };
  function restore() {
    if (!mini && !L) return;
    mini = false;
    try { if (window.WHALE && WHALE.setMini) WHALE.setMini(false); } catch (e) {}
    if (!L) { if (window.CALL && CALL.active) open(KIND); return; }
    L.classList.remove("cl-min");
    try { if (window.WHALE && WHALE.setMini) WHALE.setMini(false); } catch (e) {}
  }
  function isMin() { return !!mini; }

  function end() {
    var secs = t0 ? (Date.now() - t0) / 1000 : 0;
    try { if (window.MEMORY && MEMORY.onCallEnd) MEMORY.onCallEnd(); } catch (e) {}
    LIVE.on = false;
    try { stopLive(); } catch (e) {}
    SQ.q = []; SQ.busy = false;
    if (LIVE.abort) { try { LIVE.abort.abort(); } catch (e) {} LIVE.abort = null; }
    try { if (recOn) { recOn = false; VOICE.stopRecord(); } } catch (e) {}
    stopPlayback();
    if (window.VOICE && VOICE.release) { try { VOICE.release(); } catch (e) {} }
    if (tick) { clearInterval(tick); tick = null; }
    var label = (KIND === "video" ? "视频通话 " : "语音通话 ") + fmt(secs);
    var rec = REC; REC = null;
    if (rec) {
      rec.dur = Math.round(secs);
      rec.end = Date.now();
      LOGS.push(rec); if (LOGS.length > 60) LOGS = LOGS.slice(-60);
      saveLogs();
      summarize(rec);
    }
    if (L && L.parentNode) L.parentNode.removeChild(L);
    L = null; state = "idle"; busy = false; recOn = false; lastBlob = null;
    if (window.CALL_HOOK && CALL_HOOK.cleanup) { try { CALL_HOOK.cleanup(); } catch (e) {} }
    mini = false;
    try { if (window.WHALE && WHALE.setMini) WHALE.setMini(false); } catch (e) {}
    window.CALL.active = null;
    try { if (window.WHALECALL) WHALECALL.stop(); } catch (e) {}
    try { if (window.WHALE) WHALE.hide(); } catch (e) {}
    if (window.CHAT_API && CHAT_API.note && rec) CHAT_API.note(label, rec.id);
    else if (window.CHAT_API && CHAT_API.note) CHAT_API.note(label);
  }

  /* ---------------- 记录查看 ---------------- */
  function openRecord(id) {
    loadLogs().then(function () {
      var lg = null;
      for (var i = 0; i < LOGS.length; i++) if (LOGS[i].id === id) lg = LOGS[i];
      if (!lg) { alert("这条记录找不到了"); return; }
      var st = S();
      closeRecord();
      var w = document.createElement("div");
      w.className = "cl-reclay"; w.id = "clrec";
      w.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;width:100%;height:100%;z-index:600;"
        + "background:var(--paper,#fbf3f1);display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"
        + "padding:calc(18px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom));";
      var title = (lg.kind === "video" ? "视频通话 " : "语音通话 ") + fmt(lg.dur || 0);
      w.innerHTML = '<div class="rh"><span>' + esc(title) + '</span><button type="button">关闭</button></div><div class="rl"></div>';
      var rl = w.querySelector(".rl");
      (lg.lines || []).forEach(function (x) {
        var d = document.createElement("div");
        d.innerHTML = '<span class="who">' + esc(x.who === "me" ? ((st.nick || st.nameMe || "我")) : ((st.nameEn || st.nameHe || "对方"))) + '</span>' + esc(String(x.text || "").replace(/\[语音\]/g, ""));
        rl.appendChild(d);
      });
      if (!(lg.lines || []).length) rl.innerHTML = '<div style="color:var(--soft)">这次通话没有文字记录。</div>';
      w.querySelector(".rh button").onclick = closeRecord;
      document.body.appendChild(w);
    });
  }
  function closeRecord() { var o = document.getElementById("clrec"); if (o) o.remove(); }

  /* ---------------- 设置 ---------------- */
  function settingsHtml() {
    var st = S();
    return '<label>通话</label><div class="ttsbox">' +
      '<div class="ttsline"><label>通话提示词</label></div>' +
      '<textarea id="clPrompt" rows="3" style="width:100%;box-sizing:border-box">' + esc(st.callPrompt || "") + '</textarea>' +
      '<div class="ttsline"><label></label><span class="ttsms">可用 {{用户}} 与 {{角色}} 代表双方</span></div>' +
      '<div class="ttsline"><label>通话开场白</label></div>' +
      '<textarea id="clIntro" rows="2" style="width:100%;box-sizing:border-box" placeholder="留空则不播放">' + esc(st.callIntro || "") + '</textarea>' +
      '<div class="ttsline"><label>结束后摘要</label><input type="checkbox" id="clSum"' + (st.callSummary ? " checked" : "") + '><span class="ttsms">把通话内容摘要记进记忆（不显示在聊天里）</span></div>' +
      '<div class="ttsline"><label>连续对话</label></div>' +
      '<div class="ttsline"><label></label><span class="ttsms">通话界面里那个「点按 / 连续 · 开」就是持续监听，默认关闭。开着的时候麦克风一直收音：<b>视频外放时会把视频声音一起录进去</b>，戴耳机更合适。</span></div>' +
      '<div class="ttsline"><label>调试信息</label><input type="checkbox" id="clDbg"' + (st.callDebug ? " checked" : "") + '><span class="ttsms">在通话界面显示播放诊断</span></div>' +
      '<div class="ttsline"><label>语音单次上限</label><input id="clV" type="number" min="1" max="180" value="' + (CFG.voiceLimit || 30) + '"><span class="ttsms">分钟</span></div>' +
      '<div class="ttsline"><label>视频单次上限</label><input id="clW" type="number" min="1" max="180" value="' + (CFG.videoLimit || 20) + '"><span class="ttsms">分钟</span></div>' +
      '<div class="ttsline"><label>画面识别</label><select id="clSnap">' +
        '<option value="sentence"' + (CFG.snapMode === "sentence" ? " selected" : "") + '>每次说完截一帧</option>' +
        '<option value="10s"' + (CFG.snapMode === "10s" ? " selected" : "") + '>每 10 秒一帧</option>' +
        '<option value="off"' + (CFG.snapMode === "off" ? " selected" : "") + '>关闭</option>' +
      '</select></div>' +
      '</div>';
  }
  function bind(root) {
    var v = root.querySelector("#clV"), w = root.querySelector("#clW"), sn = root.querySelector("#clSnap");
    var pr = root.querySelector("#clPrompt"), it = root.querySelector("#clIntro");
    var su = root.querySelector("#clSum"), dg = root.querySelector("#clDbg");
    if (!v) return;
    var st = S();
    function collect() {
      var a = parseInt(v.value, 10), b = parseInt(w.value, 10);
      CFG.voiceLimit = (!isNaN(a) && a > 0) ? a : 30;
      CFG.videoLimit = (!isNaN(b) && b > 0) ? b : 20;
      CFG.snapMode = sn ? sn.value : "sentence";
      return save();
    }
    function collectSet() {
      st.callPrompt = pr ? pr.value : st.callPrompt;
      st.callIntro = it ? it.value : st.callIntro;
      st.callSummary = su ? !!su.checked : true;
      st.callDebug = dg ? !!dg.checked : false;
      if (window.CHAT_API && CHAT_API.saveSettings) return CHAT_API.saveSettings();
      return Promise.resolve();
    }
    v.addEventListener("input", collect);
    w.addEventListener("input", collect);
    if (sn) sn.addEventListener("change", collect);
    if (pr) pr.addEventListener("input", collectSet);
    if (it) it.addEventListener("input", collectSet);
    if (su) su.addEventListener("change", collectSet);
    if (dg) dg.addEventListener("change", collectSet);
    load();
  }

  /* ---------------- 视频 ---------------- */
  var HK = { stream: null, el: null, wrap: null, camOn: true, facing: "user", last: 0, ox: 0, oy: 0 };
  function stopCam() {
    if (HK.stream) { try { HK.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} HK.stream = null; }
    if (HK.el) { try { HK.el.srcObject = null; } catch (e) {} }
  }
  function camUI(on) {
    HK.camOn = !!on;
    if (HK.wrap) HK.wrap.classList.toggle("off", !on);
    var b = L && L.querySelector('[data-b=cam]');
    if (b) b.classList.toggle("on", on);
  }
  function startCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camUI(false); return Promise.resolve(); }
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: HK.facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then(function (st2) {
        HK.stream = st2;
        if (HK.el) { HK.el.srcObject = st2; var p = HK.el.play(); if (p && p.catch) p.catch(function () {}); }
        if (HK.wrap) HK.wrap.classList.toggle("front", HK.facing === "user");
        camUI(true);
      }).catch(function (e) { camUI(false); showErr("需要相机权限：设置 → 应用 → 权限 → 相机", false); });
  }
  window.CALL_HOOK = function (layer, kind) {
    if (kind !== "video") return;
    HK.last = 0; HK.ox = 0; HK.oy = 0;
    var wrap = document.createElement("div");
    wrap.className = "cl-vwrap front";
    wrap.innerHTML = '<video autoplay playsinline muted></video><span class="cl-voff">摄像头已关闭</span>';
    layer.appendChild(wrap);
    HK.wrap = wrap; HK.el = wrap.querySelector("video");
    var drag = false, sx = 0, sy = 0, bx = 0, by = 0;
    wrap.addEventListener("pointerdown", function (e) { drag = true; sx = e.clientX; sy = e.clientY; bx = HK.ox; by = HK.oy; try { wrap.setPointerCapture(e.pointerId); } catch (err) {} });
    wrap.addEventListener("pointermove", function (e) {
      if (!drag) return;
      HK.ox = bx + (e.clientX - sx); HK.oy = by + (e.clientY - sy);
      wrap.style.transform = "translate(" + HK.ox + "px," + HK.oy + "px)";
    });
    wrap.addEventListener("pointerup", function () { drag = false; });
    wrap.addEventListener("pointercancel", function () { drag = false; });
    startCam();
  };
  window.CALL_HOOK.toggleCam = function () {
    if (HK.camOn) { stopCam(); camUI(false); } else startCam();
    try {
      var cb = L && L.querySelector('[data-b=cam]');
      if (cb) { cb.innerHTML = HK.camOn ? CAM : CAMOFF; cb.classList.toggle("on", !!HK.camOn); }
    } catch (e) {}
  };
  window.CALL_HOOK.flip = function () {
    HK.facing = HK.facing === "user" ? "environment" : "user";
    if (!HK.camOn) { if (HK.wrap) HK.wrap.classList.toggle("front", HK.facing === "user"); return; }
    stopCam(); startCam();
  };
  window.CALL_HOOK.snapAsync = function () {
    if (!HK.camOn || !HK.el || !HK.stream) return Promise.resolve("");
    var mode = CFG.snapMode || "sentence";
    if (mode === "off") return Promise.resolve("");
    if (mode === "10s" && (Date.now() - HK.last) < 10000) return Promise.resolve("");
    if (!window.VISION || !VISION.ask) return Promise.resolve("");
    var vw = HK.el.videoWidth, vh = HK.el.videoHeight;
    if (!vw || !vh) return Promise.resolve("");
    HK.last = Date.now();
    var k = Math.min(1, 768 / Math.max(vw, vh));
    var c = document.createElement("canvas");
    c.width = Math.round(vw * k); c.height = Math.round(vh * k);
    try { c.getContext("2d").drawImage(HK.el, 0, 0, c.width, c.height); } catch (e) { return Promise.resolve(""); }
    return VISION.ask(c.toDataURL("image/jpeg", 0.7), "请用一句话描述画面中的人物状态、表情和环境").then(function (t) {
      t = String(t || "").trim();
      return t ? " [画面：" + t + "]" : "";
    }, function () { return ""; });
  };
  window.CALL_HOOK.cleanup = function () { stopCam(); HK.wrap = null; HK.el = null; HK.ox = 0; HK.oy = 0; HK.last = 0; };

  load();
  window.CALL = {
    active: null,
    talk: talk,
    minimize: minimize,
    restore: restore,
    isMin: isMin,
    live: function () { return !!LIVE.on; },
    toggleLive: function () {
      try { if (LIVE.btn) LIVE.btn.click(); } catch (e) {}
      return !!LIVE.on;
    },
    openVoice: function () { open("voice"); },
    openVideo: function () { open("video"); },
    openRecord: openRecord,
    getAllLogs: function () { return LOGS; },
    liveLogs: function () { return PIPE.logs; },
    cfg: CFG,
    settingsHtml: settingsHtml,
    bind: bind,
    close: function () { end(); },
    promptText: function () {
      if (!window.CALL || !CALL.active) return "";
      var p = String(S().callPrompt || "").trim();
      if (p) return "【现在的场景】" + tpl(p);
      return "【现在的场景】现在是语音通话，请用一两句简短、口语化的话回应，不要使用表情符号、列表或格式符号。";
    }
  };
})();