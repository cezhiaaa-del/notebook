/* 启动引导：主题抢占、首屏渲染、启动计时、启动画面淡出 */
(function () {
  var t0 = window.__t0 || Date.now();
  var BOOT = window.__boot = { t0: t0 };
  function mark(k) { BOOT[k] = Date.now() - t0; }

  function hideBoot() {
    var el = document.getElementById("bootwrap");
    if (!el || el.className.indexOf("gone") >= 0) return;
    el.className += " gone";
    setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 420);
  }

  mark("scriptsReady");

  var night = false;
  try { night = localStorage.getItem("nb.mode") === "night"; } catch (e) {}
  window.__setMode = function () {
    try { document.body.classList.toggle("night", night); } catch (e) {}
    try { localStorage.setItem("nb.mode", night ? "night" : "day"); } catch (e) {}
  };
  window.__setMode();
  mark("modeApplied");

  // 首屏渲染完成后由 chat.js 回调
  window.__bootHook = function (tag) {
    mark(tag || "firstRender");
    hideBoot();
    var C = window.Capacitor;
    try {
      if (C && C.Plugins && C.Plugins.SplashScreen) C.Plugins.SplashScreen.hide();
    } catch (e) {}
    setTimeout(function () {
      mark("settled");
      BOOT.rd = window.__bootRd || {};
      BOOT.draw = window.__bootDraw || {};
      BOOT.mem = (performance.memory && performance.memory.usedJSHeapSize)
        ? Math.round(performance.memory.usedJSHeapSize / 1048576) + "MB" : "-";
      var txt = JSON.stringify(BOOT);
      try { console.log("[boot] " + txt); } catch (e) {}
      try { localStorage.setItem("nb.bootLast", txt); } catch (e) {}
    }, 120);
  };

  // 兜底：无论如何 2.8 秒后把启动画面收掉
  setTimeout(hideBoot, 2800);

  var app = document.getElementById("app");
  try {
    if (window.Chat && Chat.mount) Chat.mount(app, {});
    else hideBoot();
  } catch (e) {
    console.error("[boot] mount failed", e);
    hideBoot();
  }
})();