/* 手机操作（无障碍）：读屏 / 点击 / 输入
 * 用户说什么就做什么；只留三条保险：紧急停止、步数上限、高风险先确认。
 */
(function () {
  var P = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AutoUi) || null;

  var S = {
    auto: true,       /* 不再逐步确认 */
    chatMode: true,   /* 聊天里直接指挥 */
    maxSteps: 40,     /* 单次任务最多 40 步 */
    whitelist: ""     /* 已停用，保留字段仅为兼容旧配置 */
  };

  function save() { try { localStorage.setItem("autoui.cfg", JSON.stringify(S)); } catch (e) {} }
  function load() {
    try {
      var o = JSON.parse(localStorage.getItem("autoui.cfg") || "{}");
      if (o && typeof o === "object") {
        if (typeof o.auto === "boolean") S.auto = o.auto;
        if (typeof o.chatMode === "boolean") S.chatMode = o.chatMode;
        if (+o.maxSteps > 0) S.maxSteps = Math.min(60, +o.maxSteps);
        if (typeof o.whitelist === "string") S.whitelist = o.whitelist;
      }
    } catch (e) {}
  }

  function css() {
    if (document.getElementById("autoui-css")) return;
    var st = document.createElement("style");
    st.id = "autoui-css";
    st.textContent = "" +
      "#aup{position:fixed;inset:0;z-index:9990;background:#f6f4f1;overflow:auto;padding:calc(56px + env(safe-area-inset-top)) 16px 40px;display:none}" +
      "body.night #aup{background:#17140f}" +
      "#aup.on{display:block}" +
      "#aup .auhead{position:fixed;left:0;right:0;top:0;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;display:flex;align-items:center;gap:8px;background:inherit;border-bottom:1px solid rgba(0,0,0,.07);z-index:2}" +
      "#aup h2{font-size:15px;letter-spacing:.08em;margin-right:auto}" +
      "#aup .aubtn{border:1px solid rgba(0,0,0,.16);border-radius:8px;padding:6px 10px;font-size:13px}" +
      "#aup .sec{margin:18px 0 6px;font-size:12px;letter-spacing:.1em;opacity:.62}" +
      "#aup .card{border:1px solid rgba(0,0,0,.09);border-radius:10px;padding:12px;margin:6px 0}" +
      "body.night #aup .card{border-color:rgba(255,255,255,.1)}" +
      "#aup textarea{width:100%;min-height:86px;border:1px solid rgba(0,0,0,.14);border-radius:8px;padding:8px;font:13px/1.6 monospace;background:transparent;color:inherit}" +
      "#aup .row{display:flex;align-items:center;gap:8px;margin:8px 0}" +
      "#aup .row .grow{flex:1}" +
      "#aup input[type=number],#aup input[type=text]{border:1px solid rgba(0,0,0,.16);border-radius:6px;padding:6px 8px;background:transparent;color:inherit;font:inherit}" +
      "#aup input[type=number]{width:60px}" +
      "#aup .st{font-size:13px;opacity:.8}" +
      "#aup .ok{color:#3f7a4f}#aup .no{color:#a9543f}" +
      "#aup .stop{background:#a9543f;color:#fff;border:0;border-radius:10px;padding:11px 14px;font-size:14px}" +
      "#aup pre{white-space:pre-wrap;word-break:break-all;font:12px/1.5 monospace;margin:6px 0 0;max-height:240px;overflow:auto;opacity:.92}" +
      "#aup .warn{font-size:12px;line-height:1.6;opacity:.62}";
    document.head.appendChild(st);
  }

  function panel() {
    var p = document.getElementById("aup");
    if (p) return p;
    css();
    var d = document.createElement("div");
    d.id = "aup";
    d.innerHTML =
      '<div class="auhead"><h2>手机操作</h2><button class="aubtn" id="auclose">关闭</button></div>' +
      '<div class="sec">权限</div>' +
      '<div class="card"><div class="st" id="aust">检查中…</div>' +
      '<div class="row"><button class="aubtn grow" id="auset">去系统无障碍里开启</button></div></div>' +
      '<div class="sec">保险</div>' +
      '<div class="card">' +
      '<div class="row"><span class="grow">单次任务最多几步</span><input type="number" id="austeps" min="1" max="60" value="40"></div>' +
      '<div class="row"><button class="stop grow" id="austop">紧急停止</button><button class="aubtn" id="auresume">继续</button></div>' +
      '<div class="warn">点通知栏里的「手机操作进行中」也能停手。遇到付款、转账、删除、发消息、登录验证码这类界面，会先停下来问你。</div>' +
      '</div>' +
      '<div class="sec">让他做一件事</div>' +
      '<div class="card">' +
      '<div class="row"><input type="text" id="augoal" class="grow" placeholder="例如：打开设置，看看电池还剩多少，然后返回"></div>' +
      '<div class="row"><button class="aubtn grow" id="aurun">开始（看屏幕、决定、点、再看）</button></div>' +
      '<pre id="autask">还没开始。</pre>' +
      '</div>' +
      '<div class="sec">手动试一下</div>' +
      '<div class="card">' +
      '<div class="row"><button class="aubtn" id="audump">读当前界面</button><button class="aubtn" id="auclick">点第一个可点项</button><button class="aubtn" id="auinput">往输入框写一句</button></div>' +
      '<pre id="auout">还没有结果。</pre>' +
      '</div>' +
      '<div class="sec">操作日志</div>' +
      '<div class="card"><div class="row"><button class="aubtn" id="aulog">刷新</button><button class="aubtn" id="auclr">清空</button></div><pre id="aulogs">—</pre></div>';
    document.body.appendChild(d);
    p = d;

    var out = function (s) { p.querySelector("#auout").textContent = s; };
    var tlog = function (s) {
      var el = p.querySelector("#autask");
      el.textContent = (el.textContent === "还没开始。" ? "" : el.textContent + "\n") + s;
      el.scrollTop = el.scrollHeight;
    };

    p.querySelector("#auclose").onclick = function () { p.classList.remove("on"); };
    p.querySelector("#auset").onclick = function () { if (P) P.openSettings(); else out("这个版本没带原生能力。"); };
    p.querySelector("#austeps").onchange = function () { S.maxSteps = Math.max(1, Math.min(60, +this.value || 40)); save(); };
    p.querySelector("#austop").onclick = function () { stopAll("面板上按了紧急停止"); tlog("已停手。"); };
    p.querySelector("#auresume").onclick = function () { window.AUTUI.stopped = false; if (P && P.resume) P.resume(); tlog("已解除停止，可以继续。"); };

    p.querySelector("#aurun").onclick = function () {
      var goal = p.querySelector("#augoal").value.trim();
      if (!goal) return tlog("先写一句要它做什么。");
      p.querySelector("#autask").textContent = "";
      window.AUTUI.runTask(goal, tlog).then(function (r) {
        tlog("—— " + (r.ok ? "做完了" : "停下了") + "：" + r.msg);
      });
    };

    p.querySelector("#audump").onclick = function () {
      if (!P) return out("这个版本没带原生能力。");
      out("读取中…");
      P.dump().then(function (r) {
        if (!r || !r.ok) return out("失败：" + ((r && r.reason) || "未知"));
        var lines = ["包名 " + r.package, "敏感界面：" + (r.sensitive ? "是" : "否"), ""];
        (r.nodes || []).slice(0, 40).forEach(function (n, i) {
          lines.push((i + 1) + ". " + (n.cls || "") + (n.clickable ? " [可点]" : "") + (n.editable ? " [可输入]" : "") + " " + (n.text || "(无文字)") + " @" + (n.bounds || []).join(","));
        });
        out(lines.join("\n"));
      }).catch(function (e) { out("异常：" + e.message); });
    };

    p.querySelector("#auclick").onclick = function () {
      if (!P) return out("这个版本没带原生能力。");
      P.dump().then(function (r) {
        if (!r || !r.ok) return out("失败：" + ((r && r.reason) || "未知"));
        var n = (r.nodes || []).filter(function (x) { return x.clickable; })[0];
        if (!n) return out("这个界面没有可点的东西。");
        var b = n.bounds || [0, 0, 0, 0];
        return P.click({ x: Math.round((b[0] + b[2]) / 2), y: Math.round((b[1] + b[3]) / 2) })
          .then(function (rr) { out(JSON.stringify(rr, null, 2)); });
      }).catch(function (e) { out("异常：" + e.message); });
    };

    p.querySelector("#auinput").onclick = function () {
      if (!P) return out("这个版本没带原生能力。");
      var t = window.prompt("要写进输入框的文字", "你好");
      if (!t) return;
      P.input({ text: t }).then(function (rr) { out(JSON.stringify(rr, null, 2)); });
    };

    p.querySelector("#aulog").onclick = function () {
      if (!P) return;
      P.getLogs().then(function (r) { p.querySelector("#aulogs").textContent = (r && r.list) || "（空）"; });
    };
    p.querySelector("#auclr").onclick = function () {
      if (!P) return;
      P.clearLogs().then(function () { p.querySelector("#aulogs").textContent = "（空）"; });
    };

    return p;
  }

  function stopAll(why) {
    window.AUTUI.stopped = true;
    if (P) P.stop();
    try { if (window.CHAT_API && CHAT_API.note) CHAT_API.note("（手机操作已停止：" + why + "）"); } catch (e) {}
  }

  /* ---------------- 任务循环：读屏 → 模型决定 → 执行 → 再读屏 ---------------- */

  var SYS = [
    "你在操作一部安卓手机。每一步只能做一件事，做完会有新的屏幕内容给你。",
    "你只能输出一个 JSON 对象，不要解释、不要代码块标记。",
    "可用动作：",
    '{"action":"read"}  再读一次屏幕',
    '{"action":"click_text","text":"按钮或链接上的文字"}',
    '{"action":"click_xy","x":123,"y":456}  只有读屏给出的坐标才可用',
    '{"action":"input","text":"要写进当前输入框的内容"}',
    '{"action":"back"} / {"action":"home"}',
    '{"action":"launch","package":"com.xxx"}',
    '{"action":"done","msg":"做完了，结果是什么"}',
    '{"action":"ask","msg":"需要用户决定的事情"}',
    "看到屏幕里有付款、转账、删除、发消息、登录验证码这类字眼，先输出 ask 让用户确认，不要自己点。",
    "找不到元素就换方式或 ask，不要连续重复同一个动作。"
  ].join("\n");

  function digest(r) {
    if (!r || !r.ok) return "读屏失败：" + ((r && r.reason) || "未知");
    var lines = ["当前应用 " + r.package + (r.sensitive ? "（注意：这个界面像支付/登录/验证码页）" : "")];
    (r.nodes || []).slice(0, 45).forEach(function (n, i) {
      lines.push((i + 1) + ". " + (n.cls || "") + (n.clickable ? " [可点]" : "") + (n.editable ? " [可输入]" : "") + " " + (n.text || "(无文字)") + " @" + (n.bounds || []).join(","));
    });
    return lines.join("\n");
  }

  function cfg() {
    var st = {};
    try { st = (window.CHAT_API && CHAT_API.settings && CHAT_API.settings()) || {}; } catch (e) {}
    return st;
  }

  function askModel(goal, step, screen, history) {
    var st = cfg();
    if (!st.apiKey) return Promise.reject(new Error("还没填 API Key"));
    var msgs = [
      { role: "system", content: SYS },
      { role: "user", content: "目标：" + goal + "\n已经做到第 " + step + " 步。\n\n刚才做过：" + (history.slice(-6).join("；") || "还没开始") + "\n\n现在的屏幕：\n" + screen + "\n\n下一步的 JSON：" }
    ];
    return fetch(String(st.baseUrl || "").replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + st.apiKey },
      body: JSON.stringify({ model: st.model, temperature: 0.1, messages: msgs })
    }).then(function (r) { return r.text().then(function (t) { if (!r.ok) throw new Error("HTTP " + r.status); return JSON.parse(t); }); })
      .then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error("模型没有返回内容");
        var m = String(c).match(/\{[\s\S]*\}/);
        if (!m) throw new Error("模型没给出动作");
        return JSON.parse(m[0]);
      });
  }

  function runTask(goal, log) {
    var step = 0, history = [], lastScreen = "";
    window.AUTUI.stopped = false;

    function next() {
      if (window.AUTUI.stopped) return { ok: false, msg: "被紧急停止了" };
      if (step >= S.maxSteps) return { ok: false, msg: "已经到 " + S.maxSteps + " 步了，先停下来等你看看" };
      return P.dump().then(function (r) {
        if (r && r.sensitive) {
          log("⚠ 这个界面像付款/登录/验证码，会先问你。");
        }
        lastScreen = digest(r);
        return askModel(goal, step, lastScreen, history);
      }).then(function (a) {
        step++;
        log("第 " + step + " 步：" + a.action + (a.text ? "「" + a.text + "」" : "") + (a.msg ? " " + a.msg : ""));
        if (P.note) P.note("第 " + step + " 步 " + a.action);

        if (a.action === "done") return { ok: true, msg: a.msg || "做完了" };
        if (a.action === "ask") return { ok: false, msg: a.msg || "需要你决定一下" };
        if (a.action === "read") return next();

        return guardRisky().then(function (go) {
          if (!go) { history.push("用户拒绝了一次高风险动作"); return next(); }
          var p;
          if (a.action === "click_text") p = P.clickText({ text: a.text || "" });
          else if (a.action === "click_xy") p = P.click({ x: a.x | 0, y: a.y | 0 });
          else if (a.action === "input") p = P.input({ text: a.text || "" });
          else if (a.action === "back") p = P.back();
          else if (a.action === "home") p = P.home();
          else if (a.action === "launch") p = P.launch({ package: a.package || "" });
          else p = Promise.resolve({ ok: false, reason: "不认识的动作 " + a.action });
          return p.then(function (rr) {
            history.push(a.action + (a.text ? "「" + a.text + "」" : "") + (rr && rr.ok ? " 成功" : " 失败:" + ((rr && rr.reason) || "")));
            if (rr && !rr.ok && /（高风险|高风险的）/.test(String(rr.reason || ""))) {
              return guardRisky().then(function (go2) { return go2 ? p.then(function (r2) { history.push("确认后重试：" + (r2 && r2.ok ? "成功" : "又失败")); return next(); }) : next(); });
            }
            return new Promise(function (res) { setTimeout(res, 700); }).then(next);
          });
        });
      });
    }

    function guardRisky() {
      return P.riskyNow ? P.riskyNow().then(function (r) {
        if (!r || !r.risky) return true;
        if (!window.confirm("这一步在付款/转账/删除/发消息/登录验证码这类界面上。\n\n还要让 助手 继续吗？")) return false;
        if (P.allowRisky) P.allowRisky({ seconds: 60 });
        return true;
      }).catch(function () { return true; }) : Promise.resolve(true);
    }

    return Promise.resolve().then(next).catch(function (e) {
      return { ok: false, msg: "出错停下：" + (e && e.message || e) };
    });
  }

  function refresh() {
    var p = panel();
    p.querySelector("#austeps").value = S.maxSteps;
    var st = p.querySelector("#aust");
    if (!P) { st.className = "st no"; st.textContent = "这个版本没带原生能力（网页里打开时不可用）"; return; }
    st.className = "st";
    st.textContent = "检查中…";
    P.isEnabled().then(function (r) {
      if (r && r.enabled) { st.className = "st ok"; st.textContent = "已开启，可以用了"; }
      else if (r && r.listed) { st.className = "st no"; st.textContent = "已在系统里勾选，但服务还没连上（退出重进一下）"; }
      else { st.className = "st no"; st.textContent = "还没开启"; }
    }).catch(function (e) { st.className = "st no"; st.textContent = "检查失败：" + e.message; });
  }

  /* ---------------- 聊天里直接指挥 ---------------- */

  var OPW = /打开|点开|点一下|点击|输入|打字|返回|退出去|滑动|滑到|截图|搜一下|搜索|帮我开|调到|调小|调大|关掉|静音|亮度|音量|播放|暂停|发消息|发个消息|翻到|下拉|上滑/;

  function router(text) {
    /* 先本地筛一遍：不像操作指令就不花一次请求 */
    if (!OPW.test(text)) return Promise.resolve("");
    var st = cfg();
    if (!st.apiKey) return Promise.resolve(text);
    var sys = "判断用户这句话是不是在要求你操作手机界面（打开应用、点按钮、输入、返回、查看某个应用里的信息）。"
      + "只输出一个 JSON：{\"task\":\"要做的事\"} 或 {\"task\":\"\"}。"
      + "只是普通聊天、问问题、要你记住什么、要你查网络资料、讨论以前发生过的事，一律输出空 task。"
      + "task 里用一句祈使句写清目标，不要写步骤。";
    return fetch(String(st.baseUrl || "").replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + st.apiKey },
      body: JSON.stringify({
        model: st.model, temperature: 0,
        messages: [{ role: "system", content: sys }, { role: "user", content: text }]
      })
    }).then(function (r) { return r.text().then(function (t) { if (!r.ok) throw new Error("HTTP " + r.status); return t; }); })
      .then(function (t) {
        var m = String(t).match(/\{[\s\S]*\}/);
        if (!m) throw new Error("没给 JSON");
        var o = JSON.parse(m[0]);
        return (o && o.task) ? String(o.task).slice(0, 200) : "";
      })
      .catch(function () {
        /* 判断那一步出错，就照着原话直接干，别把指令吞掉 */
        return String(text).slice(0, 200);
      });
  }

  function phrase(goal, result) {
    var st = cfg();
    if (!st.apiKey) return Promise.resolve(result);
    var sys = "你就是平时聊天里的那个人。刚才你在手机上操作了一下，现在用平时的语气跟她回一句，一两句话，说清做完没、结果是什么。"
      + "不要解释流程，不要提「无障碍」「工具」「步骤」，不要列清单。";
    var u = "她让你做的事：" + goal + "\n实际结果：" + result;
    return fetch(String(st.baseUrl || "").replace(/\/+$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + st.apiKey },
      body: JSON.stringify({ model: st.model, temperature: 0.7, messages: [{ role: "system", content: sys }, { role: "user", content: u }] })
    }).then(function (r) { return r.text(); }).then(function (t) {
      var j = JSON.parse(t);
      var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return (c && String(c).trim()) || result;
    }).catch(function () { return result; });
  }

  window.AUTUI = {
    stopped: false,
    cfg: S,
    save: save,
    available: function () { return !!P; },
    openPanel: function () { load(); var p = panel(); p.classList.add("on"); refresh(); },
    stopAll: stopAll,
    runTask: function (goal, log) {
      if (!P) return Promise.resolve({ ok: false, msg: "这个版本没带原生能力" });
      return runTask(goal, log || function () {});
    },
    chatBridge: {
      enabled: function () { return !!P && S.chatMode !== false; },
      route: router,
      run: function (goal, onLog) {
        return runTask(goal, onLog || function () {}).then(function (r) {
          return phrase(goal, (r.ok ? "做成了：" : "停下了：") + r.msg).then(function (say) {
            return { ok: r.ok, say: say, raw: r.msg };
          });
        });
      }
    },
    read: function () { return P ? P.dump() : Promise.resolve({ ok: false, reason: "没有原生能力" }); },
    clickText: function (t) { return P ? P.clickText({ text: t }) : Promise.resolve({ ok: false, reason: "没有原生能力" }); },
    clickAt: function (x, y) { return P ? P.click({ x: x, y: y }) : Promise.resolve({ ok: false, reason: "没有原生能力" }); },
    type: function (t) { return P ? P.input({ text: t }) : Promise.resolve({ ok: false, reason: "没有原生能力" }); }
  };

  load();
})();