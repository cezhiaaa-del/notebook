/* chat-extras.js — 四个小功能，一个文件（独立 IIFE，暴露 4 个对象）
 *   Mem      记忆去重：Mem.add(list, item) / Mem.clean(list)
 *   Sets     设置页分组（可折叠）+ 固定在底部的保存键：Sets.apply(root)
 *   Backup   导出 / 恢复备份（不含 API Key）：Backup.settingsHtml() / bindSettings(root)
 *   MsgMenu  长按消息：复制 / 删除 / 重新生成：MsgMenu.bind(listEl, api)
 * 接入方法见「四项改动接入.txt」。
 */
(function () {
  "use strict";
  var CAP = window.Capacitor && window.Capacitor.Plugins || {};
  var FS = CAP.Filesystem, SH = CAP.Share;
  function rd(p) {
    if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" }).then(function (r) { return r.data; }, function () { return null; });
    try { return Promise.resolve(localStorage.getItem(p)); } catch (e) { return Promise.resolve(null); }
  }
  function wr(p, s) {
    if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(p, s); } catch (e) {}
    return Promise.resolve();
  }
  function addCss(id, text) {
    if (document.getElementById(id)) return;
    var s = document.createElement("style"); s.id = id; s.textContent = text; document.head.appendChild(s);
  }

  /* ================= Mem：记忆去重 ================= */
  var Mem = (function () {
    function txt(x) { return typeof x === "string" ? x : (x && (x.text || x.t || x.content)) || ""; }
    function norm(s) { return String(s).replace(/[\s，。,.、；;：:！!？?“”"'‘’「」『』（）()\[\]【】—\-~～…]/g, ""); }
    function grams(s) {
      var n = norm(s), g = {}, i;
      if (n.length < 2) { g[n] = 1; return g; }
      for (i = 0; i < n.length - 1; i++) g[n.substr(i, 2)] = 1;
      return g;
    }
    function sim(a, b) { // 字符二元组 Jaccard 相似度，0～1
      var A = grams(a), B = grams(b), i = 0, u = 0, k;
      for (k in A) { u++; if (B[k]) i++; }
      for (k in B) if (!A[k]) u++;
      return u ? i / u : 0;
    }
    // 带引号的词（“喵喵喵”“神了”）：较短那条的引号词全在较长那条里，且至少 2 个，就当同一件事
    function quotes(s) { return String(s).match(/“[^”]+”/g) || []; }
    function sameQ(a, b) {
      var A = quotes(a), B = quotes(b), sh = A.length <= B.length ? A : B, lo = A.length <= B.length ? B : A;
      return sh.length >= 2 && sh.every(function (q) { return lo.indexOf(q) >= 0; });
    }
    // 往列表里加一条；和已有的太像就不加（新的更长、信息更多时，用它替换旧的）
    function add(list, item, th) {
      th = th || 0.5;
      var t = txt(item), i;
      if (!norm(t)) return { list: list, added: false };
      for (i = 0; i < list.length; i++) if (sim(txt(list[i]), t) >= th || sameQ(txt(list[i]), t)) break;
      if (i === list.length) return { list: list.concat([item]), added: true };
      if (norm(t).length > norm(txt(list[i])).length) { var c = list.slice(); c[i] = item; return { list: c, added: false, replaced: true }; }
      return { list: list, added: false };
    }
    function clean(list, th) {
      var out = [], removed = 0;
      list.forEach(function (x) { var r = add(out, x, th); out = r.list; if (!r.added) removed++; });
      return { list: out, removed: removed };
    }
    return { sim: sim, add: add, clean: clean };
  })();

  /* ================= Sets：设置页分组 + 固定保存键 ================= */
  var Sets = (function () {
    var GROUPS = [
      ["外观", ["头像", "主题", "字体", "字号", "我的收藏", "我的名字", "对方的名字", "聊天背景", "遮罩浓度"], true],
      ["声音", ["消息音效", "音量"], true],
      ["语音", ["语音"], true],
      ["他与你", ["角色设定", "我的人设", "记忆"], true],
      ["表情包", ["表情包"], false],
      ["接口（一般不用动）", ["接口地址", "模型名", "API Key"], false],
      ["备份", ["备份"], true]
    ];
    function css() {
      addCss("sets-css",
        ".sec{border-bottom:1px solid var(--line);padding:0 0 10px}" +
        ".sec>summary{list-style:none;cursor:pointer;padding:16px 0 6px;font-size:13px;letter-spacing:.2em;color:var(--accent)}" +
        ".sec>summary::-webkit-details-marker{display:none}" +
        ".sec>summary::after{content:'＋';float:right}.sec[open]>summary::after{content:'－'}" +
        ".cf .row{position:sticky;bottom:0;z-index:2;margin-top:20px;padding:12px 0 14px;background:var(--paper);border-top:1px solid var(--line)}");
    }
    function groupOf(label) {
      for (var i = 0; i < GROUPS.length; i++)
        for (var j = 0; j < GROUPS[i][1].length; j++) if (label.indexOf(GROUPS[i][1][j]) === 0) return i;
      return -1;
    }
    function apply(root) {
      css();
      var cf = root.querySelector(".cf");
      if (!cf || cf.getAttribute("data-grouped")) return;
      cf.setAttribute("data-grouped", "1");
      var blocks = [], tail = [], cur = null;
      [].slice.call(cf.children).forEach(function (el) {
        if (el.classList.contains("row") || el.id === "sm") { tail.push(el); cur = null; return; }
        if (el.tagName === "LABEL") { cur = { g: groupOf(el.textContent.trim()), els: [el] }; blocks.push(cur); return; }
        if (cur) cur.els.push(el); else blocks.push({ g: -1, els: [el] });
      });
      var frag = document.createDocumentFragment();
      GROUPS.forEach(function (g, gi) {
        var mine = blocks.filter(function (b) { return b.g === gi; });
        if (!mine.length) return;
        var d = document.createElement("details"); d.className = "sec"; if (g[2]) d.open = true;
        var s = document.createElement("summary"); s.textContent = g[0]; d.appendChild(s);
        mine.forEach(function (b) { b.els.forEach(function (e) { d.appendChild(e); }); }); // 移动节点，事件监听不丢
        frag.appendChild(d);
      });
      blocks.filter(function (b) { return b.g === -1; }).forEach(function (b) { b.els.forEach(function (e) { frag.appendChild(e); }); });
      tail.forEach(function (e) { frag.appendChild(e); });
      cf.appendChild(frag);
    }
    return { apply: apply };
  })();

  /* ================= Backup：导出 / 恢复 ================= */
  var Backup = (function () {
    var DIRS = ["chat", "notebook", "wallet", "call", "memory"];
    function walk(dir) {
      if (!FS) return Promise.resolve([]);
      return FS.readdir({ path: dir, directory: "DATA" }).then(function (r) {
        var out = [], subs = [];
        (r.files || []).forEach(function (f) {
          var n = typeof f === "string" ? f : f.name, t = typeof f === "string" ? "file" : f.type;
          if (t === "directory") subs.push(walk(dir + "/" + n)); else out.push(dir + "/" + n);
        });
        return Promise.all(subs).then(function (a) { return out.concat.apply(out, a); });
      }, function () { return []; });
    }
    function listPaths() {
      if (FS) return Promise.all(DIRS.map(walk)).then(function (a) { return [].concat.apply([], a); });
      var out = [], i, k;
      try { for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (DIRS.some(function (d) { return k.indexOf(d + "/") === 0; })) out.push(k); } } catch (e) {}
      return Promise.resolve(out);
    }
    function ok(p) { return /^(chat|notebook|wallet|call|memory)\/[\w\-./]+\.json$/.test(p) && p.indexOf("..") < 0; }
    function collect() {
      return listPaths().then(function (paths) {
        paths = paths.filter(function (p) { return ok(p) && p !== "chat/bg.json"; }); // 背景图太大，不放进备份
        return Promise.all(paths.map(function (p) { return rd(p).then(function (s) { return [p, s]; }); })).then(function (kv) {
          var files = {};
          kv.forEach(function (x) {
            if (x[1] == null) return;
            if (x[0] === "chat/settings.json") { try { var o = JSON.parse(x[1]); delete o.apiKey; x[1] = JSON.stringify(o); } catch (e) {} } // 永远不导出 Key
            files[x[0]] = x[1];
          });
          return files;
        });
      });
    }
    function ymd() { var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; }; return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()); }
    function fmtT(ms) { if (!ms) return ""; var d = new Date(ms), p = function (n) { return (n < 10 ? "0" : "") + n; }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }
    function plainC(c) {
      var s;
      if (Array.isArray(c)) { s = c.map(function (p) { if (!p) return ""; if (p.type === "text") return p.text || ""; if (p.type === "image_url") return "[图片]"; return ""; }).filter(Boolean).join(" "); }
      else s = String(c == null ? "" : c);
      s = s.replace(/\[(?:用户发了表情|表情)[:：]\s*([^\]）)]+?)\s*(?:[（(][^)）]*[)）])?\s*\]/g, "[表情:$1]");
      s = s.replace(/\[语音\]/g, "");
      return s;
    }
    function exportChat() {
      return Promise.all([rd("chat/history.json"), rd("chat/settings.json")]).then(function (r) {
        var live = (window.Backup && Backup.getHist) ? Backup.getHist() : null;
        var hist = (live && live.length) ? live : [];
        if (!hist.length) { try { var f = JSON.parse(r[0] || "[]"); if (Array.isArray(f)) hist = f; } catch (e) {} }
        if (!hist.length) throw new Error("EMPTY");
        var set = {}; try { set = JSON.parse(r[1] || "{}") || {}; } catch (e) {}
        var callMap = {};
        try {
          var clRaw = (window.CALL && CALL.getAllLogs) ? CALL.getAllLogs() : null;
          if (clRaw && clRaw.length) clRaw.forEach(function (l) { callMap[l.id] = l; });
        } catch (e) {}
        var lines = [];
        hist.forEach(function (mm) {
          if (mm.callId) {
            var lg = callMap[mm.callId];
            lines.push("[" + fmtT(mm.t) + "] " + (mm.note || "[通话]"));
            if (lg && lg.lines) {
              lg.lines.forEach(function (x) {
                lines.push("  " + (x.who === "me" ? "user" : "char") + "：" + String(x.text || "").replace(/\[语音\]/g, ""));
              });
            }
            return;
          }
          var n = mm.role === "user" ? "user" : "char";
          var body = (mm.v === 1) ? ("[语音：" + noTag2(mm.vtext || "") + "]") : plainC(mm.content);
          lines.push("[" + fmtT(mm.t) + "] " + n + "：" + body);
        });
        function noTag2(x) { return String(x || "").replace(/\[语音\]/g, ""); }
        var txt = lines.join("\r\n");
        var name = "chat-" + ymd() + ".txt";
        if (FS) return FS.writeFile({ path: "聊天记录/" + name, data: txt, directory: "DOCUMENTS", encoding: "utf8", recursive: true }).then(function () { return { n: hist.length, path: "Documents/聊天记录/" + name }; });
        var blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
        var url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        return { n: hist.length, path: name };
      });
    }
    function ymdh() { var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; }; return ymd() + "-" + p(d.getHours()) + p(d.getMinutes()); }
    function exportAll() {
      return collect().then(function (files) {
        var pack = JSON.stringify({ app: "chat-backup", v: 1, at: new Date().toISOString(), files: files });
        var name = "Lunelay-backup-" + ymdh() + ".json";
        if (FS && !SH) return FS.writeFile({ path: "备份/" + name, data: pack, directory: "DOCUMENTS", encoding: "utf8", recursive: true }).then(function () { return { n: Object.keys(files).length, path: "Documents/备份/" + name }; });
        if (FS) { try { FS.writeFile({ path: "备份/" + name, data: pack, directory: "DOCUMENTS", encoding: "utf8", recursive: true }); } catch (e) {} }
        if (!FS || !SH) throw new Error("这个环境不能弹出分享面板");
        return FS.writeFile({ path: "backup/" + name, data: pack, directory: "CACHE", encoding: "utf8", recursive: true })
          .then(function () { return FS.getUri({ path: "backup/" + name, directory: "CACHE" }); })
          .then(function (u) { return SH.share({ title: "聊天备份", text: "聊天备份（不含 API Key）", url: u.uri, dialogTitle: "保存到文件，或发给自己" }); })
          .then(function () { return Object.keys(files).length; });
      });
    }
    function restore(text) {
      var pack; try { pack = JSON.parse(text); } catch (e) { return Promise.reject(new Error("这不是有效的备份文件")); }
      if (!pack || pack.app !== "chat-backup" || !pack.files) return Promise.reject(new Error("这不是本 App 的备份文件"));
      var paths = Object.keys(pack.files).filter(ok);
      return rd("chat/settings.json").then(function (cur) {
        var key = ""; try { key = JSON.parse(cur).apiKey || ""; } catch (e) {}
        return Promise.all(paths.map(function (p) {
          var s = pack.files[p];
          if (p === "chat/settings.json") { try { var o = JSON.parse(s); o.apiKey = key; s = JSON.stringify(o); } catch (e) {} } // 保留现在的 Key
          return wr(p, s);
        }));
      }).then(function () { return paths.length; });
    }
    function settingsHtml() {
      return '<label>备份</label><div class="xrow"><button id="bkx" type="button">导出备份</button><button id="bki" type="button">从备份恢复</button></div>' +
        '<div class="xrow"><button id="bkt" type="button">导出聊天记录</button></div>' +
        '<input id="bkf" type="file" accept=".json,application/json" hidden><div id="bkm" class="xmsg">备份里不含 API Key，也不含背景图。</div>';
    }
    function bindSettings(root) {
      addCss("bk-css", ".xrow{display:flex;gap:10px;margin-top:6px}.xrow button{padding:7px 14px;border:1px solid var(--accent);border-radius:4px;color:var(--accent);font-size:13px}.xmsg{margin-top:8px;font-size:12px;color:var(--soft);line-height:1.7}");
      var x = root.querySelector("#bkx"); if (!x) return;
      var m = root.querySelector("#bkm"), f = root.querySelector("#bkf"), pending = null;
      var tk = root.querySelector("#bkt");
      if (tk) tk.onclick = function () {
        m.textContent = "正在导出…";
        exportChat().then(function (o) { m.textContent = "已导出 " + o.n + " 条 → " + o.path; })
          .catch(function (e) { m.textContent = (e && e.message === "EMPTY") ? "没有可导出的聊天记录" : ("导出失败：" + (e && e.message || e)); });
      };
      x.onclick = function () {
        m.textContent = "正在整理…";
        exportAll().then(function (n) { m.textContent = "已整理 " + n + " 个文件，在弹出的面板里选「保存到文件」。"; })
          .catch(function (e) { m.textContent = "导出失败：" + e.message; });
      };
      root.querySelector("#bki").onclick = function () { f.click(); };
      f.onchange = function () {
        var file = f.files && f.files[0]; if (!file) return;
        var fr = new FileReader();
        fr.onload = function () {
          pending = fr.result;
          m.innerHTML = '将覆盖现在的聊天记录、记忆和设置（API Key 保留）。<br><button id="bkc" type="button" style="margin-top:6px;padding:7px 14px;border:1px solid var(--accent);border-radius:4px;color:var(--accent)">确认恢复</button>';
          m.querySelector("#bkc").onclick = function () {
            restore(pending).then(function (n) { m.textContent = "已恢复 " + n + " 个文件，正在重新打开…"; setTimeout(function () { location.reload(); }, 800); })
              .catch(function (e) { m.textContent = "恢复失败：" + e.message; });
          };
        };
        fr.readAsText(file); f.value = "";
      };
    }
    return { settingsHtml: settingsHtml, bindSettings: bindSettings, exportAll: exportAll, exportChat: exportChat, restore: restore, _collect: collect };
  })();

  /* ================= MsgMenu：长按消息 ================= */
  var MsgMenu = (function () {
    function css() {
      addCss("mm-css",
        ".cl .m,.cl .mbody{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.cl .mimg{-webkit-touch-callout:none}" +
        ".mm{position:absolute;left:0;right:0;top:0;bottom:0;z-index:50}" +
        ".mm-bg{position:absolute;left:0;right:0;top:0;bottom:0;background:rgba(0,0,0,.28)}" +
        ".mm-sheet{position:absolute;left:12px;right:12px;bottom:12px;background:var(--paper);border:1px solid var(--line);border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.25)}" +
        ".mm-sheet button{display:block;width:100%;padding:14px;text-align:center;border-top:1px solid var(--line);font-size:15px;color:var(--ink)}" +
        ".mm-sheet button:first-child{border-top:0}.mm-sheet button.d{color:var(--accent)}");
    }
    function copy(t) {
      function fb() {
        var a = document.createElement("textarea"); a.value = t; a.style.cssText = "position:fixed;opacity:0";
        document.body.appendChild(a); a.select(); try { document.execCommand("copy"); } catch (e) {} a.remove();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).catch(fb);
      fb(); return Promise.resolve();
    }
    function close(host) { var o = (host || document).querySelector(".mm"); if (o) o.remove(); }
    function open(list, api, i) {
      var host = list.closest("#app") || document.body;
      close(host);
      var w = document.createElement("div"); w.className = "mm";
      var canR = api.canRegen && api.canRegen(i);
      var canQ = !!api.quote;
      var _ps = api.pinState ? api.pinState(i) : {};
      var pinB = api.pin ? '<button data-a="pin">' + (_ps.pin ? '取消置顶' : '置顶') + '</button>' : '';
      var favB = api.fav ? '<button data-a="fav">' + (_ps.fav ? '取消收藏' : '收藏') + '</button>' : '';
      var saveB = (api.hasImg && api.hasImg(i)) ? '<button data-a="save">保存到相册</button>' : '';
      var selB = api.sel ? '<button data-a="sel">多选</button>' : '';
      var transB = (api.hasVoice && api.hasVoice(i)) ? '<button data-a="trans">转文字</button>' : '';
      var EMOS = api.react ? ["\u2764\uFE0F", "\uD83D\uDC4D", "\uD83D\uDE02", "\uD83D\uDE2E", "\uD83D\uDE22", "\uD83D\uDE21"] : [];
      var emoRow = EMOS.length ? '<div class="mm-emo">' + EMOS.map(function (e) { return '<button type="button" data-e="' + e + '">' + e + '</button>'; }).join("") + '</div>' : "";
      w.innerHTML = '<div class="mm-bg"></div><div class="mm-sheet">' + emoRow + '<button data-a="copy">复制</button>' +
        (canQ ? '<button data-a="quote">引用</button>' : "") +
        (canR ? '<button data-a="regen">重新生成</button>' : "") + pinB + favB + saveB + selB + transB + '<button data-a="del" class="d">删除</button><button data-a="x">取消</button></div>';
      w.addEventListener("click", function (e) {
        var b = e.target.closest ? e.target.closest("button") : null;
        var ekey = b ? b.getAttribute("data-e") : null;
        if (ekey) { if (api.react) api.react(i, ekey); close(host); return; }
        var a = b ? b.getAttribute("data-a") : "x";
        if (!b && !e.target.classList.contains("mm-bg")) return;
        if (a === "del" && !b.getAttribute("data-sure")) { b.setAttribute("data-sure", "1"); b.textContent = "再点一次删除"; return; }
        if (a === "copy") copy(api.text(i));
        if (a === "quote" && api.quote) api.quote(i);
        if (a === "pin" && api.pin) api.pin(i);
        if (a === "fav" && api.fav) api.fav(i);
        if (a === "save" && api.saveImg) api.saveImg(i);
        if (a === "trans" && api.trans) api.trans(i);
        if (a === "sel" && api.sel) { close(host); api.sel(i); return; }
        if (a === "del") api.del(i);
        if (a === "regen") api.regen(i);
        close(host);
      });
      host.appendChild(w);
      if (navigator.vibrate) navigator.vibrate(15);
    }
    /* api = { text(i), del(i), canRegen(i)?, regen(i)? }；气泡上要有 data-i="消息在 HIST 里的下标" */
    function bind(list, api) {
      css();
      if (list._mm) return; list._mm = 1;
      var timer = null, sx = 0, sy = 0;
      function hit(e) { return e.target.closest ? e.target.closest(".mbody[data-i]") : null; }
      list.addEventListener("touchstart", function (e) {
        var el = hit(e); if (!el) return;
        var t = e.touches[0], i = +el.getAttribute("data-i");
        sx = t.clientX; sy = t.clientY; clearTimeout(timer);
        timer = setTimeout(function () { timer = null; open(list, api, i); }, 450);
      }, { passive: true });
      list.addEventListener("touchmove", function (e) {
        var t = e.touches[0];
        if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) { clearTimeout(timer); timer = null; }
      }, { passive: true });
      ["touchend", "touchcancel"].forEach(function (n) { list.addEventListener(n, function () { clearTimeout(timer); timer = null; }, { passive: true }); });
      list.addEventListener("contextmenu", function (e) { if (hit(e)) e.preventDefault(); });
    }
    return { bind: bind };
  })();

  window.Mem = Mem; window.Sets = Sets; window.Backup = Backup; window.MsgMenu = MsgMenu;
})();
