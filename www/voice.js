/* voice.js — 录音 + 语音识别（可扩展）
 * VOICE.startRecord(cb) / VOICE.stopRecord()；VOICE.transcribe(blobOrDataUrl, mime)
 * 配置存 DATA:voice/config.json（不进聊天备份）。
 * 适配器：whisper（OpenAI 兼容 multipart）/ volcano（豆包录音文件识别·极速版，一次请求同步返回）
 */
(function () {
  "use strict";
  var CAP = window.Capacitor && window.Capacitor.Plugins || {};
  var FS = CAP.Filesystem;
  var CFG_PATH = "voice/config.json";
  var CFG = {
    provider: "whisper",
    whisper: { url: "https://api.openai.com/v1/audio/transcriptions", key: "", model: "whisper-1", lang: "" },
    volcano: { appid: "", token: "", resource: "volc.bigasr.auc_turbo" }
  };

  function rd(p) { if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; }); try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); } }
  function wr(p, s) { if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true }); try { localStorage.setItem(p, s); } catch (e) {} return Promise.resolve(); }
  function load() { return rd(CFG_PATH).then(function (s) { if (s) { try { var o = JSON.parse(s); Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === "object" && CFG[k]) Object.keys(o[k]).forEach(function (kk) { CFG[k][kk] = o[k][kk]; }); else CFG[k] = o[k]; }); } catch (e) {} } return CFG; }); }
  function save() { return wr(CFG_PATH, JSON.stringify(CFG)); }

  function blobToDataUrl(b) { return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result)); }; fr.onerror = rej; fr.readAsDataURL(b); }); }
  function mkFile(b) {
    var m = String(b.type || "").toLowerCase();
    var ext = m.indexOf("wav") >= 0 ? "wav" : m.indexOf("mp3") >= 0 ? "mp3" : m.indexOf("mpeg") >= 0 ? "mp3"
      : m.indexOf("ogg") >= 0 ? "ogg" : (m.indexOf("mp4") >= 0 || m.indexOf("m4a") >= 0) ? "m4a" : "webm";
    try { return new File([b], "a." + ext, { type: b.type || "audio/webm" }); } catch (e) { b.name = "a." + ext; return b; }
  }
  /* 把任意录音 blob 转成 16k 单声道 WAV（火山识别只收 wav/mp3/ogg/pcm，手机常录出 webm/mp4） */
  function toWav(blob) {
    var AC = window.AudioContext || window.webkitAudioContext;
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AC || !OAC) return Promise.reject(new Error("当前环境不支持音频转码"));
    var ctx = new AC();
    var p = blob.arrayBuffer().then(function (buf) {
      return new Promise(function (res, rej) {
        var dp = ctx.decodeAudioData(buf, res, rej);
        if (dp && typeof dp.catch === "function") dp.catch(function () {});
      });
    }).then(function (ab) {
      var sr = 16000;
      var oac = new OAC(1, Math.max(1, Math.ceil(ab.duration * sr)), sr);
      var src = oac.createBufferSource();
      src.buffer = ab;
      src.connect(oac.destination);
      src.start(0);
      return oac.startRendering();
    }).then(function (rb) {
      var d = rb.getChannelData(0), len = d.length;
      var buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
      function ws(off, str) { for (var i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i)); }
      ws(0, "RIFF"); v.setUint32(4, 36 + len * 2, true); ws(8, "WAVE"); ws(12, "fmt ");
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      ws(36, "data"); v.setUint32(40, len * 2, true);
      var o = 44;
      for (var i = 0; i < len; i++) {
        var x = Math.max(-1, Math.min(1, d[i]));
        v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7FFF, true);
        o += 2;
      }
      return new Blob([buf], { type: "audio/wav" });
    });
    return p.then(function (b) { try { ctx.close(); } catch (e) {} return b; },
                  function (e) { try { ctx.close(); } catch (_) {} throw e; });
  }
  function cors(e) { if (e && e.message && /Failed to fetch|NetworkError|CORS|Load failed/i.test(e.message)) return new Error("请求被拦截（多半是跨域 CORS）。网页环境直连会被拦，需要 App 内原生请求。"); return e; }

  function getH(h, name) {
    if (!h) return "";
    var ks = Object.keys(h);
    for (var i = 0; i < ks.length; i++) if (ks[i].toLowerCase() === String(name).toLowerCase()) return h[ks[i]];
    return "";
  }
  /* 统一 POST JSON：优先 CapacitorHttp（绕 CORS），返回状态码 + 响应头 */
  function httpJson(url, headers, body) {
    var CH = CAP.CapacitorHttp, pr;
    if (CH && CH.post) {
      pr = CH.post({ url: url, headers: headers, data: body }).then(function (r) {
        var x = r && r.data;
        return { status: r && r.status, headers: (r && r.headers) || {}, text: typeof x === "string" ? x : JSON.stringify(x == null ? "" : x) };
      });
    } else {
      pr = fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) }).then(function (r) {
        var hs = {};
        try { r.headers.forEach(function (v, k) { hs[k] = v; }); } catch (e) {}
        return r.text().then(function (t) { return { status: r.status, headers: hs, text: t }; });
      });
    }
    return pr.then(function (r) {
      var j = null;
      try { j = JSON.parse(r.text); } catch (e) {}
      return {
        status: r.status, json: j, text: r.text,
        code: String(getH(r.headers, "x-api-status-code") || (j && j.header && j.header.code) || ""),
        message: String(getH(r.headers, "x-api-message") || (j && j.header && j.header.message) || "")
      };
    }).catch(function (e) { throw cors(e); });
  }
  function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === "x" ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }
  var ADAPTERS = {
    whisper: {
      label: "Whisper 兼容（OpenAI/硅基流动/自建）", need: ["url", "key", "model"],
      defaults: CFG.whisper,
      run: function (blob, c) {
        if (!c.url) return Promise.reject(new Error("还没填识别接口地址"));
        if (!c.key && /api\.openai\.com/i.test(c.url)) { var e0 = new Error("还没填 API Key"); e0.code = "NO_KEY"; return Promise.reject(e0); }
        /* 统一转 16k 单声道 WAV：兼容性最好（OpenAI/硅基流动/Groq/自建都能收）；转不了就用原文件 */
        return toWav(blob).catch(function () { return blob; }).then(function (f) {
          var fd = new FormData();
          fd.append("file", mkFile(f));
          fd.append("model", c.model || "whisper-1");
          if (c.lang) fd.append("language", c.lang);
          var hd = {};
          if (c.key) hd["Authorization"] = "Bearer " + c.key;
          return fetch(c.url, { method: "POST", headers: hd, body: fd })
            .then(function (r) { return r.text().then(function (t) { if (!r.ok) throw new Error("识别接口返回 " + r.status + "：" + t.slice(0, 140)); var j; try { j = JSON.parse(t); } catch (e) { throw new Error("识别返回不是 JSON：" + t.slice(0, 100)); } return (j.text || "").trim(); }); })
            .catch(function (e) { throw cors(e); });
        });
      }
    },
    /* 豆包·录音文件识别 极速版（一次请求同步返回）
       文档：https://www.volcengine.com/docs/6561/1354869（录音文件识别极速版）
       Header：X-Api-App-Key / X-Api-Access-Key / X-Api-Resource-Id
       参数以官方控制台「API 调用」页为准 */
    volcano: {
      label: "火山·极速版（老账号专用）", need: ["appid", "token", "resource"],
      defaults: CFG.volcano,
      run: function (blob, c) {
        if (!c.appid || !c.token) {
          var t = (window.TTS && TTS.cfg && TTS.cfg.doubao) || {};
          if (!c.appid && t.appid) c.appid = t.appid;
          if (!c.token && t.token) c.token = t.token;
        }
        if (!c.appid || !c.token) return Promise.reject(new Error("还没填火山的 AppID / Access Token"));
        return toWav(blob).catch(function () { return blob; }).then(function (bl) {
          return blobToDataUrl(bl);
        }).then(function (d) {
          var b64 = d.slice(d.indexOf(",") + 1);
          var mime = String(d).slice(5, String(d).indexOf(";"));
          var fmt = mime.indexOf("wav") >= 0 ? "wav" : (mime.indexOf("ogg") >= 0 ? "ogg" : (mime.indexOf("mp4") >= 0 ? "mp4" : "webm"));
          var headers = {
            "X-Api-App-Key": c.appid,
            "X-Api-Access-Key": c.token,
            "X-Api-Resource-Id": c.resource || "volc.bigasr.auc_turbo",
            "X-Api-Request-Id": String(Date.now()) + Math.random().toString(36).slice(2, 8),
            "Content-Type": "application/json"
          };
          var body = { user: { uid: "lunelay-" + Date.now() }, audio: { format: fmt, data: b64 }, request: { model_name: "bigmodel" } };
          var CH = CAP.CapacitorHttp;
          var p = (CH && CH.post) ? CH.post({ url: "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash", headers: headers, data: body }).then(function (r) { var x = r && r.data; return typeof x === "string" ? x : JSON.stringify(x); })
            : fetch("https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash", { method: "POST", headers: headers, body: JSON.stringify(body) }).then(function (r) { return r.text(); });
          return p.then(function (txt) {
            var j; try { j = JSON.parse(txt); } catch (e) { throw new Error("火山返回不是 JSON：" + String(txt).slice(0, 120)); }
            var t = (j.result && (j.result.text || (j.result.result && j.result.result.text))) || j.text || "";
            if (!t) {
              var hd = j.header || {};
              var hc = hd.code;
              if (hc !== undefined && hc !== null && String(hc) !== "0" && String(hc) !== "20000000") {
                throw new Error("火山返回错误 " + hc + "：" + (VOLC_ERR[String(hc)] || hd.message || "无说明"));
              }
              throw new Error("火山未返回识别文字：" + String(txt).slice(0, 120));
            }
            return String(t).trim();
          }).catch(function (e) { throw cors(e); });
        });
      }
    },
    /* 火山·大模型录音识别（新版：x-api-key 鉴权 + submit/query 两段式）
       Header：x-api-key / X-Api-Resource-Id: volc.seedasr.auc / X-Api-Request-Id
       submit 带 X-Api-Sequence: -1，然后拿同一个 Request-Id 去 query 取结果 */
    volcano_bm: {
      label: "火山·大模型识别（API Key，推荐）",
      need: ["apiKey"],
      defaults: { apiKey: "", resource: "volc.seedasr.auc" },
      run: function (blob, c) {
        if (!c.apiKey) { var e1 = new Error("还没填火山 API Key"); e1.code = "NO_KEY"; return Promise.reject(e1); }
        var RID = c.resource || "volc.seedasr.auc";
        var base = "https://openspeech.bytedance.com/api/v3/auc/bigmodel/";
        var reqId = uuid();
        var hd = {
          "x-api-key": c.apiKey,
          "X-Api-Resource-Id": RID,
          "X-Api-Request-Id": reqId,
          "Content-Type": "application/json"
        };
        /* 必须转成真正的 16k 单声道 16bit WAV 再发；转码失败直接报错，绝不把 webm/mp4 当 wav 发出去 */
        return toWav(blob).catch(function (e) {
          var ne = new Error("录音转码失败：浏览器解不了这段 " + (blob.type || "录音") + "，请重录或改用 mp3 录制");
          ne.code = "DECODE_FAIL";
          throw ne;
        }).then(function (bl) {
          if (String(bl.type || "").indexOf("wav") < 0) throw new Error("转码结果不是 wav，已中止");
          return blobToDataUrl(bl);
        }).then(function (d) {
          var b64 = d.slice(d.indexOf(",") + 1);
          var body = {
            user: { uid: "lunelay" },
            audio: { data: b64, format: "wav" },
            request: { model_name: "bigmodel", enable_itn: true, enable_punc: true, enable_ddc: false, show_utterances: false }
          };
          var subHd = Object.assign({ "X-Api-Sequence": "-1" }, hd);
          return httpJson(base + "submit", subHd, body).then(function (r) {
            if (r.code && String(r.code) !== "20000000") {
              throw new Error("火山提交失败 " + r.code + "：" + (VOLC_ERR[String(r.code)] || r.message || "无说明"));
            }
            var tries = 0;
            function poll() {
              tries++;
              return httpJson(base + "query", hd, {}).then(function (q) {
                var t = (q.json && q.json.result && (q.json.result.text || (q.json.result.result && q.json.result.result.text))) || "";
                if (t) return String(t).trim();
                if (q.code && String(q.code) !== "20000000" && String(q.code) !== "20000001") {
                  throw new Error("火山识别失败 " + q.code + "：" + (VOLC_ERR[String(q.code)] || q.message || "无说明"));
                }
                if (tries >= 20) throw new Error("火山还在处理这段音频，稍后再点「重试」。");
                return new Promise(function (res) { setTimeout(function () { res(poll()); }, 1000); });
              });
            }
            return poll();
          });
        }).catch(function (e) { throw cors(e); });
      }
    }
  };

  function transcribe(blob) {
    return load().then(function () {
      var p = CFG.provider || "whisper", ad = ADAPTERS[p];
      if (!ad) return Promise.reject(new Error("未知识别服务商：" + p));
      return ad.run(blob, Object.assign({}, ad.defaults, CFG[p] || {}));
    });
  }

  /* 火山常见错误码 → 人话 */
  var VOLC_ERR = {
    "45000030": "这个 AppID 没有开通该识别服务（Resource ID 未被授权）。去火山控制台 → 豆包语音 → 语音识别 → 开通「录音文件识别极速版」。",
    "45000010": "AppID 或 Access Token 不正确，或该应用在控制台不存在。",
    "45000009": "鉴权失败：Access Token 可能已过期，请到控制台重新获取。",
    "45000013": "请求过于频繁或额度不足，稍后再试。",
    "20000001": "识别还在处理中，稍后重试。",
    "45000002": "音频内容有问题（可能太短或全是静音）。"
  };
  /* ---- 录音 ---- */
  /* 录音期间全局禁播：TTS / 音效 / 语音条都不许出声，免得被自己听见 */
  var PLAY_BLOCK = false;
  function isBlocked() { return PLAY_BLOCK; }
  function setPlayBlock(on) { PLAY_BLOCK = !!on; }
  /* 安卓音频模式：只有壳里提供了原生桥才生效（WebView 内部由 Chromium 按 AEC 参数自行处理） */
  function nativeAudioMode(on) {
    var P = (window.Capacitor && window.Capacitor.Plugins) || {};
    var pl = P.AudioMode || P.AudioRoute || P.AudioSession || P.AudioManager;
    try {
      if (pl && typeof pl.setMode === "function") { pl.setMode({ mode: on ? "communication" : "normal" }); return true; }
      if (window.AndroidAudio && typeof window.AndroidAudio.setMode === "function") { window.AndroidAudio.setMode(on ? "communication" : "normal"); return true; }
    } catch (e) {}
    return false;
  }
  /* 停掉一切正在播放的声音，并等到播放器真的停下再返回 */
  function stopAllAudio() {
    setPlayBlock(true);
    try { if (window.TTS && TTS.stop) TTS.stop(); } catch (e) {}
    try { if (window.Sfx && Sfx.mute) Sfx.mute(); } catch (e) {}
    try { if (window.CALL && CALL.stopPlayback) CALL.stopPlayback(); } catch (e) {}
    function sweep() {
      var busy = false;
      var els = document.querySelectorAll("audio");
      for (var i = 0; i < els.length; i++) {
        var a = els[i];
        try {
          if (!a.paused && !a.ended) { a.pause(); busy = true; }
          if (a.paused && a.currentTime > 0) { try { a.currentTime = 0; } catch (e) {} }
        } catch (e) {}
      }
      /* TTS 的 currentTime 对象也是 Audio，已经在上面停过；这里再兜一层 */
      try { if (window.TTS && TTS.stop) TTS.stop(); } catch (e) {}
      return busy;
    }
    var t0 = Date.now();
    return new Promise(function (res) {
      function tick() {
        var busy = sweep();
        if (!busy || Date.now() - t0 > 400) { setTimeout(function () { sweep(); res(true); }, 90); return; }
        setTimeout(tick, 50);
      }
      tick();
    });
  }
  var rec = null, chunks = [], stream = null, mime = "";
  function pickMime() {
    if (!window.MediaRecorder) return "";
    var list = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
    for (var i = 0; i < list.length; i++) { try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {} }
    return "";
  }
  function startRecord(onData) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error("这个环境不支持录音（需要 https 或 App 内运行）"));
    if (!window.MediaRecorder) return Promise.reject(new Error("这个环境不支持 MediaRecorder"));
    /* 只允许一路麦克风：先关掉可能在跑的另一路，再释放旧流 */
    if (rec && rec.state !== "inactive") { try { rec.stop(); } catch (e) {} }
    release();
    mime = pickMime();
    /* 先把所有正在播放的声音停干净，再申请麦克风 */
    return stopAllAudio().then(function () {
      nativeAudioMode(true);
      return navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      });
    }).then(function (s) {
      stream = s; chunks = [];
      var opt = mime ? { mimeType: mime } : undefined;
      rec = new MediaRecorder(s, opt);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var type = (rec && rec.mimeType) || mime || "audio/webm";
        var blob = new Blob(chunks, { type: type });
        try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        rec = null; stream = null;
        setPlayBlock(false);
        nativeAudioMode(false);
        if (onData) onData(blob);
      };
      /* 被系统中断（来电/被抢占）时也兜底复位 */
      rec.onerror = function () {
        setPlayBlock(false); nativeAudioMode(false);
        try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        rec = null; stream = null;
        if (onData) onData(new Blob([], { type: mime || "audio/webm" }));
      };
      rec.start();
      return true;
    }).catch(function (e) {
      setPlayBlock(false); nativeAudioMode(false);
      throw new Error(e && e.name === "NotAllowedError" ? "麦克风权限被拒绝。请到系统设置 → 应用 → 权限 → 麦克风，允许后再试。" : ("麦克风打开失败：" + (e && e.message || e)));
    });
  }
  function stopRecord() {
    if (rec && rec.state !== "inactive") { try { rec.stop(); } catch (e) {} }
    setPlayBlock(false);
  }

  /* 彻底释放麦克风（停掉所有 track），避免系统切到通话模式把声音压低 */
  function release() {
    try { if (rec && rec.state !== "inactive") rec.stop(); } catch (e) {}
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    rec = null; stream = null;
    nativeAudioMode(false);
  }

  /* ---- 设置 UI ---- */
  function eyeBtn(k) { return '<button type="button" class="ttseye" data-eye="' + k + '">显示</button>'; }
  function fields(p) {
    var c = CFG[p] || {};
    var f = function (k, label, ph, type) { return '<div class="ttsline"><label>' + label + '</label><input data-ap="' + p + '" data-k="' + k + '" type="' + (type || "text") + '" value="' + String(c[k] == null ? "" : c[k]).split('"').join(String.fromCharCode(38) + "quot;") + '" placeholder="' + (ph || "") + '">' + (k === "key" || k === "token" || k === "apiKey" ? eyeBtn(k) : "") + '</div>'; };
    if (p === "whisper") return f("url", "接口地址", "https://.../v1/audio/transcriptions") + f("key", "API Key", "sk-...", "password") + f("model", "模型", "whisper-1") + f("lang", "语言（可空）", "zh");
    if (p === "volcano") return f("appid", "AppID", "火山控制台 AppID") + f("token", "Access Token", "控制台 Token", "password") + f("resource", "Resource ID", "volc.bigasr.auc_turbo");
    if (p === "volcano_bm") return f("apiKey", "API Key", "火山控制台 API Key", "password") + f("resource", "Resource ID", "volc.seedasr.auc");
    return "";
  }
  function settingsHtml() {
    var opts = Object.keys(ADAPTERS).map(function (k) { return '<option value="' + k + '"' + (CFG.provider === k ? " selected" : "") + '>' + ADAPTERS[k].label + '</option>'; }).join("");
    return '<label>语音识别</label><div class="ttsbox">' +
      '<div class="ttsline"><label>服务商</label><select id="asrProvider">' + opts + '</select></div>' +
      '<div id="asrFields">' + fields(CFG.provider) + '</div>' +
      '<div class="ttsline"><label></label><span class="ttsact2"><span class="ttsms">支持任何 OpenAI 兼容的识别接口（OpenAI / 硅基流动 / Groq / 自建），也支持火山引擎。转写结果只发给聊天模型，不显示原文</span></span></div>' +
      '</div>';
  }
  function bind(root) {
    var sel = root.querySelector("#asrProvider"), box = root.querySelector("#asrFields");
    if (!sel) return;
    function collect() { box.querySelectorAll("input[data-ap]").forEach(function (i) { var p = i.getAttribute("data-ap"), k = i.getAttribute("data-k"); CFG[p] = CFG[p] || {}; CFG[p][k] = i.value.trim(); }); }
    function bindEye() { box.querySelectorAll(".ttseye").forEach(function (b) { b.onclick = function () { var inp = b.parentNode.querySelector("input[data-k='" + b.getAttribute("data-eye") + "']"); if (!inp) return; var sh = inp.type === "password"; inp.type = sh ? "text" : "password"; b.textContent = sh ? "隐藏" : "显示"; }; }); }
    sel.onchange = function () { collect(); CFG.provider = sel.value; box.innerHTML = fields(CFG.provider); bindEye(); save(); };
    box.addEventListener("input", function () { collect(); save(); });
    bindEye();
    load();
  }

  function ready() {
    return load().then(function () {
      var pv = CFG.provider || "whisper", c = CFG[pv] || {};
      if (pv === "whisper") {
        if (!c.url) return "还没填识别接口地址。";
        if (!c.key && /api\.openai\.com/i.test(c.url)) return "还没配置语音识别（API Key 是空的）。";
        return "";
      }
      if (pv === "volcano_bm") return c.apiKey ? "" : "还没配置语音识别（火山 API Key 是空的）。";
      var t = (window.TTS && TTS.cfg && TTS.cfg.doubao) || {};
      var appid = c.appid || t.appid, token = c.token || t.token;
      return (!appid || !token) ? "还没配置语音识别（火山的 AppID / Access Token 是空的）。" : "";
    });
  }
  window.VOICE = { load: load, save: save, ready: ready, transcribe: transcribe, startRecord: startRecord, stopRecord: stopRecord, release: release, isBlocked: isBlocked, setPlayBlock: setPlayBlock, stopAllAudio: stopAllAudio, nativeAudioMode: nativeAudioMode, settingsHtml: settingsHtml, bind: bind, toWav: toWav, adapters: ADAPTERS, cfg: CFG };
})();