/* onboard.js — 首次启动引导（三步），只出现一次；设置里可再打开 */
(function () {
  "use strict";
  var STEP = 0, W = null;

  function css() {
    if (document.getElementById("obcss")) return;
    var s = document.createElement("style");
    s.id = "obcss";
    s.textContent =
      ".ob{position:fixed;inset:0;z-index:600;background:var(--paper,#fbf3f1);display:flex;flex-direction:column;box-sizing:border-box;padding:calc(28px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom));color:var(--ink,#3a342d);overflow-y:auto}" +
      ".ob h2{font-size:19px;font-weight:400;letter-spacing:.06em;margin:0 0 6px}" +
      ".ob .sub{font-size:12.5px;color:var(--soft,#6a625a);line-height:1.7;margin-bottom:20px}" +
      ".ob .f{margin-bottom:16px}" +
      ".ob label{display:block;font-size:12.5px;color:var(--soft,#6a625a);margin-bottom:6px;letter-spacing:.04em}" +
      ".ob input[type=text],.ob input[type=password],.ob textarea{width:100%;box-sizing:border-box;font:inherit;font-size:14px;color:var(--ink,#3a342d);background:var(--paper2,#f4f0ea);border:1px solid var(--line,#d9cdb8);border-radius:10px;padding:10px 12px;outline:none}" +
      ".ob textarea{resize:vertical;min-height:88px;line-height:1.6}" +
      ".ob .ava{display:flex;align-items:center;gap:14px}" +
      ".ob .ava img{width:64px;height:64px;border-radius:50%;object-fit:cover;background:var(--paper2,#f4f0ea)}" +
      ".ob .ava button{padding:7px 14px;border:1px solid var(--line,#d9cdb8);border-radius:16px;background:transparent;color:var(--accent,#a9543f);font-size:12.5px}" +
      ".ob .row{display:flex;gap:12px;margin-top:auto;padding-top:24px}" +
      ".ob .row button{flex:1;padding:13px 0;border-radius:12px;font-size:14.5px;border:1px solid var(--accent,#a9543f);background:transparent;color:var(--accent,#a9543f)}" +
      ".ob .row button.pri{background:var(--accent,#a9543f);color:#fff}" +
      ".ob .row button.skip{border-color:transparent;color:var(--soft,#6a625a);flex:.7}" +
      ".ob .dots{display:flex;gap:6px;justify-content:center;margin-bottom:18px}" +
      ".ob .dots i{width:6px;height:6px;border-radius:50%;background:var(--line,#d9cdb8)}" +
      ".ob .dots i.on{background:var(--accent,#a9543f)}" +
      ".ob .msg{font-size:12px;color:#b4574f;min-height:1em;margin-top:8px}";
    document.head.appendChild(s);
  }

  function st() { return (window.CHAT_API && CHAT_API.settings) ? CHAT_API.settings() : null; }
  function save() { return (window.CHAT_API && CHAT_API.saveSettings) ? CHAT_API.saveSettings() : Promise.resolve(); }
  function el(tag, cls, html) { var d = document.createElement(tag); if (cls) d.className = cls; if (html != null) d.innerHTML = html; return d; }

  function avatarPicker(cur, onPick) {
    var box = el("div", "ava");
    var img = el("img"); img.src = cur || "";
    var b = el("button", null, "选择图片");
    var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.style.display = "none";
    box.appendChild(img); box.appendChild(b); box.appendChild(inp);
    b.onclick = function () { inp.click(); };
    inp.onchange = function () {
      var f = inp.files && inp.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          var c = document.createElement("canvas"), s0 = Math.min(im.width, im.height);
          c.width = 256; c.height = 256;
          var g = c.getContext("2d");
          g.drawImage(im, (im.width - s0) / 2, (im.height - s0) / 2, s0, s0, 0, 0, 256, 256);
          var d = c.toDataURL("image/jpeg", 0.85);
          img.src = d; onPick(d);
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(f);
    };
    return box;
  }

  function render() {
    var S = st(); if (!S) return;
    if (W) W.remove();
    W = el("div", "ob");
    var d = el("div", "dots", "<i class='" + (STEP === 0 ? "on" : "") + "'></i><i class='" + (STEP === 1 ? "on" : "") + "'></i><i class='" + (STEP === 2 ? "on" : "") + "'></i>");
    W.appendChild(d);

    if (STEP === 0) {
      W.appendChild(el("h2", null, "先认识一下你"));
      W.appendChild(el("div", "sub", "这些只保存在这台手机上，不会上传。"));
      var f1 = el("div", "f"); f1.appendChild(el("label", null, "我的名字"));
      var i1 = document.createElement("input"); i1.type = "text";
      i1.value = S.nameMe && S.nameMe !== "我" ? S.nameMe : "";
      i1.placeholder = "怎么称呼你";
      f1.appendChild(i1); W.appendChild(f1);
      var f2 = el("div", "f"); f2.appendChild(el("label", null, "我的头像"));
      f2.appendChild(avatarPicker(S.avatarMe, function (d2) { S.avatarMe = d2; }));
      W.appendChild(f2);
      var row = el("div", "row");
      var next = el("button", "pri", "下一步");
      next.onclick = function () {
        S.nameMe = (i1.value || "").trim() || "我";
        save().then(function () { STEP = 1; render(); });
      };
      row.appendChild(next); W.appendChild(row);
    } else if (STEP === 1) {
      W.appendChild(el("h2", null, "聊聊对方"));
      W.appendChild(el("div", "sub", "角色设定可以稍后再写，先填名字也行。"));
      var g1 = el("div", "f"); g1.appendChild(el("label", null, "对方的名字"));
      var j1 = document.createElement("input"); j1.type = "text"; j1.value = S.nameHe || ""; j1.placeholder = "怎么称呼对方";
      g1.appendChild(j1); W.appendChild(g1);
      var g2 = el("div", "f"); g2.appendChild(el("label", null, "对方的头像"));
      g2.appendChild(avatarPicker(S.avatarHe, function (d3) { S.avatarHe = d3; }));
      W.appendChild(g2);
      var g3 = el("div", "f"); g3.appendChild(el("label", null, "角色设定（可跳过）"));
      var t1 = document.createElement("textarea");
      t1.value = S.persona || "";
      t1.placeholder = "例如：{{角色}}说话简短、有点毒舌，但会记得{{用户}}说过的小事。";
      g3.appendChild(t1); W.appendChild(g3);
      var row2 = el("div", "row");
      var skip = el("button", "skip", "跳过");
      skip.onclick = function () { S.nameHe = (j1.value || "").trim() || "对方"; save().then(function () { STEP = 2; render(); }); };
      var next2 = el("button", "pri", "下一步");
      next2.onclick = function () {
        S.nameHe = (j1.value || "").trim() || "对方";
        S.persona = t1.value || "";
        save().then(function () { STEP = 2; render(); });
      };
      row2.appendChild(skip); row2.appendChild(next2); W.appendChild(row2);
    } else {
      W.appendChild(el("h2", null, "接上模型（可跳过）"));
      W.appendChild(el("div", "sub", "任何 OpenAI 兼容接口都行。现在不填，之后在设置里也能补。"));
      function field(label, key, ph, type) {
        var f = el("div", "f"); f.appendChild(el("label", null, label));
        var i = document.createElement("input"); i.type = type || "text"; i.value = S[key] || ""; i.placeholder = ph || "";
        f.appendChild(i); W.appendChild(f); return i;
      }
      var u = field("接口地址", "baseUrl", "https://api.example.com/v1");
      var m = field("模型名", "model", "gpt-4o-mini");
      var k = field("API Key", "apiKey", "sk-...", "password");
      var msg = el("div", "msg", "");
      W.appendChild(msg);
      var row3 = el("div", "row");
      var fin = el("button", "pri", "开始聊天");
      fin.onclick = function () {
        S.baseUrl = (u.value || "").trim() || S.baseUrl;
        S.model = (m.value || "").trim() || S.model;
        S.apiKey = (k.value || "").trim();
        S.onboarded = true;
        save().then(function () { done(); });
      };
      var sk2 = el("button", "skip", "跳过");
      sk2.onclick = function () { S.onboarded = true; save().then(done); };
      row3.appendChild(sk2); row3.appendChild(fin); W.appendChild(row3);
    }
    (document.querySelector("#app") || document.body).appendChild(W);
  }

  function done() { if (W) { W.remove(); W = null; } try { location.reload(); } catch (e) {} }
  function run(force) {
    css();
    var S = st();
    if (!S) return false;
    if (!force && S.onboarded) return false;
    STEP = 0; render();
    return true;
  }
  window.ONBOARD = { run: run };

  var tries = 0;
  var t = setInterval(function () {
    tries++;
    if (window.CHAT_API && CHAT_API.settings && CHAT_API.settings()) { clearInterval(t); run(false); }
    else if (tries > 40) clearInterval(t);
  }, 150);
})();