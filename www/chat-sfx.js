/* chat-sfx.js — 消息音效（独立 IIFE，只暴露 window.Sfx）
 * 不用音频文件：用 WebAudio 现场合成，发送是一声轻轻的「啵」，收到是两个音的小铃，出错是一声低音。
 * 开关和音量存在 chat/sfx.json。
 *
 *   Sfx.load()               mount() 里读取（返回 Promise）
 *   Sfx.send() / recv() / err()
 *   Sfx.settingsHtml()       放进设置页表单
 *   Sfx.bindSettings(root)   设置页 innerHTML 写完之后调用
 */
(function () {
  "use strict";
  var FS = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  function rd(p) {
    if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; });
    try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); }
  }
  function wr(p, s) {
    if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(p, s); } catch (e) {}
    return Promise.resolve();
  }
  var FILE = "chat/sfx.json";
  var S = { on: true, vol: 100 }; // vol 0–100
  var ctx = null;

  function ac() {
    try {
      if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
      if (ctx.state === "suspended" && ctx.resume) ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  // 一个音：f0 起、可滑到 f1，淡入 12ms 后指数衰减
  function tone(f0, f1, at, dur, peak) {
    var c = ac(); if (!c) return;
    var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * (S.vol / 100)), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function muted() { return !!(window.VOICE && VOICE.isBlocked && VOICE.isBlocked()); }
  function mute() { try { if (ctx && ctx.state === "running" && ctx.suspend) ctx.suspend(); } catch (e) {} }
  function send() { if (!S.on || muted()) return; tone(520, 780, 0, 0.11, 0.22); tone(1040, 1560, 0, 0.08, 0.05); }
  function recv() { if (!S.on || muted()) return; tone(784, 0, 0, 0.35, 0.2); tone(1175, 0, 0.11, 0.5, 0.17); tone(1568, 0, 0.11, 0.3, 0.03); }
  function err() { if (!S.on || muted()) return; tone(220, 180, 0, 0.28, 0.2); }

  function css() {
    if (document.getElementById("sfx-css")) return;
    var s = document.createElement("style"); s.id = "sfx-css";
    s.textContent =
      ".sfxline{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:16px;min-height:36px;cursor:pointer}" +
      ".sfxline .sfx-lb{font-size:12px;letter-spacing:.08em;color:var(--soft);margin:0}" +
      ".sfxline .sfx-rt{display:flex;align-items:center;gap:12px}" +
      ".cf input[type=range]{border:0;padding:0;accent-color:var(--accent)}";
    document.head.appendChild(s);
  }
  function load() {
    css();
    return rd(FILE).then(function (s) {
      try { var d = JSON.parse(s); if (d && typeof d === "object") S = { on: d.on !== false, vol: typeof d.vol === "number" ? d.vol : 100 }; } catch (e) {}
    });
  }
  function save() { return wr(FILE, JSON.stringify(S)); }

  function settingsHtml() {
    return '<label class="sfxline" for="sfxt"><span class="sfx-lb">消息音效</span><span class="sfx-rt"><span class="sw"><input id="sfxt" type="checkbox"' + (S.on ? " checked" : "") + '><span class="swk"></span></span><button id="sfxp" type="button" class="spk" aria-label="试听"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M4 9.5v5h3.5L13 18.5v-13L7.5 9.5H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/><path d="M18.8 6.6a7 7 0 0 1 0 10.8"/></svg></button></span></label>' +
      '<label>音量</label><input id="sfxv" type="range" min="0" max="100" value="' + S.vol + '">';
  }
  function bindSettings(root) {
    var t = root.querySelector("#sfxt"); if (!t) return;
    t.onchange = function () { S.on = t.checked; save(); };
    root.querySelector("#sfxp").onclick = function (e) { if (e) { e.preventDefault(); e.stopPropagation(); } var was = S.on; S.on = true; send(); setTimeout(recv, 260); S.on = was; };
    var v = root.querySelector("#sfxv");
    v.onchange = function () { S.vol = +v.value; save(); };
  }

  window.Sfx = { load: load, send: send, recv: recv, err: err, mute: mute, muted: muted, settingsHtml: settingsHtml, bindSettings: bindSettings };
})();
