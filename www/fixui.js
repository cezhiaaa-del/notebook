(function () {
  var doc = document, root = doc.documentElement;
  if (!root) return;

  /* ---------- 1. 固定布局高度：--app-h 只读一次，只有横竖屏切换才更新 ---------- */
  function setAppH() {
    var h = window.innerHeight || root.clientHeight || 0;
    if (h > 0) root.style.setProperty("--app-h", Math.round(h) + "px");
  }
  setAppH();
  var lastW = window.innerWidth;
  window.addEventListener("orientationchange", function () { setTimeout(setAppH, 250); });
  window.addEventListener("resize", function () {
    /* 键盘弹出会改变 innerHeight，但宽度不变 → 不改 --app-h */
    if (Math.abs(window.innerWidth - lastW) > 4) { lastW = window.innerWidth; setTimeout(setAppH, 250); }
  });

  /* ---------- 2. 注入样式：禁缩放 + 禁选中 + 音乐页固定高 + 输入栏位移 ---------- */
  var st = doc.createElement("style");
  st.id = "fixui-css";
  st.textContent = [
    "html,body{touch-action:pan-x pan-y;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;}",
    "input,textarea,[contenteditable='true']{-webkit-user-select:text;user-select:text;}",
    "#mup{top:0!important;left:0!important;right:0!important;bottom:auto!important;height:var(--app-h,100vh)!important;}",
    "#mup .saybar{transition:transform .16s ease;}",
    "#mup .inner{position:absolute;inset:0;height:100%;}",
  ].join("\n");
  doc.head.appendChild(st);

  /* ---------- 3. 拦截浏览器缩放手势 ---------- */
  doc.addEventListener("gesturestart", function (e) { e.preventDefault(); }, { passive: false });
  doc.addEventListener("gesturechange", function (e) { e.preventDefault(); }, { passive: false });
  doc.addEventListener("touchmove", function (e) {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });
  doc.addEventListener("dblclick", function (e) { e.preventDefault(); }, { passive: false });

  /* 双击放大：只拦「非控件」的快速二连点，避免误伤按钮 */
  var lastT = 0, lastX = 0, lastY = 0;
  function isCtl(t) {
    try {
      if (!t || !t.closest) return false;
      return !!t.closest("button,input,textarea,select,a,[contenteditable='true'],#mup .ctl,#mup .caltabs,#mup .pills");
    } catch (e) { return false; }
  }
  doc.addEventListener("touchend", function (e) {
    var t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    var now = Date.now();
    var quick = (now - lastT) < 300 && Math.abs(t.clientX - lastX) < 30 && Math.abs(t.clientY - lastY) < 30;
    if (quick && !isCtl(e.target)) {
      try { e.preventDefault(); } catch (err) {}
    }
    lastT = now; lastX = t.clientX; lastY = t.clientY;
  }, { passive: false });

  /* ---------- 4. 键盘高度 → 只挪输入栏 ---------- */
  function kbHeight() {
    var appH = parseFloat(root.style.getPropertyValue("--app-h")) || window.innerHeight || 0;
    var v = window.visualViewport;
    var vh = v ? v.height : window.innerHeight;
    var off = v ? (v.offsetTop || 0) : 0;
    var kb = Math.round(appH - vh - off);
    return kb > 60 ? kb : 0;
  }
  function updKb() {
    var kb = kbHeight();
    root.style.setProperty("--kb-h", kb + "px");
    root.setAttribute("data-kb", kb > 0 ? "1" : "0");
    var mup = doc.getElementById("mup");
    if (mup && mup.classList.contains("on")) {
      var sb = mup.querySelector(".saybar");
      if (sb) sb.style.transform = kb > 0 ? ("translateY(-" + kb + "px)") : "";
      /* 气泡区被挡住时让它自己滚 */
      if (kb > 0) mup.classList.add("kb"); else mup.classList.remove("kb");
    }
    if (kb > 0) {
      try { if (window.scrollY || window.pageYOffset) window.scrollTo(0, 0); } catch (e) {}
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", updKb);
    window.visualViewport.addEventListener("scroll", updKb);
  }
  window.addEventListener("resize", function () { setTimeout(updKb, 60); });
  window.addEventListener("orientationchange", function () { setTimeout(updKb, 300); });
  setTimeout(updKb, 200);
  window.__fixuiKb = updKb;
})();