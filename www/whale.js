/* 悬浮鲸鱼：逐帧动画 + 音效 + 水滴菜单 + 反应动画 + 气泡 */
(function () {
  var P = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Whale) || null;
  var META = {
    1: { n: 6, fps: 5, name: "待机" },
    2: { n: 6, fps: 6, name: "听着" },
    3: { n: 6, fps: 3, name: "想着" },
    4: { n: 4, fps: 6, name: "说着" },
    5: { n: 6, fps: 8, name: "操作中" }
  };
  var FW = 72, FH = 57, ZOOM = 2;
  var S = { shown: false, state: 1, permitted: false, mode: "tap" };
  var CFG = { sfxOn: true, vol: 0.7, chime: "bo", chatty: 1, bubbleOtherApps: false };
  var LOG = [];

  function say(t) {
    LOG.push(new Date().toTimeString().slice(0, 8) + "  " + t);
    if (LOG.length > 200) LOG.shift();
    var el = document.getElementById("whlog");
    if (el) el.textContent = LOG.slice(-40).join("\n");
  }

  function css() {
    if (document.getElementById("whale-css")) return;
    var st = document.createElement("style");
    st.id = "whale-css";
    var kf = "";
    [4, 6].forEach(function (n) {
      kf += "@keyframes whf" + n + "{from{background-position:0 0}to{background-position:-" + (FW * ZOOM * n) + "px 0}}";
    });
    st.textContent = "" +
      "#whp{position:fixed;inset:0;z-index:9992;background:#f6f4f1;overflow:auto;padding:calc(56px + env(safe-area-inset-top)) 16px 40px;display:none}" +
      "body.night #whp{background:#17140f}" +
      "#whp.on{display:block}" +
      "#whp .whhead{position:fixed;left:0;right:0;top:0;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;display:flex;align-items:center;gap:8px;background:inherit;border-bottom:1px solid rgba(0,0,0,.07);z-index:2}" +
      "#whp h2{font-size:15px;letter-spacing:.08em;margin-right:auto}" +
      "#whp .wbtn{border:1px solid rgba(0,0,0,.16);border-radius:8px;padding:6px 10px;font-size:13px;background:transparent;color:inherit}" +
      "#whp .sec{margin:18px 0 6px;font-size:12px;letter-spacing:.1em;opacity:.62}" +
      "#whp .card{border:1px solid rgba(0,0,0,.09);border-radius:10px;padding:12px;margin:6px 0}" +
      "body.night #whp .card{border-color:rgba(255,255,255,.1)}" +
      "#whp .ok{color:#3f7a4f}#whp .no{color:#a9543f}" +
      "#whp .row{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}" +
      "#whp .cell{flex:0 0 auto;text-align:center;font-size:11px;opacity:.8}" +
      "#whp .cell i{display:block;width:" + (FW * ZOOM) + "px;height:" + (FH * ZOOM) + "px;background-repeat:no-repeat;background-size:" + (FW * ZOOM * 6) + "px " + (FH * ZOOM) + "px;image-rendering:pixelated;image-rendering:crisp-edges}" +
      "#whp .d4{animation:whf4 linear infinite}" +
      "#whp .d6{animation:whf6 linear infinite}" +
      "#whp .line{display:flex;align-items:center;gap:10px;margin:10px 0;font-size:13px}" +
      "#whp .line .grow{flex:1}" +
      "#whp select{background:transparent;color:inherit;border:1px solid rgba(0,0,0,.16);border-radius:6px;padding:4px 6px;font:13px inherit}" +
      "#whp input[type=range]{flex:1;min-width:120px;margin:0;padding:0;border:0;background:transparent;accent-color:#c98a8a}" +
      "#whp input[type=range]::-webkit-slider-thumb{-webkit-appearance:none}" +
      "#whp pre{white-space:pre-wrap;word-break:break-all;font:12px/1.5 monospace;margin:6px 0 0;max-height:200px;overflow:auto;opacity:.85}" +
      "#whp .warn{font-size:12px;line-height:1.7;opacity:.62}" + kf;
    document.head.appendChild(st);
  }

  function cellHtml(i) {
    var m = META[i];
    return '<div class="cell"><i class="d' + m.n + '" style="background-image:url(whale/strip' + i + '.png);animation-duration:' +
      (m.n / m.fps).toFixed(2) + 's"></i>' + i + ' ' + m.name + '</div>';
  }

  function panel() {
    var p = document.getElementById("whp");
    if (p) return p;
    css();
    var d = document.createElement("div");
    d.id = "whp";
    var cells = "";
    for (var i = 1; i <= 5; i++) cells += cellHtml(i);
    d.innerHTML =
      '<div class="whhead"><button type="button" class="wbtn" id="whback">‹</button><h2>悬浮鲸鱼</h2></div>' +
      '<div class="sec">权限</div>' +
      '<div class="card"><div id="whperm" class="st">检查中…</div>' +
      '<div style="margin-top:10px"><button type="button" class="wbtn" id="whopen">去系统里开「显示在其他应用上层」</button></div></div>' +
      '<div class="sec">放上去</div>' +
      '<div class="card"><div style="display:flex;gap:10px"><button type="button" class="wbtn" id="whshow">放到屏幕上</button><button type="button" class="wbtn" id="whhide">收起来</button></div>' +
      '<pre class="warn" id="whmsg">单击＝音效＋弹一下＋小水花（点按模式还管说话）；长按＝水滴菜单；双击＝回到应用；拖动＝挪位置。</pre></div>' +
      '<div class="sec">五种状态（这里已经在动）</div>' +
      '<div class="card"><div class="row">' + cells + '</div>' +
      '<pre class="warn">切状态时等当前这帧播完再切，会弹一下。连续点 5 下会转圈，点多了会害羞。</pre></div>' +
      '<div class="sec">音效</div>' +
      '<div class="card">' +
      '<div class="line"><span class="grow">鲸鱼音效</span><label class="sw"><input type="checkbox" id="whsfx"><i class="swk"></i></label></div>' +
      '<div class="line"><span class="grow">音量</span><input type="range" id="whvol" min="0" max="100" step="1"><span id="whvolv" style="width:42px;text-align:right;font-variant-numeric:tabular-nums">70%</span></div>' +
      '<div class="line"><span class="grow">单击音</span><select id="whchime"><option value="bo">啵（短短的气泡声）</option><option value="ding">叮（清脆小铃）</option></select></div>' +
      '<pre class="warn">遵守系统静音：静音或媒体音量为 0 时不响。用的是 SoundPool 预加载，不抢 助手 说话的音频焦点。</pre></div>' +
      '<div class="sec">气泡</div>' +
      '<div class="card">' +
      '<div class="line"><span class="grow">话痨程度</span><select id="whchatty"><option value="0">安静（只说做完/出错）</option><option value="1">普通</option><option value="2">话多</option></select></div>' +
      '<div class="line"><span class="grow">在其他应用上方也显示气泡</span><label class="sw"><input type="checkbox" id="whbao"><i class="swk"></i></label></div>' +
      '<pre class="warn">气泡默认只在 Lunelay 里出现，免得挡视频。待机闲聊要隔 60~120 秒才可能冒一句。</pre></div>' +
      '<div class="sec">手动试</div>' +
      '<div class="card"><div class="row" id="whset"></div>' +
      '<div class="row" style="margin-top:10px"><button type="button" class="wbtn" id="whsay">随机说一句</button><button type="button" class="wbtn" id="whshy">害羞一下</button><button type="button" class="wbtn" id="whspin">转个圈</button><button type="button" class="wbtn" id="whdbg">调试圆</button><button type="button" class="wbtn" id="whinfo">读水滴数值</button></div></div>' +
      '<div class="sec">事件</div>' +
      '<div class="card"><pre id="whlog">（还没点过）</pre></div>' +
      '<div class="sec">说明</div>' +
      '<div class="card"><pre class="warn">肚子和眼睛的白色是设计的一部分，不会被抠掉。像素图全部整数倍最近邻放大。这是读屏式操作，部分操作无法撤销。</pre></div>';
    document.body.appendChild(d);

    var setRow = d.querySelector("#whset");
    for (var k = 1; k <= 5; k++) {
      (function (n) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "wbtn";
        b.textContent = n + " " + META[n].name;
        b.onclick = function () { setState(n); say("切成 " + META[n].name); };
        setRow.appendChild(b);
      })(k);
    }

    d.querySelector("#whback").onclick = function () { d.classList.remove("on"); };
    d.querySelector("#whopen").onclick = function () {
      if (!P) { d.querySelector("#whperm").textContent = "网页里没有这个能力"; return; }
      P.requestPermission().catch(function () {});
    };
    d.querySelector("#whshow").onclick = function () {
      show(1).then(function (r) {
        d.querySelector("#whmsg").textContent = r.ok ? ("放上去了，" + r.width + "×" + r.height + "px（" + r.mult + " 倍）") : ("没放上去：" + r.reason);
      });
    };
    d.querySelector("#whhide").onclick = function () { hide(); };

    var sfxOn = d.querySelector("#whsfx"), vol = d.querySelector("#whvol");
    var chime = d.querySelector("#whchime"), chatty = d.querySelector("#whchatty"), bao = d.querySelector("#whbao");
    sfxOn.onchange = function () { CFG.sfxOn = sfxOn.checked; pushCfg(); };
    vol.oninput = function () {
      var v = Math.max(0, Math.min(100, Math.round(+vol.value)));
      vol.value = v;
      CFG.vol = v / 100;
      var lab = d.querySelector("#whvolv");
      if (lab) lab.textContent = v + "%";
      pushCfg().then(function (r) {
        if (r && typeof r.vol === "number") {
          CFG.vol = r.vol;
          var back = Math.round(r.vol * 100);
          if (back !== v) { vol.value = back; if (lab) lab.textContent = back + "%"; }
        }
      });
    };
    chime.onchange = function () { CFG.chime = chime.value; pushCfg(); say("单击音改成 " + (chime.value === "bo" ? "啵" : "叮")); };
    chatty.onchange = function () { CFG.chatty = +chatty.value; pushCfg(); };
    bao.onchange = function () { CFG.bubbleOtherApps = bao.checked; pushCfg(); };
    d.querySelector("#whsay").onclick = function () { if (P && P.say) P.say({ scene: "tap" }); };
    d.querySelector("#whshy").onclick = function () { if (P && P.react) P.react({ kind: "shy" }); if (P && P.say) P.say({ scene: "shy", variant: "粉" }); };
    d.querySelector("#whspin").onclick = function () { if (P && P.react) P.react({ kind: "spin" }); if (P && P.say) P.say({ scene: "tap_many", variant: "黄" }); };
    d.querySelector("#whinfo").onclick = function () {
      if (!P || !P.debugInfo) { say("这个版本没有调试接口"); return; }
      P.debugInfo().then(function (r) {
        if (!r || !r.points) { say("还没有弹过水滴，先长按鲸鱼一次再来读"); return; }
        var str = "density=" + r.density + " C=(" + Math.round(r.cx) + "," + Math.round(r.cy) + ")"
          + " R=" + Math.round(r.R) + " D=" + Math.round(r.D) + " θ0=" + Math.round(r.theta0) + "°"
          + (r.ok ? "" : "（旋转一圈都不合法，用了兜底）");
        var i;
        for (i = 0; i < r.points.length; i++) {
          var pt = r.points[i];
          str += "\n" + ["挂断", "模式", "停止"][i] + " (" + Math.round(pt.x) + "," + Math.round(pt.y) + ") 距C=" + Math.round(pt.dist);
        }
        LOG.push(new Date().toTimeString().slice(0, 8) + "  " + str.replace(/\n/g, " | "));
        var el = document.getElementById("whlog");
        if (el) el.textContent = LOG.slice(-12).join("\n");
      }).catch(function () { say("读不到调试数值"); });
    };

    var dbg = false;
    d.querySelector("#whdbg").onclick = function () {
      dbg = !dbg;
      if (P && P.debugCircle) P.debugCircle({ on: dbg });
      say("调试圆 " + (dbg ? "开，长按鲸鱼能看到半径圆" : "关"));
    };
    return d;
  }

  function fillCfg() {
    var p = document.getElementById("whp");
    if (!p) return;
    var e;
    if ((e = p.querySelector("#whsfx"))) e.checked = !!CFG.sfxOn;
    if ((e = p.querySelector("#whvol"))) e.value = Math.round(CFG.vol * 100);
    var lab = p.querySelector("#whvolv");
    if (lab) lab.textContent = Math.round(CFG.vol * 100) + "%";
    if ((e = p.querySelector("#whchime"))) e.value = CFG.chime;
    if ((e = p.querySelector("#whchatty"))) e.value = String(CFG.chatty);
    if ((e = p.querySelector("#whbao"))) e.checked = !!CFG.bubbleOtherApps;
  }

  function pushCfg() {
    if (!P || !P.setConfig) return Promise.resolve({});
    return P.setConfig({
      sfxOn: CFG.sfxOn, vol: CFG.vol, chime: CFG.chime,
      chatty: CFG.chatty, bubbleOtherApps: CFG.bubbleOtherApps
    }).catch(function () { return {}; });
  }

  function refresh() {
    var p = document.getElementById("whp");
    if (!p) return;
    if (!P) { p.querySelector("#whperm").textContent = "网页里没有这个能力"; return; }
    P.isPermitted().then(function (r) {
      S.permitted = !!r.permitted;
      S.shown = !!r.shown;
      S.mode = r.mode || S.mode;
      var el = p.querySelector("#whperm");
      if (!el) return;
      el.className = "st " + (S.permitted ? "ok" : "no");
      el.textContent = (S.permitted ? "已开启，可以放鲸鱼了" : "还没开权限，鲸鱼放不上去") + (S.shown ? " · 现在在屏幕上" : "");
    }).catch(function () {});
    if (P.getConfig) P.getConfig().then(function (c) { CFG = c; fillCfg(); }).catch(function () {});
  }

  function show(st) {
    if (!P) return Promise.resolve({ ok: false, reason: "网页里没有这个能力" });
    return P.show({ state: st || S.state }).then(function (r) {
      S.shown = true;
      if (st) S.state = st;
      say("放上去了，状态 " + S.state);
      refresh();
      return r;
    }).catch(function (e) {
      say("没放上去：" + ((e && e.message) || e));
      return { ok: false, reason: (e && e.message) || String(e) };
    });
  }

  function hide() {
    if (!P) return Promise.resolve({ ok: false });
    return P.hide().then(function (r) {
      S.shown = false;
      say("收起来了");
      refresh();
      return r;
    }).catch(function () { return { ok: false }; });
  }

  function setState(n) {
    S.state = n;
    if (!P) return Promise.resolve({ ok: false });
    return P.setState({ state: n }).catch(function () {});
  }

  function setMini(on) {
    if (P && P.setMini) { try { P.setMini({ on: !!on }); } catch (e) {} }
  }

  function setMode(m) {
    S.mode = m;
    if (P && P.mode) P.mode({ mode: m });
  }

  if (P && P.addListener) {
    P.addListener("whaleAction", function (e) {
      var t = e && e.type;
      if (t === "tap") {
        say("单击");
      } else if (t === "double") {
        if (window.CALL && CALL.isMin && CALL.isMin()) { CALL.restore(); say("双击 → 回到通话"); }
        else say("双击 → 回到应用");
      } else if (t === "drop") {
        var k = e.key;
        if (k === "back") {
          say("水滴 → 回到通话");
          try { if (window.CALL && CALL.restore) CALL.restore(); } catch (err) {}
        } else if (k === "hangup") {
          say("水滴 → 挂断");
          try { if (window.CALL && CALL.active) CALL.close(); } catch (err) {}
        } else if (k === "mode") {
          var m = "tap";
          try { if (window.CALL && CALL.toggleLive) m = CALL.toggleLive() ? "live" : "tap"; } catch (err) {}
          setMode(m);
          say("水滴 → 模式切到 " + (m === "live" ? "连续监听" : "点击说话"));
        } else if (k === "stop") {
          say("水滴 → 停止手机操作");
          try { if (window.AUTUI && AUTUI.stop) AUTUI.stop(); } catch (err) {}
          setState(1);
        }
      }
    });
  }

  window.WHALE = {
    open: function () { panel().classList.add("on"); refresh(); },
    show: show, hide: hide, setState: setState, setMode: setMode, setMini: setMini,
    state: function () { return S.state; },
    shown: function () { return S.shown; },
    mode: function () { return S.mode; },
    config: function () { return CFG; },
    pushConfig: pushCfg,
    say: function (scene, variant) { if (P && P.say) P.say({ scene: scene, variant: variant }); },
    react: function (kind) { if (P && P.react) P.react({ kind: kind }); },
    bubble: function (text, variant) { if (P && P.bubble) P.bubble({ text: text, variant: variant || "白" }); },
    debugCircle: function (on) { if (P && P.debugCircle) P.debugCircle({ on: !!on }); },
    debugInfo: function () { return P && P.debugInfo ? P.debugInfo() : Promise.resolve({}); },
    log: function () { return LOG.slice(); }
  };
})();