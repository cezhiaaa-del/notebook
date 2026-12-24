(function () {
  var P = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NotifyIo) || null;
  function S() { try { return (window.CHAT_API && CHAT_API.settings) ? (CHAT_API.settings() || {}) : {}; } catch (e) { return {}; } }
  function isOn() { return S().notifyOn !== false; }
  function previewOn() { return S().notifyPreview !== false; }
  function isForeground() {
    try { return document.visibilityState === "visible"; } catch (e) { return true; }
  }
  function ensurePerm() {
    if (!P || !P.requestPermission) return;
    try {
      P.checkPermission().then(function (r) {
        if (r && r.granted) return;
        var s = S();
        if (s.notifyAsked) return;
        s.notifyAsked = true;
        try { if (window.CHAT_API && CHAT_API.saveSettings) CHAT_API.saveSettings(); } catch (e) {}
        return P.requestPermission();
      }).catch(function () {});
    } catch (e) {}
  }
  function cleanText(raw) {
    var t = String(raw == null ? "" : raw);
    t = t.replace(/\[\s*(?:\u7528\u6237\u53d1\u4e86\u8bed\u97f3|\u8bed\u97f3|\u8868\u60c5)[:\uff1a]?[^\]]*\]/g, " ");
    t = t.replace(/\[[^\[\]\n]{1,40}\]/g, " ");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  }
  function notifyReply(o) {
    if (!P || !P.notify) return;
    if (!isOn()) return;
    if (isForeground()) return;
    var text = cleanText(o && o.text);
    var body = previewOn() ? text : "\u53d1\u6765\u4e00\u6761\u6d88\u606f";
    if (!body) body = "\u53d1\u6765\u4e00\u6761\u6d88\u606f";
    if (body.length > 160) body = body.slice(0, 160) + "\u2026";
    try {
      P.notify({
        id: 9801,
        title: String((o && o.title) || "\u6d88\u606f"),
        body: body,
        avatar: String((o && o.avatar) || "")
      });
    } catch (e) {}
  }
  function handleLaunch() {
    if (!P || !P.getLaunchAction) return;
    try {
      P.getLaunchAction().then(function (r) {
        if (r && r.page === "chat") {
          var mup = document.getElementById("mup");
          if (mup && mup.classList.contains("on")) {
            var x = document.getElementById("mux");
            if (x) x.click();
          }
        }
      }).catch(function () {});
    } catch (e) {}
  }
  window.NOTIFY = { notifyReply: notifyReply, ensurePerm: ensurePerm, isOn: isOn };
  window.addEventListener("load", function () { setTimeout(ensurePerm, 1500); setTimeout(handleLaunch, 1200); });
  document.addEventListener("visibilitychange", function () { if (isForeground()) { try { P && P.requestPermission && ensurePerm(); } catch (e) {} } });
})();
