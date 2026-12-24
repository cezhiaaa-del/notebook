/* 通话这一层：前台服务保命 + 音频聚焦让位 + 鲸鱼状态同步 */
(function () {
  var P = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Whale) || null;
  var ducked = false, running = false;

  function start() {
    if (!P || running) return Promise.resolve({ ok: false });
    running = true;
    return P.callStart().then(function (r) { return r; }).catch(function () { return { ok: false }; });
  }

  function stop() {
    if (!P) return Promise.resolve({ ok: false });
    running = false;
    duck(false);
    return P.callStop().then(function (r) { return r; }).catch(function () { return { ok: false }; });
  }

  function duck(on) {
    on = !!on;
    if (!P || ducked === on) return;
    ducked = on;
    P.duck({ on: on }).catch(function () {});
  }

  /* listening→2 听着 / thinking→3 想着 / speaking→4 说着 / 其他→1 待机 */
  function sync(sv) {
    var m = { listening: 2, thinking: 3, speaking: 4 };
    if (window.WHALE) {
      try { WHALE.setState(m[sv] || 1); } catch (e) {}
      var sc = m[sv] ? sv : "";
      if (sc) { try { WHALE.say(sc, sc === "speaking" ? "粉" : "白"); } catch (e) {} }
    }
    duck(sv === "speaking");
    armIdle();
  }

  /* 待机闲聊：60~120 秒才可能冒一句，只在通话中、应用可见、且鲸鱼不在动的时候 */
  var idleTimer = null;
  function armIdle() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    var wait = 60000 + Math.random() * 60000;
    idleTimer = setTimeout(function () {
      idleTimer = null;
      try {
        var st = window.WHALE && WHALE.state();
        if (window.CALL && CALL.active && st === 1 && document.visibilityState === "visible") {
          WHALE.say("idle", "白");
        }
      } catch (e) {}
      armIdle();
    }, wait);
  }

  /* 点鲸鱼＝开始/结束说话：通话中用通话自己的开关 */
  function onTap() {
    if (window.CALL && CALL.active && typeof CALL.talk === "function") {
      try { CALL.talk(); } catch (e) {}
      return true;
    }
    return false;
  }

  window.WHALECALL = {
    start: start, stop: stop, duck: duck, sync: sync, onTap: onTap,
    running: function () { return running; },
    ducked: function () { return ducked; }
  };
})();