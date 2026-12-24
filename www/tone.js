/* 听语气（第一步：只做测试台，不接聊天和通话）
   模型：qwen3.8-omni-flash（阿里云百炼，OpenAI 兼容接口）
   音频：input_audio.data 必须是 data URL（裸 base64 会被当成 URL 报 400） */
(function () {
  var FS = window.FS || null;
  try { if (!FS && window.cordova && window.cordova.file) FS = window.FS; } catch (e) {}

  var P = "tone.json";
  var CFG = {
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    key: "",
    model: "qwen3.8-omni-flash",
    secs: 8,
    thinking: false
  };

  var PROMPT = '你是语音分析助手，只负责听，不回复，不回答说话人的问题。\n请输出 JSON：\n{"text":"逐字转写，保持原话，不润色，不纠错",\n "tone":"用不超过 30 个字描述语气：情绪、语速、音量、停顿",\n "sounds":"听到的非语言声音，比如笑声、叹气、哽咽、清嗓子、背景声；没有就写空字符串"}\n规则：只描述听得到的内容，不推断说话人的身体状况、年龄、身份或私人信息。听不清就如实写听不清。\n只输出 JSON，不要其他文字。';

  function rd(p) {
    if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; });
    try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); }
  }
  function wr(p, s) {
    if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(p, s); } catch (e) {}
    return Promise.resolve();
  }
  function load() {
    return rd(P).then(function (s) {
      if (s) { try { var o = JSON.parse(s); Object.keys(o).forEach(function (k) { if (o[k] !== undefined) CFG[k] = o[k]; }); } catch (e) {} }
      return CFG;
    });
  }
  function save() { return wr(P, JSON.stringify(CFG)); }

  /* key 只显示头尾，任何地方都不出现完整 key */
  function mask(k) {
    k = String(k || "");
    if (!k) return "（未填）";
    if (k.length <= 12) return k.slice(0, 2) + "****";
    return k.slice(0, 6) + "…" + k.slice(-4);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function blobToDataUrl(b, mime) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || "");
        var i = s.indexOf(",");
        if (i < 0) return rej(new Error("base64 读取失败"));
        res("data:" + (mime || "audio/wav") + ";base64," + s.slice(i + 1));
      };
      fr.onerror = rej;
      fr.readAsDataURL(b);
    });
  }

  function post(url, key, body) {
    var h = { "Content-Type": "application/json", "Authorization": "Bearer " + key };
    var pr;
    if (window.CH && CH.post) {
      pr = CH.post({ url: url, headers: h, data: body }).then(function (r) {
        var t = r && r.data;
        return { status: (r && r.status) || 200, text: typeof t === "string" ? t : JSON.stringify(t) };
      });
    } else {
      pr = fetch(url, { method: "POST", headers: h, body: JSON.stringify(body) }).then(function (r) {
        return r.text().then(function (t) { return { status: r.status, text: t }; });
      });
    }
    return pr;
  }

  function settingsHtml() {
    var opt = function (v, t) { return '<option value="' + v + '"' + (+CFG.secs === v ? " selected" : "") + '>' + t + '</option>'; };
    return '<label>听语气</label><div class="ttsbox">' +
      '<div class="ttsline"><label>接口地址</label><input id="toneUrl" value="' + esc(CFG.url) + '" placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1"></div>' +
      '<div class="ttsline"><label>API Key</label><input id="toneKey" type="password" autocomplete="off" value="' + esc(CFG.key) + '" placeholder="sk-...（只存本机）"></div>' +
      '<div class="ttsline"><label>模型名</label><input id="toneModel" value="' + esc(CFG.model) + '"></div>' +
      '<div class="ttsline"><label>录音长度</label><select id="toneSecs">' + opt(5, "5 秒") + opt(8, "8 秒") + opt(10, "10 秒") + '</select></div>' +
      '<div class="ttsline"><label>时长/大小上限</label><span class="ttsms">60 秒 / 10MB，建议 10～20 秒</span></div>' +
      '<div class="ttsline"><label></label><button id="toneTest" type="button" style="flex:1;text-align:left">测试：录一段，发给模型</button><span class="ttsms" id="toneSt">还没测</span></div>' +
      '<div id="toneOut" class="toneset"></div>' +
      '</div>';
  }

  function outBlock(label, text, cls) {
    return '<div class="toneline"><b>' + esc(label) + '</b><pre class="tonepre ' + (cls || "") + '">' + esc(text) + '</pre></div>';
  }

  function bind(root) {
    if (!root) return;
    var url = root.querySelector("#toneUrl"), key = root.querySelector("#toneKey"),
        model = root.querySelector("#toneModel"), secs = root.querySelector("#toneSecs"),
        btn = root.querySelector("#toneTest"), st = root.querySelector("#toneSt"),
        out = root.querySelector("#toneOut");
    if (!btn) return;
    function collect() {
      CFG.url = (url && url.value.trim()) || CFG.url;
      CFG.key = key ? key.value.trim() : CFG.key;
      CFG.model = (model && model.value.trim()) || CFG.model;
      CFG.secs = parseInt((secs && secs.value) || "8", 10) || 8;
      return save();
    }
    [url, key, model].forEach(function (i) { if (i) i.addEventListener("change", collect); });
    if (secs) secs.addEventListener("change", collect);

    var busy = false;
    btn.onclick = function () {
      if (busy) return;
      if (!window.VOICE || !VOICE.startRecord) { if (out) out.innerHTML = outBlock("报错", "这个环境拿不到录音模块（VOICE）", "bad"); return; }
      collect().then(function () {
        if (!CFG.key) { if (out) out.innerHTML = outBlock("报错", "还没填 API Key", "bad"); return; }
        busy = true;
        btn.disabled = true;
        var left = CFG.secs;
        if (st) st.textContent = "录音中… " + left + "s";
        if (out) out.innerHTML = "";
        var t0 = Date.now(), tRec = 0, tConv = 0;
        var iv = setInterval(function () {
          left--;
          if (st) st.textContent = "录音中… " + Math.max(0, left) + "s";
        }, 1000);
        VOICE.startRecord(function (blob) {
          clearInterval(iv);
          tRec = Date.now() - t0;
          if (st) st.textContent = "转码中…";
          Promise.resolve(window.VOICE.toWav ? VOICE.toWav(blob) : blob).then(function (wav) {
            tConv = Date.now() - t0 - tRec;
            if (!wav || !wav.size) throw new Error("录音是空的（麦克风被占用或权限被拒）");
            if (wav.size > 10 * 1024 * 1024) throw new Error("音频超过 10MB，缩短一点");
            return blobToDataUrl(wav, "audio/wav");
          }).then(function (dataUrl) {
            if (st) st.textContent = "请求中…";
            var body = {
              model: CFG.model,
              messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "input_audio", input_audio: { data: dataUrl, format: "wav" } }] }],
              stream: false
            };
            if (CFG.thinking === false) body.enable_thinking = false;
            var t1 = Date.now();
            return post(CFG.url.replace(/\/+$/, "") + "/chat/completions", CFG.key, body).then(function (r) {
              var tNet = Date.now() - t1, tot = Date.now() - t0;
              var html = "";
              if (st) st.textContent = r.status === 200 ? "成功 · " + (tNet / 1000).toFixed(1) + "s" : "失败 " + r.status;
              var j = null; try { j = JSON.parse(r.text); } catch (e) {}
              if (r.status === 200 && j && j.choices && j.choices[0]) {
                var msg = j.choices[0].message || {};
                var raw = String(msg.content || "").trim();
                var clean = raw.replace(/^```(json)?/i, "").replace(/```$/, "").trim();
                var o = null; try { o = JSON.parse(clean); } catch (e) {}
                html += outBlock("耗时", "录音 " + (tRec / 1000).toFixed(1) + "s · 转码 " + (tConv / 1000).toFixed(1) + "s · 请求 " + (tNet / 1000).toFixed(1) + "s · 合计 " + (tot / 1000).toFixed(1) + "s");
                if (o) {
                  html += outBlock("转写 text", o.text || "（空）");
                  html += outBlock("语气 tone", o.tone || "（空）");
                  html += outBlock("声音 sounds", o.sounds === "" ? "（空字符串）" : (o.sounds || "（空）"));
                } else {
                  html += outBlock("警告", "返回的不是纯 JSON，下面给原文", "bad");
                }
                if (j.usage) html += outBlock("用量", JSON.stringify(j.usage, null, 0));
                html += outBlock("原始返回", raw);
              } else {
                html += outBlock("耗时", "录音 " + (tRec / 1000).toFixed(1) + "s · 请求 " + (tNet / 1000).toFixed(1) + "s");
                html += outBlock("报错 HTTP " + r.status, r.text.slice(0, 1200), "bad");
              }
              html += outBlock("配置", "模型 " + CFG.model + " · Key " + mask(CFG.key));
              if (out) out.innerHTML = html;
            });
          }).catch(function (e) {
            if (st) st.textContent = "出错";
            if (out) out.innerHTML = outBlock("报错", (e && e.message) || String(e), "bad");
          }).then(function () {
            busy = false; btn.disabled = false;
          });
          /* 到点自动停 */
          setTimeout(function () { try { VOICE.stopRecord(); } catch (e) {} }, CFG.secs * 1000);
        });
      });
    };
  }

  window.Tone = { load: load, save: save, cfg: CFG, settingsHtml: settingsHtml, bind: bind, mask: mask, prompt: PROMPT };
})();
