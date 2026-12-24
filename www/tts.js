/* tts.js — 语音合成可扩展适配层
 * TTS.speak(text, onState) -> Promise；TTS.stop()；TTS.synthesize(text,cfg)
 * 新增服务商：在 ADAPTERS 里加 {id,label,need,defaults,synth(ctx)} 即可，设置页字段自动出现。
 * 配置/Key 存 DATA:tts/config.json（不在 chat 目录 → 不进聊天备份）。音频缓存 DATA:tts/cache。
 */
(function () {
  "use strict";
  var CAP = window.Capacitor && window.Capacitor.Plugins || {};
  function LG(msg) {
    if (window.__ttsDbg) { try { window.__ttsDbg('log', String(msg).slice(0, 60)); } catch (e) {} }
  }
  var FS = CAP.Filesystem;
  var CFG_PATH = "tts/config.json", CACHE_DIR = "tts/cache", CACHE_IDX = "tts/cache/index.json";
  var CACHE_MAX = 40;
  var AMP = String.fromCharCode(38); // &
  var SAMPLE_DEFAULT = "你好，这是一段试听语音，听听声音合不合适。";

  var CFG = {
    provider: "system", auto: false, sample: "",
    system: { rate: 1, pitch: 1, lang: "zh-CN" },
    doubao: { appid: "", token: "", voice: "zh_female_shuangkuaisisi_moon_bigtts", cluster: "volcano_tts" },
    custom: { url: "", key: "", model: "tts-1", voice: "alloy" }
  };

  function rd(p) { if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; }); try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); } }
  function wr(p, s) { if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true }); try { localStorage.setItem(p, s); } catch (e) {} return Promise.resolve(); }
  function rdBin(p) { if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "base64" }).then(function (r) { return r.data; }, function () { return null; }); try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); } }
  function wrBin(p, b) { if (FS) return FS.writeFile({ path: p, data: b, directory: "DATA", encoding: "base64", recursive: true }); try { localStorage.setItem(p, b); } catch (e) {} return Promise.resolve(); }
  function del(p) { if (FS && FS.deleteFile) return FS.deleteFile({ path: p, directory: "DATA" }).catch(function () {}); try { localStorage.removeItem(p); } catch (e) {} return Promise.resolve(); }

  function load() {
    return rd(CFG_PATH).then(function (s) {
      if (s) { try { var o = JSON.parse(s); Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === "object" && CFG[k]) { Object.keys(o[k]).forEach(function (kk) { CFG[k][kk] = o[k][kk]; }); } else { CFG[k] = o[k]; } }); } catch (e) {} }
      return CFG;
    });
  }
  function save() { return wr(CFG_PATH, JSON.stringify(CFG)); }

  /* 文本清理：颜文字 / 表情 / [表情:名字] */
  function clean(t) {
    t = String(t == null ? "" : t);
    t = t.replace(/\[(?:用户发了表情|表情)[:：][^\]]*\]/g, " ");
    t = t.replace(/<[^>]+>/g, " ");
    t = t.replace(/```[\s\S]*?```/g, " ");
    t = t.replace(/[*_`#>|]/g, " ");
    try { t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, " "); } catch (e) {}
    t = t.replace(/[~～^°▽ω∀`´◡‿≧≦ಥツシว]+/g, " ");
    t = t.replace(/[\u0600-\u06FF\u0E00-\u0E7F]+/g, " ");
    t = t.replace(/\([^)]{0,8}\)|（[^）]{0,8}）/g, function (m) { return /[\u4e00-\u9fa5A-Za-z0-9]/.test(m) ? m : " "; });
    return t.replace(/\s+/g, " ").trim();
  }

  function hash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
  function ckey(text, p) { return hash(p + "|" + (CFG[p] && CFG[p].voice || "") + "|" + text); }
  var memCache = {};
  function idxRead() { return rd(CACHE_IDX).then(function (s) { try { return JSON.parse(s || "[]") || []; } catch (e) { return []; } }); }
  function idxWrite(a) { return wr(CACHE_IDX, JSON.stringify(a)); }
  function cacheGet(k) { if (memCache[k]) return Promise.resolve(memCache[k]); return rdBin(CACHE_DIR + "/" + k + ".b64").then(function (b) { return b ? "data:audio/mpeg;base64," + b : null; }); }
  function cachePut(k, b64, url) {
    memCache[k] = url;
    return wrBin(CACHE_DIR + "/" + k + ".b64", b64).then(function () {
      return idxRead().then(function (a) {
        a = a.filter(function (x) { return x.k !== k; }); a.push({ k: k, t: Date.now() });
        while (a.length > CACHE_MAX) { var o = a.shift(); del(CACHE_DIR + "/" + o.k + ".b64"); delete memCache[o.k]; }
        return idxWrite(a);
      });
    }).catch(function () {});
  }
  function blobToB64(blob) { return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { var s = String(fr.result); res(s.slice(s.indexOf(",") + 1)); }; fr.onerror = rej; fr.readAsDataURL(blob); }); }

  /* 原生优先的 POST（有 CapacitorHttp 就绕过 CORS） */
  function httpJson(url, headers, body) {
    var CH = CAP.CapacitorHttp;
    if (CH && CH.post) return CH.post({ url: url, headers: headers, data: body }).then(function (r) { var d = r && r.data; return typeof d === "string" ? d : JSON.stringify(d); });
    return fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) }).then(function (r) { return r.text(); });
  }
  function corsMsg(e) {
    if (e && e.message && /Failed to fetch|NetworkError|CORS|Load failed/i.test(e.message)) return new Error("请求被拦截（多半是跨域 CORS）。网页环境直连会被拦，需要 App 内 CapacitorHttp 原生请求或 Operit 原生请求。");
    return e;
  }

  var ADAPTERS = {
    system: {
      id: "system", label: "系统朗读", need: [],
      defaults: { rate: 1, pitch: 1, lang: "zh-CN" },
      synth: function (ctx) { return Promise.resolve({ type: "speech", text: ctx.text }); }
    },
    /* 火山引擎豆包 小模型 HTTP 非流式
       文档：https://www.volcengine.com/docs/6561/79820
       鉴权：Authorization: Bearer;{token}（分号）
       body.app.token 固定字符串 "access_token"
       返回：{code:3000, data:"<base64 mp3>"} */
    doubao: {
      id: "doubao", label: "豆包（火山引擎）", need: ["appid", "token", "voice", "cluster"],
      defaults: { appid: "", token: "", voice: "zh_female_shuangkuaisisi_moon_bigtts", cluster: "volcano_tts" },
      synth: function (ctx) {
        var c = ctx.cfg;
        if (!c.appid || !c.token) return Promise.reject(new Error("还没填豆包的 AppID / Token"));
        if (!c.voice) return Promise.reject(new Error("还没填音色 ID（voice_type）"));
        var body = {
          app: { appid: c.appid, token: "access_token", cluster: c.cluster || "volcano_tts" },
          user: { uid: "lunelay-" + Date.now() },
          audio: { voice_type: c.voice, encoding: "mp3", speed_ratio: 1.0, volume_ratio: 1.0, pitch_ratio: 1.0 },
          request: { reqid: "req-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), text: ctx.text, text_type: "plain", operation: "query" }
        };
        return httpJson("https://openspeech.bytedance.com/api/v1/tts", { "Authorization": "Bearer;" + c.token, "Content-Type": "application/json" }, body).then(function (txt) {
          var j; try { j = JSON.parse(txt); } catch (e) { throw new Error("豆包返回不是 JSON：" + String(txt).slice(0, 120)); }
          if (j.code !== 3000) throw new Error("豆包合成失败 code=" + j.code + "：" + (j.message || ""));
          if (!j.data) throw new Error("豆包没有返回音频数据");
          return { type: "audio", b64: j.data, url: "data:audio/mpeg;base64," + j.data };
        }).catch(function (e) { throw corsMsg(e); });
      }
    },
    /* OpenAI 兼容 /v1/audio/speech */
    custom: {
      id: "custom", label: "自定义（OpenAI 兼容）", need: ["url", "key", "model", "voice"],
      defaults: { url: "https://api.openai.com/v1/audio/speech", key: "", model: "tts-1", voice: "alloy" },
      synth: function (ctx) {
        var c = ctx.cfg;
        if (!c.url) return Promise.reject(new Error("还没填接口地址"));
        return fetch(c.url, {
          method: "POST",
          headers: { "Authorization": "Bearer " + (c.key || ""), "Content-Type": "application/json" },
          body: JSON.stringify({ model: c.model || "tts-1", input: ctx.text, voice: c.voice || "alloy", response_format: "mp3" })
        }).then(function (r) { if (!r.ok) return r.text().then(function (t) { throw new Error("接口返回 " + r.status + "：" + t.slice(0, 140)); }); return r.blob(); })
          .then(function (b) { if (!b || !b.size) throw new Error("接口返回了空音频"); return blobToB64(b).then(function (b64) { return { type: "audio", b64: b64, url: "data:audio/mpeg;base64," + b64 }; }); })
          .catch(function (e) { throw corsMsg(e); });
      }
    }
    /* 模板：复制任一项改 id/label/need/synth */
  };

  function synthesize(text, cfg) {
    cfg = cfg || CFG;
    var p = cfg.provider || "system", ad = ADAPTERS[p];
    if (!ad) return Promise.reject(new Error("未知的服务商：" + p));
    return ad.synth({ text: text, cfg: Object.assign({}, ad.defaults, cfg[p] || {}) });
  }

  var curAudio = null, stateCb = null, trackCb = null, speakGen = 0;
  function setState(s) { if (stateCb) { try { stateCb(s); } catch (e) {} } }
  function stop() {
    speakGen++;
    if (curAudio) { try { curAudio.pause(); } catch (e) {} curAudio = null; }
    if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    setState("idle");
  }

  /* 切句：第一句尽量短（早点出声），后面按标点合并到 11 字以上，避免语调太碎 */
  function splitSay(text) {
    var raw = String(text).match(/[^。！？!?；;\n~…]+[。！？!?；;\n~…]*/g) || [String(text)];
    var parts = [], buf = "";
    for (var i = 0; i < raw.length; i++) {
      var p = raw[i];
      if (!p || !p.trim()) continue;
      buf += p;
      var tight = buf.replace(/\s/g, "");
      if (parts.length === 0 && tight.length > 14) {
        var m = buf.match(/^[^，,、]{6,}[，,、]/);
        if (m) { parts.push(m[0]); buf = buf.slice(m[0].length); }
      }
      if (buf.replace(/\s/g, "").length >= (parts.length === 0 ? 6 : 11)) { parts.push(buf); buf = ""; }
    }
    if (buf.trim()) {
      if (parts.length && buf.replace(/\s/g, "").length < 7) parts[parts.length - 1] += buf;
      else parts.push(buf);
    }
    var out = [];
    for (var j = 0; j < parts.length; j++) {
      var s = String(parts[j]).trim();
      while (s.length > 30) { out.push(s.slice(0, 26)); s = s.slice(26); }
      if (s) out.push(s);
    }
    return out;
  }

  /* 原生 MediaPlayer 播放：WebView 音频在通话模式下会被压掉，这条路最稳 */
  function nativePlay(url, mygen) {
    return new Promise(function (res, rej) {
      var P = CAP.HisBrowser;
      if (!P || !P.playAudio) { rej(new Error("没有原生播放器")); return; }
      if (trackCb) { try { trackCb({ el: null, url: url, provider: CFG.provider || "", webAudio: true, native: true }); } catch (e) {} }
      function go(b64, mime) {
        if (!b64) { rej(new Error("音频数据为空")); return; }
        P.playAudio({ b64: b64, name: "tts" + Date.now(), id: "x" }).then(function (r) {
          if (r && r.ok) res();
          else if (r && r.end === "completed") res();
          else res();
        }, function (e) { rej(e); });
      }
      if (/^data:/.test(url)) {
        var i = url.indexOf(";base64,");
        if (i < 0) { rej(new Error("不是 base64 音频")); return; }
        go(url.slice(i + 8), url.slice(5, i));
        return;
      }
      fetch(url).then(function (r) { return r.blob(); }).then(function (bl) {
        var fr = new FileReader();
        fr.onload = function () { var t = String(fr.result); go(t.slice(t.indexOf(",") + 1), bl.type || "audio/mpeg"); };
        fr.onerror = function () { rej(new Error("读取音频失败")); };
        fr.readAsDataURL(bl);
      }).catch(rej);
    });
  }

  /* Web Audio 播放：受"通话模式"影响比 <audio> 小很多 */
  function playWebAudioOnce(url, mygen) {
    return new Promise(function (res, rej) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { rej(new Error("没有 AudioContext")); return; }
      var ctx;
      try { ctx = new AC(); } catch (e) { rej(e); return; }
      var closed = false;
      function done(bad, err) {
        if (closed) return;
        closed = true;
        try { ctx.close(); } catch (e) {}
        if (bad) rej(err || new Error("Web Audio 播放失败")); else res();
      }
      var kick = function () {
        fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
          return new Promise(function (r2, j2) { ctx.decodeAudioData(ab, r2, j2); });
        }).then(function (buf) {
          if (mygen !== speakGen) { done(true, new Error("被新的朗读打断")); return; }
          var src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          src.onended = function () { done(false); };
          if (trackCb) {
            try { trackCb({ el: null, url: url, provider: CFG.provider || "", dur: buf.duration, webAudio: true }); } catch (e) {}
          }
          var p = ctx.resume && ctx.resume();
          if (p && p.then) p.then(function () { try { src.start(0); } catch (e) { done(true, e); } }, function (e) { done(true, e); });
          else { try { src.start(0); } catch (e) { done(true, e); } }
        }).catch(function (e) { done(true, e); });
      };
      kick();
    });
  }

  function playOne(url, mygen) {
    /* 关键：给系统 420ms 把音频路由从"录音"切回"媒体"，否则 currentTime 会停在 0 */
    return new Promise(function (res) {
      setTimeout(function () {
        LG("playOne url=" + String(url).slice(0, 32) + " len=" + String(url).length);
        nativePlay(url, mygen).then(function () { LG("nativePlay OK"); res(); }, function (e1) {
          LG("nativePlay FAIL " + ((e1 && e1.message) || e1));
          if (window.__ttsDbg) { try { window.__ttsDbg("way", "原生播放失败（" + ((e1 && e1.message) || e1) + "）→ 试 Web Audio"); } catch (_) {} }
          playWebAudioOnce(url, mygen).then(function () { res(); }, function (e2) {
            if (window.__ttsDbg) { try { window.__ttsDbg("way", "Web Audio 也失败（" + ((e2 && e2.message) || e2) + "）→ 退回 audio 元素"); } catch (_) {} }
            fallbackAudio(url, mygen).then(res, res);
          });
        });
      }, 300);
    });
  }

  /* 兜底：老的 HTMLAudioElement 路，带看门狗 */
  function fallbackAudio(url, mygen) {
    return new Promise(function (res) {
      var a = new Audio(url);
      curAudio = a;
      try { a.style.display = "none"; document.body.appendChild(a); } catch (e) {}
      if (trackCb) { try { trackCb({ el: a, url: url, provider: CFG.provider || "system" }); } catch (e) {} }
      var iv0 = null, ended = false;
      var fin = function () {
        if (ended) return;
        ended = true;
        if (iv0) { clearInterval(iv0); iv0 = null; }
        if (curAudio === a) curAudio = null;
        try { a.onended = null; a.onerror = null; } catch (e) {}
        try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {}
        res();
      };
      a.onplaying = function () { if (mygen === speakGen) setState("speaking"); };
      a.onstalled = function () { if (window.__ttsDbg) { try { window.__ttsDbg("play", "audio stalled"); } catch (e) {} } };
      a.onended = fin;
      a.onerror = function () { if (window.__ttsDbg) { try { window.__ttsDbg("play", "audio error"); } catch (e) {} } fin(); };
      var lastCt = -1, stuck = 0;
      iv0 = setInterval(function () {
        var ct = 0;
        try { ct = a.currentTime || 0; } catch (e) { ct = 0; }
        if (ct === lastCt) stuck++; else { stuck = 0; lastCt = ct; }
        if (stuck >= 16) fin();
      }, 500);
      var pr;
      try { pr = a.play(); } catch (e) { fin(); return; }
      if (pr && pr.catch) pr.catch(fin);
    });
  }

  function speakSystem(lines, mygen) {
    if (!window.speechSynthesis) {
      return Promise.reject(new Error("系统朗读不可用（这个环境没有 speechSynthesis）。请到 设置 → 语音 里换成云端 TTS"));
    }
    var i = 0;
    function step() {
      if (mygen !== speakGen) return Promise.resolve();
      if (i >= lines.length) { setState("idle"); return Promise.resolve(); }
      var line = lines[i++];
      if (!window.speechSynthesis) { setState("idle"); return Promise.resolve(); }
      return new Promise(function (res, rej) {
        var u = new SpeechSynthesisUtterance(line);
        u.lang = CFG.system.lang || "zh-CN"; u.rate = +CFG.system.rate || 1; u.pitch = +CFG.system.pitch || 1;
        var done = false, started = false;
        var tm = setTimeout(function () {
          if (done) return;
          done = true;
          try { window.speechSynthesis.cancel(); } catch (e) {}
          rej(new Error("系统朗读没有出声（可能缺中文语音包或引擎被禁用）。请到 设置 → 语音 里换成云端 TTS"));
        }, started ? 20000 : 6000);
        u.onstart = function () { started = true; LG("speakSystem onstart，开始真人发声"); };
        u.onend = function () {
          if (done) return; done = true; clearTimeout(tm);
          if (!started) { LG("speakSystem 立即 onend，未出现 onstart：不出声"); rej(new Error("系统朗读引擎没出声（立即结束）")); return; }
          LG("speakSystem onend ok"); res();
        };
        u.onerror = function (e) {
          if (done) return; done = true; clearTimeout(tm);
          rej(new Error("系统朗读出错：" + ((e && e.error) || "unknown")));
        };
        setState("speaking");
        try { window.speechSynthesis.speak(u); } catch (e) {
          if (!done) { done = true; clearTimeout(tm); rej(new Error("系统朗读调用失败：" + ((e && e.message) || e))); }
        }
      }).then(step);
    }
    return step();
  }

  function speak(rawText, onState, onTrack) {
    /* 录音期间禁播，否则麦克风会把朗读当成回声一起录进去 */
    if (window.VOICE && VOICE.isBlocked && VOICE.isBlocked()) { if (onState) onState("blocked"); return Promise.resolve(); }
    stateCb = onState || null;
    trackCb = onTrack || null;
    var text = clean(rawText);
    if (!text) { setState("idle"); return Promise.resolve(); }
    stop();
    var mygen = speakGen;
    setState("loading");
    var provider = CFG.provider || "system";
    var lines = splitSay(text);
    LG("speak in provider=" + provider + " textLen=" + text.length + " lines=" + lines.length + " head=" + text.slice(0, 30));
    LG("adapter exists=" + !!(ADAPTERS[provider]) + " keys=" + Object.keys(ADAPTERS).join(","));
    if (!lines.length) { setState("idle"); return Promise.resolve(); }

    return load().then(function () {
      if (mygen !== speakGen) return;
      if (provider === "system") return speakSystem(lines, mygen);

      /* 并行预取：第 1 句回来就播，后面的同时在合成 */
      var slots = [];
      function prefetch(i) {
        if (i >= lines.length || slots[i]) return;
        var k = ckey(lines[i], provider);
        function once() {
          return cacheGet(k).then(function (c) {
            if (c) return { url: c };
            return synthesize(lines[i], CFG).then(function (r) {
              LG("synth ok len=" + (r.b64 ? r.b64.length : 0) + " mime=" + String(r.url || "").slice(0, 30));
              return cachePut(k, r.b64, r.url).then(function () { return { url: r.url }; });
            }, function (e) {
              LG("synth FAIL " + ((e && e.message) || e));
              throw e;
            });
          });
        }
        slots[i] = once().catch(function () {
          return new Promise(function (res) {
            setTimeout(function () { res(once().catch(function () { return null; })); }, 400);
          });
        });
      }
      function ensure(from, n) { for (var i = from; i < Math.min(lines.length, from + n); i++) prefetch(i); }
      ensure(0, 3);

      var idx = 0;
      function next() {
        if (mygen !== speakGen) return Promise.resolve();
        if (idx >= lines.length) { setState("idle"); return Promise.resolve(); }
        var i = idx++;
        ensure(i, 3);
        return slots[i].then(function (o) {
          if (mygen !== speakGen) return;
          if (!o || !o.url) return next();
          return playOne(o.url, mygen).then(next);
        });
      }
      return next();
    }).catch(function (e) { setState("idle"); throw e; });
  }


  function attr(s) { return String(s == null ? "" : s).replace(/"/g, AMP + "quot;"); }
  function fieldHtml(p) {
    var c = CFG[p] || {};
    var f = function (k, label, ph, type) { return '<div class="ttsline"><label>' + label + '</label><input data-p="' + p + '" data-k="' + k + '" type="' + (type || "text") + '" value="' + attr(c[k]) + '" placeholder="' + (ph || "") + '">' + (k === "token" || k === "key" ? '<button type="button" class="ttseye" data-eye="' + k + '">显示</button>' : "") + '</div>'; };
    var eye = "";
    if (p === "system") return f("lang", "语言", "zh-CN") + f("rate", "语速（0.5–2）", "1") + f("pitch", "音调（0–2）", "1");
    if (p === "doubao") return f("appid", "AppID", "火山控制台 AppID") + f("token", "Access Token", "火山控制台 Token", "password") + eye + f("voice", "音色 ID", "zh_female_shuangkuaisisi_moon_bigtts") + f("cluster", "Cluster", "volcano_tts");
    if (p === "custom") return f("url", "接口地址", "https://.../v1/audio/speech") + f("key", "API Key", "sk-...", "password") + eye + f("model", "模型名", "tts-1") + f("voice", "音色", "alloy");
    return "";
  }
  function settingsHtml() {
    var opts = Object.keys(ADAPTERS).map(function (k) { return '<option value="' + k + '"' + (CFG.provider === k ? " selected" : "") + '>' + ADAPTERS[k].label + '</option>'; }).join("");
    return '<label style="display:none">语音</label><div class="ttsbox">' +
      '<div class="ttsline"><label>服务商</label><select id="ttsProvider">' + opts + '</select></div>' +
      '<div id="ttsFields">' + fieldHtml(CFG.provider) + '</div>' +
      '<label class="sfxline" for="ttsAuto"><span class="sfx-lb">AI 回复自动朗读</span><span class="sfx-rt"><span class="sw"><input id="ttsAuto" type="checkbox"' + (CFG.auto ? " checked" : "") + '><span class="swk"></span></span></span></label>' +
      '<div class="ttsline"><label>试听文字</label><input id="ttsSample" value="' + attr(CFG.sample || SAMPLE_DEFAULT) + '" placeholder="试听时朗读的文字"></div>' +
      '<div class="ttsline"><label></label><span class="ttsact2"><button id="ttsTry" class="ttstry" type="button">试听</button><span id="ttsMsg" class="ttsms"></span></span></div>' +
      '</div>';
  }
  function bindSettings(root) {
    var sel = root.querySelector("#ttsProvider"), box = root.querySelector("#ttsFields"), msg = root.querySelector("#ttsMsg");
    if (!sel) return;
    var auto = root.querySelector("#ttsAuto");
    function collect() {
      box.querySelectorAll("input[data-p]").forEach(function (inp) {
        var p = inp.getAttribute("data-p"), k = inp.getAttribute("data-k"), v = inp.value.trim();
        CFG[p] = CFG[p] || {};
        CFG[p][k] = (k === "rate" || k === "pitch") ? (parseFloat(v) || 1) : v;
      });
    }
    sel.onchange = function () { collect(); CFG.provider = sel.value; box.innerHTML = fieldHtml(CFG.provider); bindEyes(); save(); };
    if (auto) auto.onchange = function () { CFG.auto = !!auto.checked; save(); };
    box.addEventListener("input", function () { collect(); save(); });
    function bindEyes() {
      box.querySelectorAll(".ttseye").forEach(function (b) {
        b.onclick = function () {
          var inp = b.parentNode.querySelector("input[data-k='" + b.getAttribute("data-eye") + "']");
          if (!inp) return;
          var show = inp.type === "password"; inp.type = show ? "text" : "password"; b.textContent = show ? "隐藏" : "显示";
        };
      });
    }
    bindEyes();
    var smp = root.querySelector("#ttsSample");
    if (smp) smp.addEventListener("input", function () { CFG.sample = smp.value; save(); });
    var t = root.querySelector("#ttsTry");
    if (t) t.onclick = function () {
      collect(); save();
      var line = (CFG.sample || "").trim() || SAMPLE_DEFAULT;
      /* 每次点击重新定位，节点若被整体重绘也不要崩 */
      var m = msg && msg.parentNode ? msg : root.querySelector("#ttsMsg");
      if (!m) return;
      m.textContent = "正在合成…"; m.className = "ttsms";
      speak(line, function (st) { if (st === "speaking" && m) m.textContent = "播放中…"; })
        .then(function () { if (m) { m.textContent = "播放完成"; m.className = "ttsms ok"; } })
        .catch(function (e) { if (m) { m.textContent = "失败：" + (e && e.message || e); m.className = "ttsms bad"; } });
    };
  }

  function getAudio(raw) {
    var text = clean(raw); if (!text) return Promise.reject(new Error("没有可朗读的文字"));
    if ((CFG.provider || "system") === "system") return Promise.reject(new Error("系统朗读没有音频文件，不能做语音条"));
    var key = ckey(text, CFG.provider || "system");
    return load().then(function () {
      return cacheGet(key).then(function (c) { if (c) return c; return synthesize(text, CFG).then(function (r) { return cachePut(key, r.b64, r.url).then(function () { return r.url; }); }); });
    });
  }
  window.TTS = { load: load, save: save, clean: clean, speak: speak, stop: stop, splitSay: splitSay, synthesize: synthesize, getAudio: getAudio, settingsHtml: settingsHtml, bindSettings: bindSettings, autoRead: function () { return !!CFG.auto; }, cfg: CFG, adapters: ADAPTERS };
})();