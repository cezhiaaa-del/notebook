/* vision.js — 识图（两段式）
 * 把图先发给视觉模型，拿到文字描述，再交给聊天模型（DeepSeek 这类纯文本模型也能「看图」）
 * 配置存 DATA:vision/config.json；描述缓存存 DATA:vision/cache.json
 */
(function () {
  "use strict";
  var CAP = (window.Capacitor && window.Capacitor.Plugins) || {};
  var FS = CAP.Filesystem, CH = CAP.CapacitorHttp;
  var CFG_PATH = "vision/config.json", CACHE_PATH = "vision/cache.json";
  var CFG = {
    on: false,
    url: "https://open.bigmodel.cn/api/paas/v4",
    key: "",
    model: "glm-4v-flash",
    mode: "desc"
  };
  function rd(p) { if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; }); try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); } }
  function wr(p, s) { if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true }); try { localStorage.setItem(p, s); } catch (e) {} return Promise.resolve(); }
  function load() {
    return rd(CFG_PATH).then(function (s) {
      if (s) { try { var o = JSON.parse(s); Object.keys(o).forEach(function (k) { CFG[k] = o[k]; }); } catch (e) {} }
      return CFG;
    });
  }
  function save() { return wr(CFG_PATH, JSON.stringify(CFG)); }

  var CACHE = {}, MAXC = 60;
  function loadCache() { return rd(CACHE_PATH).then(function (s) { if (s) { try { CACHE = JSON.parse(s) || {}; } catch (e) { CACHE = {}; } } return CACHE; }); }
  function saveCache() { return wr(CACHE_PATH, JSON.stringify(CACHE)); }

  var PROMPT = {
    desc: "用自然、具体的中文描述这张图。先说最要紧的：画面里是谁或什么、在做什么、表情和情绪如何；如果有文字，把文字按原文写出来并说明它在什么位置。不要用「这是一张图片」「图中」开头，不要评论、不要加评价，直接给内容，尽量在 120 字以内。",
    text: "只把图里的文字原样提取出来，保持原有的换行和顺序。不要描述画面，不要任何解释。如果没有任何文字，就只回答：（无文字）。"
  };

  /* 大图先压到最长边 1280，省流量也更快 */
  function compress(u, maxSide) {
    return new Promise(function (res) {
      if (!/^data:image\//.test(u)) return res(u);
      var img = new Image();
      img.onload = function () {
        var w = img.width, h = img.height, m = Math.max(w, h);
        if (m <= maxSide) return res(u);
        var k = maxSide / m, c = document.createElement("canvas");
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        try {
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL("image/jpeg", 0.85));
        } catch (e) { res(u); }
      };
      img.onerror = function () { res(u); };
      img.src = u;
    });
  }
  function hash(u) {
    var h = 5381;
    for (var i = 0; i < u.length; i += 61) h = ((h << 5) + h + u.charCodeAt(i)) | 0;
    return "k" + (h >>> 0).toString(36) + "_" + u.length;
  }

  function callOnce(dataUrl, mode) {
    var base = String(CFG.url || "").replace(/\/+$/, "");
    if (!base) return Promise.reject(new Error("还没填识图接口地址"));
    var body = {
      model: CFG.model || "glm-4v-flash",
      messages: [{
        role: "user",
        content: [
          { type: "image_url", image_url: { url: dataUrl } },
          { type: "text", text: PROMPT[mode] || String(mode || PROMPT.desc) }
        ]
      }]
    };
    var url = base + "/chat/completions";
    var pr;
    if (CH && CH.post) {
      pr = CH.post({ url: url, headers: { "Content-Type": "application/json", Authorization: "Bearer " + CFG.key }, data: body })
        .then(function (r) {
          var x = r && r.data;
          return { ok: !(r && r.status >= 400), status: r && r.status, text: typeof x === "string" ? x : JSON.stringify(x) };
        });
    } else {
      pr = fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + CFG.key }, body: JSON.stringify(body) })
        .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; }); });
    }
    return pr.then(function (r) {
      if (!r.ok) throw new Error("识图接口返回 " + r.status + "：" + String(r.text).slice(0, 140));
      var j;
      try { j = JSON.parse(r.text); } catch (e) { throw new Error("识图返回不是 JSON：" + String(r.text).slice(0, 100)); }
      var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (Array.isArray(c)) c = c.map(function (p) { return (p && p.text) || ""; }).join("");
      c = String(c || "").trim();
      if (!c) throw new Error("识图没有返回内容");
      return c;
    });
  }

  function describe(one) {
    return compress(one, 1280).then(function (u) {
      var k = hash(u);
      if (CACHE[k]) return CACHE[k];
      return callOnce(u, CFG.mode).then(function (t) {
        CACHE[k] = t;
        var ks = Object.keys(CACHE);
        if (ks.length > MAXC) ks.slice(0, ks.length - MAXC).forEach(function (x) { delete CACHE[x]; });
        saveCache();
        return t;
      });
    });
  }

  function on() { return !!CFG.on && !!CFG.key; }

  function describeAll(list) {
    if (!on() || !list || !list.length) return Promise.resolve([]);
    var out = [];
    return list.reduce(function (p, u) {
      return p.then(function () {
        return describe(u).then(function (t) { out.push(t); }, function (e) { out.push("（这张图没看成：" + ((e && e.message) || e) + "）"); });
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  var Q = String.fromCharCode(34), A = String.fromCharCode(38);
  function esc(s) { s = String(s == null ? "" : s); return s.split(A).join(A + "amp;").split("<").join(A + "lt;").split(">").join(A + "gt;").split(Q).join(A + "quot;"); }

  function settingsHtml() {
    return '<label>识图（让 AI 看见图片）</label><div class="ttsbox">' +
      '<div class="ttsline"><label>开启</label><input type="checkbox" id="visOn"' + (CFG.on ? " checked" : "") + '></div>' +
      '<div class="ttsline"><label>接口地址</label><input id="visUrl" type="text" value="' + esc(CFG.url) + '" placeholder="https://open.bigmodel.cn/api/paas/v4"></div>' +
      '<div class="ttsline"><label>API Key</label><input id="visKey" type="password" value="' + esc(CFG.key) + '" placeholder="智谱的 API Key"><button type="button" class="ttseye" id="visEye">显示</button></div>' +
      '<div class="ttsline"><label>模型</label><input id="visModel" type="text" value="' + esc(CFG.model) + '" placeholder="glm-4v-flash"></div>' +
      '<div class="ttsline"><label>看图方式</label><select id="visMode"><option value="desc"' + (CFG.mode === "desc" ? " selected" : "") + '>详细描述</option><option value="text"' + (CFG.mode === "text" ? " selected" : "") + '>只提取文字</option></select></div>' +
      '<div class="ttsline"><label></label><span class="ttsact2"><button type="button" class="ttseye" id="visTest">测试</button><span class="ttsms" id="visMsg">发图时先把图转成文字，再交给聊天模型</span></span></div>' +
      '</div>';
  }

  function bind(root) {
    var onEl = root.querySelector("#visOn"), uEl = root.querySelector("#visUrl"),
      kEl = root.querySelector("#visKey"), mEl = root.querySelector("#visModel"),
      mdEl = root.querySelector("#visMode"), msg = root.querySelector("#visMsg"),
      tb = root.querySelector("#visTest"), eye = root.querySelector("#visEye");
    if (!uEl) return;
    function collect() {
      CFG.on = !!(onEl && onEl.checked);
      CFG.url = uEl.value.trim();
      CFG.key = kEl.value.trim();
      CFG.model = mEl.value.trim() || "glm-4v-flash";
      CFG.mode = mdEl.value || "desc";
      return save();
    }
    [uEl, kEl, mEl].forEach(function (el) { el.addEventListener("input", collect); });
    if (onEl) onEl.addEventListener("change", collect);
    if (mdEl) mdEl.addEventListener("change", collect);
    if (eye) eye.onclick = function () {
      var sh = kEl.type === "password";
      kEl.type = sh ? "text" : "password";
      eye.textContent = sh ? "隐藏" : "显示";
    };
    if (tb) tb.onclick = function () {
      var c = document.createElement("canvas");
      c.width = 260; c.height = 120;
      var g = c.getContext("2d");
      g.fillStyle = "#ffffff"; g.fillRect(0, 0, 260, 120);
      g.fillStyle = "#111111"; g.font = "bold 44px sans-serif";
      g.fillText("你好", 74, 78);
      var testImg = c.toDataURL("image/png");
      msg.textContent = "测试中…";
      collect().then(function () {
        if (!CFG.key) { msg.textContent = "先填 API Key"; return; }
        var bak = CFG.mode; CFG.mode = "text";
        return callOnce(testImg, "text").then(function (t) {
          CFG.mode = bak;
          msg.textContent = "通过 ✓ 图里的字：" + String(t).replace(/\s+/g, " ").slice(0, 24);
        }, function (e) {
          CFG.mode = bak;
          msg.textContent = "失败：" + ((e && e.message) || e);
        });
      });
    };
    load();
  }

  load();
  loadCache();

  /* 临时提问：给一张图 + 一句提示词，直接拿答案（不写缓存，用于通话截帧） */
  function ask(dataUrl, prompt) {
    return compress(dataUrl, 768).then(function (u) { return callOnce(u, prompt || PROMPT.desc); });
  }

  window.VISION = {
    load: load, save: save, cfg: CFG, on: on, describe: describe, describeAll: describeAll, ask: ask,
    settingsHtml: settingsHtml, bind: bind, cache: CACHE
  };
})();