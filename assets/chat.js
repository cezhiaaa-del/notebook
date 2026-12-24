/* chat.js — 与助手聊天（OpenAI 兼容接口，非流式）
 * 用法：Chat.mount(容器元素)
 * 数据：chat/settings.json（含 API Key，只存在应用私有目录）、chat/history.json
 * 版式：与旧版一致（.cbar / .cl / .ci / .cf 单列表单），只追加人设与记忆两栏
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
  function jp(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { var A = String.fromCharCode(38), Q = String.fromCharCode(34); s = String(s == null ? "" : s); return s.split(A).join(A + "amp;").split("<").join(A + "lt;").split(">").join(A + "gt;").split(Q).join(A + "quot;"); }

  function clean(s){return s.replace(/\\(["'])/g,function(_,c){return c;})}
var SET = {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    apiKey: "",
    nameMe: "我",
    nameHe: "助手",
    persona: "",
    personaMe: "",
    avatarMe: "",
    avatarHe: "",
    memory: []
  };
  var HIST = [], ERR = "", busy = false, loaded = false;
  function saveSet() { return wr("chat/settings.json", JSON.stringify(SET)); }
  function saveHist() { return wr("chat/history.json", JSON.stringify(HIST.slice(-500))); }

  /* ---------------- 样式：沿用你给的 chat-css.js，末尾追加记忆栏 ---------------- */
  function css() {
    var old = document.getElementById("chat-css");
    if (old) old.remove();
    var s = document.createElement("style");
    s.id = "chat-css";
    s.textContent =
      "#app{--paper:#faf7f2;--paper2:#f4f0ea;--ink:#3a342d;--soft:#6a625a;--accent:#a9543f;--line:#d9cdb8}" +
      "body.night #app{--paper:#241f19;--paper2:#2b251e;--ink:#e9dfcd;--soft:#a89f90;--accent:#c0715c;--line:rgba(233,223,205,.2)}" +
      ".cbar,.cl,.ci,.cf{background:var(--paper);color:var(--ink)}" +
      ".cbar{position:relative;display:flex;align-items:center;justify-content:space-between;padding:10px 14px 8px;border-bottom:1px solid var(--line)}" +
      ".cbar h1{position:absolute;left:50%;transform:translateX(-50%);margin:0;pointer-events:none;font-size:17px;font-weight:500;letter-spacing:.24em;text-indent:.24em}" +
      ".cbar button{color:var(--accent);font-size:14px;letter-spacing:.08em}" +
      ".cl{flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}" +
      ".m{max-width:84%;width:fit-content;padding:10px 14px 11px;white-space:pre-wrap;word-break:break-word;line-height:1.8;font-size:15px}" +
      ".m.a{align-self:flex-start;background:var(--paper2);border:1px solid var(--line);border-radius:3px 12px 12px 12px}" +
      ".m.a::before{content:'';display:none}" +
      ".m.u{align-self:flex-end;background:var(--accent);color:#fff;border-radius:12px 3px 12px 12px}" +
      "body.night .m.u{color:#241f19}" +
      ".m.e{align-self:center;max-width:92%;padding:8px 12px;font-size:12px;letter-spacing:.04em;line-height:1.7;color:var(--soft);text-align:center;border:1px dashed var(--line);border-radius:8px;background:transparent}" +
      ".m.e button{margin-top:6px;padding:2px 4px;color:var(--accent);border-bottom:1px solid var(--accent)}" +
      ".ci{display:flex;gap:10px;align-items:flex-end;padding:8px 14px 14px;border-top:1px solid var(--line)}" +
      ".ci textarea{flex:1;min-width:0;max-height:120px;resize:none;font:inherit;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px;outline:none}" +
      ".ci button{flex:none;width:50px;height:50px;padding:0;border:1px solid var(--accent);border-radius:50%;color:var(--accent);font-size:12px}" +
      ".ci textarea:focus,.cf input:focus{border-bottom-color:var(--accent)}" +
      "::placeholder{color:var(--soft);opacity:.6}" +
      ".cf{flex:1;overflow:auto;padding:10px 20px 28px;display:flex;flex-direction:column;gap:4px}" +
      ".cf label{margin-top:14px;font-size:12px;letter-spacing:.08em;color:var(--soft)}" +
      ".cf input{flex:none;width:100%;box-sizing:border-box;font:inherit;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px;outline:none}" +
      ".cf textarea{flex:none;width:100%;box-sizing:border-box;font:inherit;color:var(--ink);background:var(--paper2);border:1px solid var(--line);border-radius:4px;padding:10px 12px;resize:none;outline:none}" +
      ".cf .row{display:flex;gap:12px;margin-top:20px}" +
      ".cf .row button{padding:9px 18px;border:1px solid var(--accent);border-radius:4px;color:var(--accent);letter-spacing:.08em}" +
      /* ---- 升级：点阵纸、出场动画、按钮状态、修小毛病 ---- */
      ".cl{background-image:radial-gradient(circle,var(--dot) 1px,transparent 1.4px);background-size:18px 18px}" +
      "#app{--dot:rgba(212,198,175,.5)}" +
      "body.night #app{--dot:rgba(233,223,205,.12)}" +
      ".cl .mrow:last-child{animation:cin .22s ease both}" +
      "@keyframes cin{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}" +
      ".m.a{box-shadow:0 1px 0 var(--line),0 10px 18px -14px rgba(58,52,45,.45)}" +
      ".m.u{box-shadow:0 10px 18px -12px rgba(169,84,63,.5)}" +
      "body.night .m.a{box-shadow:0 1px 0 var(--line),0 10px 18px -14px rgba(0,0,0,.55)}" +
      "body.night .m.u{box-shadow:none}" +
      ".ci button{transition:opacity .16s,transform .1s,background .16s,color .16s}" +
      ".ci button:active{transform:scale(.94);background:var(--accent);color:#fff}" +
      ".ci textarea:placeholder-shown+button{opacity:.42}" +
      ".m.e:empty{display:none}" +
      ".cf .row #sv{background:var(--accent);color:#fff;border-color:var(--accent)}" +
      "body.night .cf .row #sv{color:#241f19}" +
      ".cf .row #cl2{color:var(--soft);border-color:var(--line)}" +
      "body:has(.cbar){background:#faf7f2}" +
      "body.night:has(.cbar){background:#241f19}" +
      ".avs{display:flex;gap:20px;padding:6px 0 2px}" +
      ".avp{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11px;letter-spacing:.08em;color:var(--soft)}" +
      ".avp img{width:58px;height:58px;border-radius:50%;object-fit:cover;border:1px solid var(--line);background:var(--paper2)}" +
      ".avp:active img{opacity:.65}" +
      /* ---- 记忆栏与提示字 ---- */
      ".cf .mem{display:flex;flex-direction:column;gap:0;margin-top:2px}" +
      ".cf .mi{display:flex;align-items:flex-start;gap:8px;padding:7px 0;border-bottom:1px dashed var(--line);font-size:14px;line-height:1.7}" +
      ".cf .mi span{flex:1;min-width:0;word-break:break-word}" +
      ".cf .mi button{flex:none;color:var(--soft);font-size:13px;padding:0 4px;opacity:.7}" +
      ".cf .mi button:active{color:var(--accent)}" +
      ".cf .mempty{font-size:13px;color:var(--soft);opacity:.7;padding:6px 0}" +
      ".cf .madd{display:flex;gap:8px;margin-top:10px}" +
      ".cf .madd input{flex:1;min-width:0;width:auto}" +
      ".cf .madd button{flex:none;padding:0 14px;border:1px solid var(--accent);border-radius:4px;color:var(--accent);font-size:14px}" +
      ".cf .wbtn{display:block;width:100%;margin-top:8px;padding:8px 0;border:1px dashed var(--line);border-radius:4px;color:var(--soft);font-size:13px;letter-spacing:.06em}" +
      ".cf .wbtn:active{color:var(--accent);border-color:var(--accent)}" +
      ".mrow{display:flex;align-items:flex-start;gap:9px;max-width:86%}" +
      ".mrow.a{align-self:flex-start}" +
      ".mrow.u{align-self:flex-end;flex-direction:row-reverse}" +
      ".mrow .av{flex:none;width:40px;height:40px;border-radius:50%;object-fit:cover;border:1px solid var(--line);background:var(--paper2);margin-top:2px}" +
      ".mrow .mc{display:flex;flex-direction:column;min-width:0;max-width:100%}" +
      ".mc.u{align-items:flex-end}" +
      ".mc.a{align-items:flex-start}" +
      ".nm{margin:0 5px 4px;font-size:11px;letter-spacing:.14em;color:var(--soft)}" +
      ".mts{font-size:11px;letter-spacing:.06em;color:var(--soft);opacity:.65;margin:3px 6px 0;width:100%}" +
      ".mc.u .mts{text-align:right}.mc.a .mts{text-align:left}" +
      ".m pre.code{position:relative;margin:9px 0 2px;padding:11px 12px;border-radius:8px;background:rgba(0,0,0,.055);overflow-x:auto;white-space:pre;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.65;-webkit-overflow-scrolling:touch}" +
      ".m.u pre.code{background:rgba(255,255,255,.16)}" +
      ".m pre.code code{font:inherit;white-space:pre;background:none;padding:0}" +
      ".m pre.code .cp{position:absolute;top:5px;right:5px;padding:1px 7px;font-size:11px;line-height:1.7;border:1px solid currentColor;border-radius:4px;color:var(--soft);opacity:.6;background:var(--paper);font-family:inherit}" +
      ".m.u pre.code .cp{color:#fff;background:transparent;opacity:.75}" +
      ".m pre.code .cp:active{opacity:1}" +
      ".mrow.a .nm{color:var(--accent);opacity:.85}" +
      ".mrow.u .nm{text-align:right}" +
      ".mc .m{max-width:100%;min-width:0;flex:0 1 auto}" +
      ".dots{display:inline-flex;gap:3px;align-items:center;height:1.1em}" +
      ".dots span{display:inline-block;width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.55;animation:db 1.2s ease-in-out infinite}" +
      ".dots span:nth-child(2){animation-delay:.2s}" +
      ".dots span:nth-child(3){animation-delay:.4s}" +
      "@keyframes db{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-6px)}}" +
      ".cf .sm{font-size:12px;color:var(--soft);text-align:center;min-height:1em;margin-top:10px;letter-spacing:.04em}";
    document.head.appendChild(s);
  }

  function ava(who) {
    var v = who === "me" ? SET.avatarMe : SET.avatarHe;
    return v || ("media/ava_" + (who === "me" ? "me" : "he") + ".jpg");
  }
  function pickAvatar(who, done) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.style.display = "none";
    document.body.appendChild(inp);
    inp.onchange = function () {
      var f = inp.files ? inp.files[0] : null;
      if (!f) { inp.remove(); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement("canvas"), s0 = Math.min(img.width, img.height);
          c.width = 256; c.height = 256;
          var g = c.getContext("2d");
          if (!g) { inp.remove(); return; }
          g.drawImage(img, (img.width - s0) / 2, (img.height - s0) / 2, s0, s0, 0, 0, 256, 256);
          var d = c.toDataURL("image/jpeg", 0.85);
          if (who === "me") SET.avatarMe = d; else SET.avatarHe = d;
          saveSet().then(function () { inp.remove(); if (done) done(); }, function () { inp.remove(); });
        };
        img.onerror = function () { inp.remove(); };
        img.src = fr.result;
      };
      fr.readAsDataURL(f);
    };
    inp.click();
  }

  /* ---------------- 提示词：角色 + 我 + 记忆 ---------------- */
  function buildSystem() {
    var out = [];
    var p = (SET.persona || "").trim();
    if (p) out.push(p);
    var me = (SET.personaMe || "").trim();
    if (me) out.push("【关于我】\n" + me);
    var mem = (SET.memory || []).filter(function (m) { return m && m.text; });
    if (mem.length) {
      out.push("【你本来就记得的事】\n" + mem.slice(-80).map(function (m) { return "· " + m.text; }).join("\n"));
    }
    if (!out.length) return "";
    out.push("（你叫「" + (SET.nameHe || "助手") + "」，她叫「" + (SET.nameMe || "我") + "」。以上是你心里本来就在的东西。聊天时让它自然渗在语气和回应里，不要逐条复述，也不要提到「记忆」「设定」这类词。）");
    return out.join("\n\n");
  }

  function mount(root, opt) {
    css();
    opt = opt || {};
    var p = loaded ? Promise.resolve() : Promise.all([rd("chat/settings.json"), rd("chat/history.json")]).then(function (r) {
      var s = jp(r[0], {});
      for (var k in s) SET[k] = s[k];
      if (!Array.isArray(SET.memory)) SET.memory = [];
      SET.memory = SET.memory.filter(function (m) { return m && m.text; });
      HIST = jp(r[1], []);
      if (!Array.isArray(HIST)) HIST = [];
      loaded = true;
    });
    p.then(function () { return window.ChatBg ? ChatBg.load() : null; }).then(function () { return window.Sfx ? Sfx.load() : null; }).then(function () { chat(root, opt); });
  }

  /* ---------------- 聊天（旧版结构） ---------------- */
  function chat(root, opt) {
    root.innerHTML = '<div class="cbar" style="justify-content:flex-end"><h1>'+ esc(SET.nameHe || '助手') + '</h1><button id="cs" aria-label="设置">⚙</button></div>' +
      '<div class="cl" id="cl"></div><div class="ci"><textarea id="ct" rows="1" placeholder="说点什么…"></textarea><button id="cb">发送</button></div>';
    if (window.ChatBg) ChatBg.apply(root);
    var list = root.querySelector("#cl"), ta = root.querySelector("#ct");
    if (window.MsgMenu) MsgMenu.bind(list, {
      text: function (i) { return HIST[i] ? HIST[i].content : ""; },
      del: function (i) { HIST.splice(i, 1); saveHist(); draw(); },
      canRegen: function (i) { return i === HIST.length - 1 && HIST[i].role === "assistant"; },
      regen: function (i) { HIST.splice(i, 1); saveHist(); draw(); ask(); }
    });

    function draw(typing) {
      var CLIPS = [];
      function mdH(txt) {
        var parts = String(txt).split("```"), out = "", k;
        for (k = 0; k < parts.length; k++) {
          if (k % 2 === 1) {
            var body = parts[k];
            if (body.indexOf("\n") >= 0) body = body.replace(/^[^\n]*\n/, "");
            body = body.replace(/\s+$/, "");
            if (!body) { out += ""; continue; }
            CLIPS.push(body);
            out += '<pre class="code"><button class="cp" data-c="' + (CLIPS.length - 1) + '" type="button">复制</button><code>' + esc(body) + '</code></pre>';
          } else {
            var seg = parts[k];
            var lrx = /(https?:\/\/[^\s<>"']+)/g, lm, lp = 0, lo = '';
            while ((lm = lrx.exec(seg)) !== null) {
              lo += esc(seg.slice(lp, lm.index));
              lo += '<a href="' + lm[1].replace(/"/g,'%22') + '" target="_blank" rel="noopener noreferrer">' + esc(lm[1]) + '</a>';
              lp = lm.index + lm[1].length;
            }
            lo += esc(seg.slice(lp));
            out += lo;
          }
        }
        return out;
      }
      var lastT = 0, lastDay = "";
      var h = HIST.map(function (m, i) {
        var u = m.role === "user";
        var nm = u ? (SET.nameMe || "我") : (SET.nameHe || "助手");
        var ts = "";
        if (m.t) {
          var d = new Date(m.t), p2 = function (n) { return (n < 10 ? "0" : "") + n; };
          var day = d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
          if (!lastT || m.t - lastT >= 5 * 60 * 1000 || day !== lastDay) {
            var hm = p2(d.getHours()) + ":" + p2(d.getMinutes());
            ts = '<div class="mts">' + (day !== lastDay ? (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm : hm) + '</div>';
          }
          lastT = m.t; lastDay = day;
        }
        return '<div class="mrow ' + (u ? "u" : "a") + '"><img class="av" src="' + ava(u ? "me" : "he") + '" alt=""><div class="mc ' + (u ? "u" : "a") + '"><div class="nm">' + esc(nm) + '</div><div class="m ' + (u ? "u" : "a") + '" data-i="' + i + '">' + mdH(clean(m.content)) + "</div>" + ts + "</div></div>";
      }).join("");
      if (!HIST.length && !typing) h = '<div class="m e">还没有聊天记录。先点右上角 ⚙ 填好接口、API Key 和角色设定。</div>';
      if (typing) h += '<div class="mrow a"><img class="av" src="' + ava("he") + '" alt=""><div class="mc a"><div class="nm">' + esc(SET.nameHe || "助手") + '</div><div class="m a"><span class="dots"><span></span><span></span><span></span></span></div></div></div>';
      if (ERR) h += '<div class="m e">' + esc(ERR) + '<br><button id="cr">重试</button></div>';
      list.innerHTML = h;
      list.scrollTop = list.scrollHeight;
      [].forEach.call(list.querySelectorAll(".cp"), function (b) {
        b.onclick = function () {
          var c = CLIPS[+b.getAttribute("data-c")] || "";
          function done() { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制"; }, 1200); }
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(c).then(done, done); }
            else { var t2 = document.createElement("textarea"); t2.value = c; t2.style.position = "fixed"; t2.style.opacity = "0"; document.body.appendChild(t2); t2.select(); document.execCommand("copy"); t2.remove(); done(); }
          } catch (e) { done(); }
        };
      });
      var r = root.querySelector("#cr");
      if (r) r.onclick = ask;
    }

    function ask() {
      if (busy) return;
      if (!SET.apiKey) { ERR = "还没有填 API Key，点右上角 ⚙ 设置。"; return draw(); }
      busy = true; ERR = ""; draw(true);
      var msgs = HIST.slice(-30).map(function (m) { return { role: m.role, content: m.content }; });
      var sys = buildSystem();
      if (sys) msgs.unshift({ role: "system", content: sys });
      var to;
      var req = fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
        body: JSON.stringify({ model: SET.model, messages: msgs })
      });
      req.catch(function () {});
      var timeout = new Promise(function (_, rej) {
        to = setTimeout(function () { rej(new Error("超时（60 秒没有回应）")); }, 60000);
      });
      Promise.race([req, timeout]).then(function (r) {
        return r.text().then(function (t) { if (!r.ok) throw new Error("HTTP " + r.status + " " + t.slice(0, 160)); return JSON.parse(t); });
      }).then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error("返回里没有内容");
        HIST.push({ role: "assistant", content: c, t: Date.now() });
        if (window.Sfx) Sfx.recv();
        return saveHist();
      }).catch(function (e) {
        ERR = "出错了：" + e.message; if (window.Sfx) Sfx.err();
      }).then(function () { clearTimeout(to); busy = false; draw(); });
    }

    function send() {
      var t = ta.value.trim();
      if (!t || busy) return;
      HIST.push({ role: "user", content: t, t: Date.now() });
      if (window.Sfx) Sfx.send();
      ta.value = "";
      saveHist(); ask();
    }

    root.querySelector("#cb").onclick = send;
    root.querySelector("#cs").onclick = function () { settings(root, opt); };
    draw();
  }

  /* ---------------- 设置（旧版表单 + 人设 + 记忆） ---------------- */
  function settings(root, opt) {
    if (window.ChatBg) ChatBg.clear(root);
    root.innerHTML = '<div class="cbar"><button id="sb">‹ 返回</button><h1>设置</h1><span style="width:44px"></span></div><div class="cf">' +
      '<label>头像</label><div class="avs"><div class="avp" id="apMe"><img src="' + ava("me") + '" alt=""><span>' + esc(SET.nameMe || "我") + '</span></div><div class="avp" id="apHe"><img src="' + ava("he") + '" alt=""><span>'+ esc(SET.nameHe || '助手') + '</span></div></div>' +
      '<label>接口地址（OpenAI 兼容）</label><input id="f1" value="' + esc(SET.baseUrl) + '">' +
      '<label>模型名</label><input id="f2" value="' + esc(SET.model) + '">' +
      '<label>API Key（只保存在这台手机的应用目录里）</label><input id="f3" type="password" autocomplete="off" value="' + esc(SET.apiKey) + '">' +
      '<label>我的名字</label><input id="fm" value="'+ esc(SET.nameMe || "我") + '">' +
      '<label>对方的名字（显示在顶栏）</label><input id="f0" value="'+ esc(SET.nameHe || "助手") + '">' +
      (window.ChatBg ? ChatBg.settingsHtml() : "") +
      (window.Sfx ? Sfx.settingsHtml() : "") +
      '<label>角色设定（作为系统提示词）</label><textarea id="f4" rows="9" placeholder="把角色设定粘贴到这里">' + esc(SET.persona) + '</textarea>' +
      '<label>我的人设（他是怎么认识你的）</label><textarea id="f5" rows="6" placeholder="名字、性格、习惯、口味……不填也行">' + esc(SET.personaMe) + '</textarea>' +
      '<label>记忆（跟着每句话一起放在他心里，不会念出来）</label>' +
      '<div class="mem" id="ml"></div>' +
      '<div class="madd"><input id="mi" placeholder="记一句…（如：她讨厌黄豆表情包）"><button id="mb">记下</button></div>' +
      '<button class="wbtn" id="md">从最近的聊天里整理几条</button>' +
      '<button class="wbtn" id="mc">清掉重复的记忆</button>' +
      (window.Backup ? Backup.settingsHtml() : "") +
      '<div class="row"><button id="sv">保存</button><button id="cl2">清空聊天记录</button></div>' +
      '<div class="sm" id="sm"></div></div>';

    var sm = root.querySelector("#sm"), armed = false;

    function syncForm() {
      SET.nameMe = root.querySelector("#fm").value.trim() || "我";
    SET.nameHe = root.querySelector("#f0").value.trim() || "助手";
    SET.baseUrl = root.querySelector("#f1").value.trim();
      SET.model = root.querySelector("#f2").value.trim();
      SET.apiKey = root.querySelector("#f3").value.trim();
      SET.persona = root.querySelector("#f4").value;
      SET.personaMe = root.querySelector("#f5").value;
      if (!Array.isArray(SET.memory)) SET.memory = [];
    }

    function drawMem() {
      var ml = root.querySelector("#ml");
      var mem = SET.memory || [];
      ml.innerHTML = mem.length
        ? mem.map(function (m, i) {
            return '<div class="mi"><span>' + esc(m.text) + '</span><button data-mi="' + i + '">✕</button></div>';
          }).join("")
        : '<div class="mempty">还没有记下什么。</div>';
      [].forEach.call(ml.querySelectorAll("[data-mi]"), function (b) {
        b.onclick = function () {
          SET.memory.splice(+b.getAttribute("data-mi"), 1);
          saveSet(); drawMem();
          sm.textContent = "删掉了一条";
        };
      });
    }
    drawMem();

    if (window.ChatBg) ChatBg.bindSettings(root);
    if (window.Sfx) Sfx.bindSettings(root);
    if (window.Backup) Backup.bindSettings(root);
    if (root.querySelector("#mc")) root.querySelector("#mc").onclick = function () {
      var r2 = window.Mem ? Mem.clean(SET.memory) : { list: SET.memory, removed: 0 };
      SET.memory = r2.list; saveSet(); drawMem();
      sm.textContent = "去掉了 " + r2.removed + " 条重复";
    };
    root.querySelector("#sb").onclick = function () { chat(root, opt); };
    root.querySelector("#apMe").onclick = function () { pickAvatar("me", function () { settings(root, opt); }); };
    root.querySelector("#apHe").onclick = function () { pickAvatar("he", function () { settings(root, opt); }); };

    root.querySelector("#mb").onclick = function () {
      var inp = root.querySelector("#mi");
      var t = inp.value.trim();
      if (!t) { inp.focus(); return; }
      syncForm();
      var it = { text: t, t: Date.now() };
      var rr = window.Mem ? Mem.add(SET.memory, it) : { list: SET.memory.concat([it]), added: true };
      SET.memory = rr.list;
      saveSet(); inp.value = ""; drawMem();
      sm.textContent = rr.added ? "记下了" : "这条已经记过了";
    };
    root.querySelector("#mi").onkeydown = function (e) {
      if (e.key === "Enter") { e.preventDefault(); root.querySelector("#mb").click(); }
    };

    root.querySelector("#md").onclick = function () {
      if (!SET.apiKey) { sm.textContent = "还没填 API Key"; return; }
      var recent = HIST.filter(function (m) { return m && m.content; }).slice(-24);
      if (recent.length < 4) { sm.textContent = "聊得太少，再聊几句"; return; }
      syncForm();
      var buf = recent.map(function (m) { return (m.role === "user" ? "她：" : (SET.nameHe || "助手") + "：") + m.content; }).join("\n");
      sm.textContent = "正在整理…";
      var to;
      var req = fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
        body: JSON.stringify({
          model: SET.model,
          temperature: 0.2,
          messages: [
            { role: "system", content: "你是一个记忆整理器。从这段对话里，提取关于「她」这个人的、值得长期记住的事实（喜好、习惯、经历、身体状况、作息、关系里的约定等）。用「她……」开头的短句，每行一条，最多 6 条。只输出这些短句，不要编号、不要解释、不要任何多余的话。" },
            { role: "user", content: buf }
          ]
        })
      });
      req.catch(function () {});
      var timeout = new Promise(function (_, rej) {
        to = setTimeout(function () { rej(new Error("超时")); }, 60000);
      });
      Promise.race([req, timeout]).then(function (r) {
        return r.text().then(function (t) { if (!r.ok) throw new Error("HTTP " + r.status); return JSON.parse(t); });
      }).then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error("没有内容");
        var lines = c.split(/\n+/)
          .map(function (s) { return s.replace(/^\s*[·•\-*]?\s*\d*[.、)）]?\s*/, "").trim(); })
          .filter(function (s) { return s.length >= 4 && s.length <= 120; })
          .slice(0, 6);
        if (!lines.length) throw new Error("这次没整理出东西");
        var addedN = 0;
        lines.forEach(function (t) {
          var it = { text: t, t: Date.now(), auto: 1 };
          var rr = window.Mem ? Mem.add(SET.memory, it) : { list: SET.memory.concat([it]), added: true };
          SET.memory = rr.list; if (rr.added) addedN++;
        });
        saveSet(); drawMem();
        sm.textContent = "新增 " + addedN + " 条（重复的已跳过）";
      }).catch(function (e) {
        sm.textContent = "整理失败：" + e.message;
      }).then(function () { clearTimeout(to); });
    };

    root.querySelector("#sv").onclick = function () {
      syncForm();
      saveSet().then(function () { sm.textContent = "已保存"; }, function () { sm.textContent = "保存失败"; });
    };

    root.querySelector("#cl2").onclick = function (ev) {
      if (!armed) { armed = true; ev.target.textContent = "再点一次确认清空"; return; }
      HIST = []; ERR = "";
      saveHist().then(function () {
        armed = false;
        ev.target.textContent = "清空聊天记录";
        sm.textContent = "聊天记录已清空";
      });
    };
    if (window.Sets) Sets.apply(root);
  }

  window.Chat = { mount: mount };
})();