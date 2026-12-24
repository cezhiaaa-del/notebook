/* chat.js — 聊天（OpenAI 兼容接口，非流式）
 * 用法：Chat.mount(容器元素)
 * 数据：chat/settings.json（含 API Key，只存在应用私有目录）、chat/history.json
 * 版式：与旧版一致（.cbar / .cl / .ci / .cf 单列表单），只追加人设与记忆两栏
 */
(function () {
  "use strict";
  var FS = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem;
  function rd(p) {
    var t = Date.now();
    function done(v, err) {
      try {
        var L = window.__bootRd || (window.__bootRd = {});
        L[p] = (Date.now() - t) + "ms/" + (v ? v.length : 0) + "B" + (err ? "/ERR" : "");
      } catch (e) {}
      return v;
    }
    if (FS) return FS.readFile({ path: p, directory: "DATA", encoding: "utf8" })
      .then(function (r) { return done(r.data); }, function (e) { return done(null, true); });
    try { return Promise.resolve(done(localStorage.getItem(p))); } catch (e) { return Promise.resolve(done(null, true)); }
  }
  function wr(p, s) {
    if (FS) return FS.writeFile({ path: p, data: s, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(p, s); } catch (e) {}
    return Promise.resolve();
  }
  function jp(s, d) { try { var v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
  function esc(s) { var A = String.fromCharCode(38), Q = String.fromCharCode(34); s = String(s == null ? "" : s); return s.split(A).join(A + "amp;").split("<").join(A + "lt;").split(">").join(A + "gt;").split(Q).join(A + "quot;"); }

  function clean(s){return s.replace(/\\(["'])/g,function(_,c){return c;})}
var SET = {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-v4-pro",
    apiKey: "",
    nameMe: "我",
    nameHe: "",
    nameEn: "助手",
    nick: "神",
    persona: "",
    personaMe: "",
    avatarMe: "",
    avatarHe: "",
    memory: [],
    callIntro: "",
    callPrompt: "现在是语音通话，请用一两句简短、口语化的话回应，不要使用表情符号、列表或格式符号。",
    callDebug: false,
    /* 思考链 */
    thinkShow: true,          /* 显示思考链 */
    thinkOpen: false,         /* 思考链默认展开 */
    thinkChat: true,          /* 聊天时使用思考模式 */
    thinkEffort: "high",      /* 聊天思考强度 low/high/max */
    thinkCall: false,         /* 通话时使用思考模式（默认关） */
    thinkCallEffort: "low",   /* 通话思考强度 */
    callSummary: true,
    bubbleSplit: true,        /* 一句一气泡（长回复拆成多个气泡） */
    notifyOn: true,           /* 消息通知 */
    notifyPreview: true,      /* 通知预览 */
    onboarded: false,
    theme: "day",
    dots: false,
    motion: "on",
    font: "sys",
    fs: "m"
  };
  /* 把网络类报错翻成人话 */
  function netMsg(e) {
    var m = String((e && e.message) || e);
    if (/Unable to resolve host|No address associated with hostname|ERR_NAME_NOT_RESOLVED|getaddrinfo/i.test(m))
      return "连不上服务器：域名解析失败。看看是不是开着代理/VPN，或者切一下 WiFi / 流量再点「重试」。";
    if (/ERR_INTERNET_DISCONNECTED|Network is unreachable|ENETUNREACH/i.test(m))
      return "手机现在没有网络，连上再点「重试」。";
    if (/Failed to fetch|NetworkError|Load failed|ERR_NETWORK_CHANGED|net::ERR/i.test(m))
      return "网络中途断了，检查一下信号，再点「重试」。";
    if (/超时|timeout/i.test(m))
      return "等了太久没回应，可能网络太慢，点「重试」再试一次。";
    return "出错了：" + m;
  }
  var STK = [];
  function saveStk() {
    var meta = STK.map(function (x) { return { name: x.name, tag: x.tag, group: x.group, fav: x.fav, lastUse: x.lastUse, desc: x.desc || "" }; });
    var map = {};
    STK.forEach(function (x, i) { if (x.data) map[i + "|" + (x.name || "")] = x.data; });
    wr("chat/stk-data.json", JSON.stringify(map));
    return wr("chat/stk-meta.json", JSON.stringify(meta));
  }
  function genStkDesc() {
    if (!window.VISION || !VISION.on()) { alert("先在设置里开启「识图」并填接口，才能自动看图写描述"); return; }
    var list = STK.filter(function (x) { return x.data && !x.desc; });
    if (!list.length) { alert("表情包都已经有描述了"); return; }
    var i = 0, ok = 0, bad = 0;
    function next() {
      if (i >= list.length) {
        saveStk().then(function () { alert("完成：成功 " + ok + " 张，失败 " + bad + " 张"); });
        return;
      }
      var x = list[i++];
      try { toast("识别表情 " + i + "/" + list.length); } catch (e) {}
      VISION.ask(x.data, "用一句不超过 20 字的中文，描述这张表情包的画面和它传达的情绪（例如：小丑妆的笑脸、尴尬自嘲）。只输出这句话，不要引号不要标点开头。")
        .then(function (t) {
          var d = String(t || "").replace(/\s+/g, " ").replace(/^["，。、“]|["，。、”]$/g, "").trim().slice(0, 40);
          if (d) { x.desc = d; ok++; } else bad++;
        }, function () { bad++; })
        .then(function () { setTimeout(next, 200); });
    }
    next();
  }
  var STKG = ["默认"];
  function saveSTKG() { return wr("chat/stk-groups.json", JSON.stringify(STKG)); }
  var THEME_DEF = [
    ["day", "晨光", "#F4F5F7", "#3B3F46"],
    ["night", "深夜玻璃", "#16181D", "#9DB4D0"],
    ["pink", "软糖", "#FBEFF0", "#C98A94"],
    ["blue", "蓝图", "#EAF0F6", "#4F6F8F"],
    ["green", "植物手账", "#EEF1E6", "#7A8F5C"],
    ["vinyl", "午夜黑胶", "#14161C", "#C9A96E"],
    ["paper", "旧信纸", "#E4E6E8", "#1F2A3A"],
    ["ticket", "票根", "#4A1820", "#D8B66A"],
    ["ward", "病院甜心", "#E9E1D8", "#B3202F"]
  ];
  var FONT_DEF = [["sys", "系统"], ["serif", "衬线"], ["round", "圆体"]];
  var FS_DEF = [["s", "小"], ["m", "中"], ["l", "大"]];

  var WARD_CSS = `
.wbag{flex:1;min-width:0;display:flex}
.wbag textarea{flex:1;min-width:0;width:100%;box-sizing:border-box}
body.t-ward{background:#E9E1D8!important;color:#2A1A1D!important}
body.t-ward #app{--paper:#F4EEE6;--paper2:#F1EBE3;--ink:#2A1A1D;--soft:#6A5A5C;--accent:#7A1722;--line:rgba(122,23,34,.35);--danger:#B3202F;color:#2A1A1D;background:radial-gradient(ellipse at 100% 100%,rgba(122,23,34,.14),transparent 45%),repeating-linear-gradient(0deg,rgba(0,0,0,.025) 0 1px,transparent 1px 3px),repeating-linear-gradient(90deg,rgba(0,0,0,.025) 0 1px,transparent 1px 3px),#E9E1D8}
body.t-ward .cf,body.t-ward .cl,body.t-ward .ci{background:transparent!important;color:#2A1A1D!important}
body.t-ward .cbar.chatbar{position:relative;margin:10px 12px 0;padding:6px 8px 28px;background:#A9B8AE!important;border:0!important;border-top:2px dashed rgba(42,26,29,.4)!important;border-bottom:2px dashed rgba(42,26,29,.4)!important;border-radius:10px;box-shadow:0 2px 0 rgba(42,26,29,.15);overflow:hidden;flex-wrap:wrap}
body.t-ward .cbar.chatbar::before,body.t-ward .cbar.chatbar::after{content:'';position:absolute;top:18px;width:9px;height:9px;border-radius:50%;background:#E9E1D8;box-shadow:inset 0 1px 2px rgba(0,0,0,.35);z-index:2}
body.t-ward .cbar.chatbar::before{left:-4px}
body.t-ward .cbar.chatbar::after{right:-4px}
body.t-ward .cbar.chatbar h1{top:9px;transform:translateX(-50%);font-size:20px!important;font-weight:600;font-style:normal;font-family:inherit;letter-spacing:.05em;color:#2A1A1D!important;line-height:1.15;text-align:center}
body.t-ward .cbar.chatbar h1::after{content:'ID 0001 · 病房 0 · 观察中';display:block;font:10px ui-monospace,Menlo,monospace;letter-spacing:0;opacity:.7;margin-top:2px}
body.t-ward .cbar.chatbar button{width:36px!important;height:36px!important;border-radius:50%!important;background:rgba(244,238,230,.55)!important;border:0!important;color:#7A1722!important;display:flex;align-items:center;justify-content:center;padding:0!important;line-height:0}
body.t-ward .cbar.chatbar #mu{position:absolute;left:4px!important;top:6px!important;transform:none!important}
body.t-ward .wardecg{position:absolute;left:0;right:0;bottom:0;height:22px;overflow:hidden;background:rgba(42,26,29,.12);border-radius:0 0 8px 8px}
body.t-ward .wardecg svg{display:block;width:800px;height:22px;animation:wardScroll 2.6s linear infinite}
body.t-ward .wardecg path{fill:none;stroke:#7A1722;stroke-width:1.7;stroke-linejoin:round}
body.t-ward .wardecg .chaos{display:none}
body.t-ward .wardecg.alarm svg{animation-duration:.9s}
body.t-ward .wardecg.alarm .norm{display:none}
body.t-ward .wardecg.alarm .chaos{display:block}
@keyframes wardScroll{to{transform:translateX(-100px)}}
body.t-ward .cl{gap:20px;padding:22px 12px 10px}
body.t-ward .mrow{max-width:82%;gap:8px;align-items:flex-start}
body.t-ward .mrow .av{width:40px;height:40px;border-radius:50%;border:2px solid #7A1722!important;overflow:hidden;position:relative;background:#EADFD2;box-shadow:none!important;margin-top:0}
body.t-ward .mrow .av::before{content:'';position:absolute;left:-6px;right:-6px;top:5px;height:10px;transform:rotate(-22deg);background:repeating-linear-gradient(90deg,#f3ece1 0 4px,#ddd0c0 4px 8px);box-shadow:0 1px 2px rgba(0,0,0,.3);z-index:3;pointer-events:none}
body.t-ward .mrow .av::after{content:'';position:absolute;right:6px;top:8px;width:6px;height:6px;border-radius:50%;background:#B3202F;box-shadow:0 0 5px 2px rgba(179,32,47,.55);z-index:3;pointer-events:none}
body.t-ward .mrow .nm{display:inline-block!important;font:11px ui-monospace,Menlo,monospace!important;letter-spacing:.1em;padding:1px 7px;border-radius:2px;margin-bottom:3px}
body.t-ward .mrow.a .nm{background:#A9B8AE;color:#2A1A1D}
body.t-ward .mrow.u .nm{background:#7A1722;color:#F4EEE6}
body.t-ward .m{position:relative;padding:11px 14px!important;line-height:1.6!important;font-size:15px!important;word-break:break-word}
body.t-ward .m.u{background:#F4EEE6!important;background-image:radial-gradient(circle at 90% 14%,rgba(122,60,30,.28) 0,rgba(122,60,30,.12) 9px,transparent 15px)!important;border:1.5px dashed rgba(122,23,34,.65)!important;border-radius:4px 4px 12px 12px!important;color:#2A1A1D!important}
body.t-ward .m.a{background:#F1EBE3!important;border:2px solid #7A1722!important;border-radius:12px!important;color:#2A1A1D!important}
body.t-ward .mrow.a:not(.grp) .ttswrap > .m.a:first-child,body.t-ward .mrow.a:not(.grp) .mbody > .m.a{border-top-left-radius:3px!important}
body.t-ward .mrow.a:not(.grp) .ttswrap > .m.a:first-child::before,body.t-ward .mrow.a:not(.grp) .mbody > .m.a::before{content:'';display:block;position:absolute;left:10px;right:26px;top:-7px;height:9px;border-radius:3px;border:1px solid rgba(42,26,29,.25);background:repeating-linear-gradient(90deg,#f6efe4 0 5px,#ddd0c0 5px 10px)}
body.t-ward .m.a::after{content:'';position:absolute;right:-1px;top:-1px;width:26px;height:26px;border-radius:0 11px 0 26px;background:radial-gradient(circle at 70% 30%,rgba(179,32,47,.6) 0,rgba(179,32,47,.18) 8px,transparent 13px);pointer-events:none}
body.t-ward .ttswrap.multi{display:flex;flex-direction:column;gap:7px}
body.t-ward .mrow .stkimg{transform:rotate(-6deg);border:1px solid rgba(122,23,34,.25);box-shadow:none!important}
body.t-ward .mrow .m.stkonly{background:none!important;border:0!important;padding:4px 6px!important}
body.t-ward .mrow .m.stkonly::after{content:'';position:absolute;left:-4px;top:0;width:26px;height:10px;transform:rotate(-30deg);background:#E3B7A8;border:1px solid rgba(122,23,34,.35);border-radius:2px;display:block;right:auto;border-radius:2px}
body.t-ward .tc-cap{background:#A9B8AE!important;border:1.5px dashed rgba(42,26,29,.55)!important;border-radius:999px!important;padding:4px 12px!important;font-size:13px!important;color:#2A1A1D!important}
body.t-ward .tc-pan,body.t-ward .tc-body{background:#F4EEE6!important;border-left:5px solid #B3202F!important;border-radius:0!important;font-size:13px!important;line-height:1.7!important;color:#2A1A1D!important;white-space:pre-wrap}
body.t-ward .tc-wrap.tc-open .tc-arr{transform:rotate(180deg)}
body.t-ward .m.e{background:transparent!important;border:0!important;color:rgba(42,26,29,.55)!important;font-size:12px!important;letter-spacing:.08em}
body.t-ward .mts{color:rgba(42,26,29,.45)!important}
body.t-ward .ci{position:relative;align-items:center!important;gap:6px!important;padding:16px 10px 12px!important;border-top:2px solid rgba(122,23,34,.35)!important;background:rgba(233,225,216,.88)!important}
body.t-ward .ci #mc,body.t-ward .ci #ce,body.t-ward .ci #cp{width:40px!important;height:40px!important;min-width:40px!important;max-width:40px!important;border-radius:50%!important;border:1.5px solid #7A1722!important;background:#F4EEE6!important;color:#7A1722!important;box-sizing:border-box!important;padding:0!important;margin:0!important;align-self:center!important;display:flex!important;align-items:center!important;justify-content:center!important}
body.t-ward .cbar:not(.chatbar){background:var(--paper)!important;border:0!important;border-bottom:1px solid var(--line)!important;border-radius:0!important;margin:0!important;padding:10px 14px 8px!important;box-shadow:none!important;overflow:visible!important;position:relative;display:flex;align-items:center;justify-content:space-between;flex-wrap:nowrap!important}
body.t-ward .cbar:not(.chatbar)::before,body.t-ward .cbar:not(.chatbar)::after{display:none!important;content:none!important}
body.t-ward .cbar:not(.chatbar) h1::after{display:none!important;content:none!important}
body.t-ward .cbar:not(.chatbar) h1{position:absolute;left:50%;transform:translateX(-50%);top:auto;font-size:19px!important;font-weight:500!important;color:var(--ink)!important;line-height:normal!important;margin:0}
body.t-ward .cbar:not(.chatbar) button{width:auto!important;height:auto!important;min-width:0!important;border-radius:0!important;background:none!important;color:var(--accent)!important;display:inline-flex!important;align-items:center;padding:4px 6px!important;line-height:1.2!important;font-size:14px!important;letter-spacing:.06em;white-space:nowrap!important}
body.t-ward .cbar:not(.chatbar) #sb{white-space:nowrap!important;width:auto!important;overflow:visible!important}
body.t-ward .cbar .wardecg{display:none!important}
body.t-ward .cbar.chatbar .wardecg{display:block!important}
body.t-ward .ci #cp{width:40px!important;height:40px!important;border-radius:50%!important;border:1.5px solid #7A1722!important;background:#F4EEE6!important;color:#B3202F!important;align-self:center!important}
body.t-ward .wbag{flex:1;min-width:0;position:relative;display:flex;height:54px}
body.t-ward .wbag::before{content:'';position:absolute;left:50%;top:-12px;width:16px;height:12px;margin-left:-8px;border:2px solid #7A1722;border-bottom:0;border-radius:8px 8px 0 0;z-index:3}
body.t-ward .wfluid{position:absolute;inset:0;border-radius:12px 12px 20px 20px;overflow:hidden;background:#F4EEE6;border:2px solid #7A1722;z-index:1}
body.t-ward .wfluid::after{content:'';position:absolute;left:0;right:0;bottom:0;height:var(--lvl,22%);background:#B3202F;opacity:.34;transition:height .5s ease}
body.t-ward .wfluid::before{content:'';position:absolute;left:-50%;bottom:calc(var(--lvl,22%) - 8px);width:200%;height:16px;background:#B3202F;opacity:.34;border-radius:45%;animation:wardSway 3.2s linear infinite;z-index:2}
@keyframes wardSway{to{transform:translateX(25%)}}
body.t-ward .ci textarea{position:absolute;inset:0;width:100%!important;height:100%!important;background:transparent!important;border:0!important;padding:7px 12px!important;margin:0!important;color:#2A1A1D!important;font-size:15px!important;line-height:1.4!important;z-index:2}
body.t-ward .ci textarea::placeholder{color:rgba(42,26,29,.6)!important}
body.t-ward .ci #cb{width:58px!important;height:44px!important;align-self:center!important;border-radius:10px!important;border:2px solid #7A1722!important;background:#F4EEE6 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 46 30'%3E%3Cg fill='none' stroke='%237A1722' stroke-width='2' stroke-linecap='round'%3E%3Crect x='12' y='8' width='24' height='14' rx='3' fill='%23E9E1D8'/%3E%3Crect x='14' y='10' width='11' height='10' rx='1.5' fill='%23B3202F' stroke='none' opacity='.75'/%3E%3Cpath d='M36 15h8M12 15h-2M10 15H1M1 9v12'/%3E%3C/g%3E%3C/svg%3E") center/34px no-repeat!important;font-size:0!important;color:transparent!important;transition:width .2s,border-radius .2s}
body.t-ward .ci.recmode .wbag{display:none!important}
body.t-ward .ci.recmode #rbtn{display:flex!important;position:relative;flex:1!important;min-width:0;height:54px!important;width:auto!important;border-radius:12px 12px 20px 20px!important;border:2px solid #7A1722!important;background:linear-gradient(0deg,#B3202F 22%,#F4EEE6 22%)!important;background-blend-mode:normal;box-shadow:inset 0 0 0 100px rgba(244,238,230,.72)!important;color:#2A1A1D!important;font-size:14px!important;letter-spacing:.06em}
body.t-ward .ci.recmode #rbtn::before{content:'';position:absolute;left:50%;top:-12px;width:16px;height:12px;margin-left:-8px;border:2px solid #7A1722;border-bottom:0;border-radius:8px 8px 0 0}
body.t-ward .ci #cb.push{animation:wardPush .55s}
@keyframes wardPush{45%{transform:translateX(-4px) scaleX(.92)}}
body.t-ward .mrow.a .ttswrap.multi .m{animation:wardIn .25s both}
body.t-ward .mrow.a .ttswrap.multi .m:nth-child(2){animation-delay:.7s}
body.t-ward .mrow.a .ttswrap.multi .m:nth-child(3){animation-delay:1.4s}
body.t-ward .mrow.a .ttswrap.multi .m:nth-child(4){animation-delay:2.1s}
@keyframes wardIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
body.t-ward .dq{position:absolute;left:-10px;top:50%;width:6px;height:6px;background:var(--fresh);border-radius:50%;animation:wardDot 1.2s infinite}
@keyframes wardDot{0%,60%,100%{opacity:.2}30%{opacity:1}}
body.t-ward .drip{position:absolute;bottom:-3px;width:6px;height:0;background:#B3202F;border-radius:0 0 3px 3px;pointer-events:none;z-index:5;animation:drip 4.6s ease-in forwards}
body.t-ward .drip::after{content:'';position:absolute;left:-1.5px;bottom:-4px;width:9px;height:9px;border-radius:50%/60% 60% 40% 40%;background:#B3202F}
@keyframes drip{0%{height:0;opacity:1;transform:none}50%{height:20px;transform:none}68%{height:22px;transform:none}100%{height:22px;transform:translateY(110px);opacity:0}}
body.t-ward .mrow .m,body.t-ward .cbar{overflow:visible}
body.t-ward.reduced .wardecg svg,body.t-ward.reduced .wfluid::before,body.t-ward.reduced .wardecg ~ *{animation:none!important}
@media (prefers-reduced-motion: reduce){body.t-ward .wardecg svg,body.t-ward .wfluid::before,body.t-ward .rowdots span{animation:none!important}body.t-ward .drip{display:none!important}}
`;
  var WARD_TIMER = null;
  function wardCss() {
    if (document.getElementById("ward-css")) return;
    var s = document.createElement("style"); s.id = "ward-css"; s.textContent = WARD_CSS; document.head.appendChild(s);
  }
  function ensureWard(root) {
    wardCss();
    var on = document.body.classList.contains("t-ward");
    var chatOn = !!document.querySelector("#cl");
    var bar = chatOn ? document.querySelector(".cbar") : null;
    if (!on || !chatOn) { if (WARD_TIMER) { clearInterval(WARD_TIMER); WARD_TIMER = null; } return; }
    if (!on) { if (WARD_TIMER) { clearInterval(WARD_TIMER); WARD_TIMER = null; } return; }
    var reduce = false;
    try { reduce = (SET.motion || "on") === "off" || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
    document.body.classList.toggle("reduced", !!reduce);
    if (bar && !bar.querySelector(".wardecg")) {
      var d = "", c = "", ys = [11, 2, 20, 6, 17, 9, 20, 3, 14, 11];
      for (var i = 0; i < 8; i++) {
        var o = i * 100;
        d += "M" + o + " 11H" + (o + 30) + "L" + (o + 38) + " 4L" + (o + 43) + " 19L" + (o + 47) + " 11H" + (o + 62) + "L" + (o + 66) + " 9L" + (o + 70) + " 11H" + (o + 100);
        for (var m = 0; m < ys.length; m++) c += (i + m === 0 ? "M" : "L") + (o + m * 100 / 9) + " " + ys[m];
      }
      var el = document.createElement("div"); el.className = "wardecg";
      el.innerHTML = '<svg class="norm" viewBox="0 0 800 22"><path d="' + d + '"/></svg><svg class="chaos" viewBox="0 0 800 22"><path d="' + c + '"/></svg>';
      bar.appendChild(el);
    }
    var ta = document.querySelector("#ct");
    if (ta && !ta.getAttribute("data-ward")) {
      ta.setAttribute("data-ward", "1");
      try {
        var w = ta.parentNode;
        if (w && !w.classList.contains("wbag")) {
          var wb = document.createElement("div"); wb.className = "wbag";
          var fl = document.createElement("div"); fl.className = "wfluid";
          w.insertBefore(wb, ta); wb.appendChild(fl); wb.appendChild(ta);
        }
      } catch (e) {}
      var idle = null;
      ta.addEventListener("input", function () {
        var wb2 = document.querySelector(".wbag");
        var n = Math.min((ta.value || "").length, 50);
        if (wb2) wb2.style.setProperty("--lvl", (22 + n / 50 * 62) + "%");
        var eg = document.querySelector(".wardecg"); if (eg) eg.classList.add("alarm");
        clearTimeout(idle); idle = setTimeout(function () { if (eg) eg.classList.remove("alarm"); }, 1400);
      });
      var ct = document.querySelector(".ci");
      if (ct) ct.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("#cb"); if (b) { b.classList.remove("push"); void b.offsetWidth; b.classList.add("push"); setTimeout(function () { b.classList.remove("push"); }, 650); var wb3 = document.querySelector(".wbag"); if (wb3) wb3.style.setProperty("--lvl", "22%"); } });
    }
    if (!WARD_TIMER && !reduce) {
      WARD_TIMER = setInterval(function () {
        try {
          if (document.hidden || !document.body.classList.contains("t-ward")) return;
          var dr = document.querySelectorAll(".drip"); if (dr.length >= 2) return;
          var hosts = document.querySelectorAll(".mrow .m, .mrow .stkonly");
          var host = (Math.random() < 0.2 || !hosts.length) ? document.querySelector(".cbar") : hosts[Math.floor(Math.random() * hosts.length)];
          if (!host) return;
          var sp = document.createElement("span"); sp.className = "drip"; sp.style.left = (12 + Math.random() * 72) + "%";
          try { host.appendChild(sp); } catch (e) { return; }
          setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 4800);
        } catch (e) {}
      }, 5200);
    }
  }
  function applyTheme() {
    var t = SET.theme || "day", b = document.body;
    ["day", "night", "pink", "blue", "green", "vinyl", "paper", "ticket", "ward"].forEach(function (x) { b.classList.remove("t-" + x); });
    b.classList.remove("night");
    if (t === "night") b.classList.add("night");
    b.classList.add("t-" + t);
    b.classList.toggle("bgdots", !!SET.dots);
    applyMotion();
    try { setTimeout(function(){ try{ ensureWard(document.querySelector(".cbar") ? document.querySelector("#app") || document.body : null); }catch(e){} }, 0); } catch (e) {}
    try { localStorage.setItem("nb.mode", (t === "night" || t === "vinyl") ? "night" : "day"); } catch (e) {}
  }
  function applyMotion() {
    var b = document.body, m = SET.motion || "on";
    try { if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) m = "off"; } catch (e) {}
    ["motion-on", "motion-less", "motion-off"].forEach(function (x) { b.classList.remove(x); });
    b.classList.add("motion-" + m);
  }
  function themeRipple(x, y) {
    if ((SET.motion || "on") === "off") return;
    try {
      var d = document.createElement("div");
      d.className = "thripple";
      d.style.left = x + "px"; d.style.top = y + "px";
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 360);
    } catch (e) {}
  }
  try {
    document.addEventListener("visibilitychange", function () {
      document.body.classList.toggle("anim-paused", document.hidden);
    });
  } catch (e) {}
  /* 旧信纸打字机 */
  function _typewriter(list) {
    try {
      if ((SET.motion || "on") === "off") return;
      if (!document.body.classList.contains("t-paper")) return;
      var rows = list.querySelectorAll(".mrow");
      if (!rows.length) return;
      var row = rows[rows.length - 1];
      if (!row.classList.contains("a")) return;
      var box = row.querySelector(".m");
      if (!box) return;
      if (box.querySelector("img,pre,code,.fcard,.vbub")) return;
      var txt = box.textContent || "";
      if (!txt.trim()) return;
      var sig = txt.length + "|" + txt.slice(0, 8) + txt.slice(-8);
      if (window.__twSig === sig || window.__twBusy) return;
      window.__twSig = sig; window.__twBusy = true;
      var walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, null), n, nodes = [];
      while ((n = walker.nextNode())) { if (n.nodeValue && n.nodeValue.length) nodes.push(n); }
      var chars = [];
      nodes.forEach(function (node) {
        var t = node.nodeValue, frag = document.createDocumentFragment();
        for (var i = 0; i < t.length; i++) {
          var sp = document.createElement("span");
          sp.className = "tw"; sp.textContent = t[i];
          frag.appendChild(sp); chars.push(sp);
        }
        node.parentNode.replaceChild(frag, node);
      });
      var caret = document.createElement("span");
      caret.className = "twc"; caret.textContent = "|";
      box.appendChild(caret);
      var total = chars.length;
      var step = total > 60 ? Math.max(6, Math.round(2200 / total)) : 40;
      var i2 = 0;
      var timer = setInterval(function () {
        var end = Math.min(total, i2 + (total > 60 ? 3 : 1));
        for (; i2 < end; i2++) chars[i2].classList.add("on");
        if (i2 >= total) {
          clearInterval(timer); window.__twBusy = false;
          setTimeout(function () {
            if (caret.parentNode) caret.parentNode.removeChild(caret);
            chars.forEach(function (c) { c.classList.remove("tw"); });
          }, 700);
        }
      }, step);
    } catch (e) {}
  }
  function applyFont() {
    var b = document.body, f = SET.font || "sys", z = SET.fs || "m";
    ["f-sys", "f-serif", "f-round"].forEach(function (x) { b.classList.remove(x); });
    b.classList.add("f-" + f);
    ["fs-s", "fs-m", "fs-l"].forEach(function (x) { b.classList.remove(x); });
    b.classList.add("fs-" + z);
  }
  function themeSwatches() { return THEME_DEF.map(function (t) { var on = (SET.theme || "day") === t[0]; return '<button type="button" class="thsw' + (on ? " on" : '') + '" data-th="' + t[0] + '" style="background:linear-gradient(135deg,' + t[2] + ',' + t[2] + ',' + t[3] + ')">' + t[1] + '</button>'; }).join(""); }
  function fontBtns() { var cur = SET.font || "sys"; return FONT_DEF.map(function (f) { return '<button type="button" class="fnt' + (cur === f[0] ? " on" : '') + '" data-fn="' + f[0] + '">' + f[1] + '</button>'; }).join(""); }
  function fsBtns() { var cur = SET.fs || "m"; return FS_DEF.map(function (f) { return '<button type="button" class="fssw' + (cur === f[0] ? " on" : '') + '" data-fs="' + f[0] + '">' + f[1] + '</button>'; }).join(""); }
  function plainOf(m) { var c = m.content; if (Array.isArray(c)) return c.map(function (p) { if (!p) return ""; if (p.type === "text") return p.text || ""; if (p.type === "image_url") return "[图片]"; return ""; }).filter(Boolean).join(" "); return String(c == null ? "" : c); }
  function fmtTime(ms) { if (!ms) return ""; var d = new Date(ms), p = function (n) { return (n < 10 ? "0" : "") + n; }; return (d.getMonth() + 1) + "/" + d.getDate() + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }
  function favListHtml() {
    var arr = HIST.map(function (m, i) { return { m: m, i: i }; }).filter(function (o) { return o.m.fav; });
    if (!arr.length) return '<div class="favempty">还没有收藏的消息（长按消息可收藏）</div>';
    return arr.map(function (o) { var t = plainOf(o.m); if (t.length > 60) t = t.slice(0, 60) + "…"; var nm = o.m.role === "user" ? dispMe() : dispHe(); return '<div class="favitem" data-i="' + o.i + '"><div class="favt">' + esc(nm) + ' · ' + esc(fmtTime(o.m.t)) + '</div><div class="fave">' + esc(t) + '</div></div>'; }).join("");
  }
  function compressImg(file, mx, cb) {
    var fr = new FileReader();
    fr.onload = function () { var im = new Image(); im.onload = function () { var w = im.width || mx, h = im.height || mx; var sc = Math.min(1, mx / Math.max(w, h)); var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc)); var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch; cv.getContext("2d").drawImage(im, 0, 0, cw, ch); try { cb(cv.toDataURL("image/png")); } catch (e) { cb(null); } }; im.onerror = function () { cb(null); }; im.src = fr.result; };
    fr.onerror = function () { cb(null); };
    fr.readAsDataURL(file);
  }
  function readRaw(file, cb) {
    var fr = new FileReader();
    fr.onload = function () { cb(fr.result || null); };
    fr.onerror = function () { cb(null); };
    fr.readAsDataURL(file);
  }
  var HIST = [], ERR = "", busy = false, loaded = false;
  var PENDING_JUMP = -1, PIN_IDX = 0;
  function saveSet() { return wr("chat/settings.json", JSON.stringify(SET)); }
  var RECENT_N = 30;
  var HReady = false;
  var STK_DATA_LOADED = false;

  function httpFull(url, headers) {
    var C = window.Capacitor;
    var H = headers || {};
    if (C && C.Plugins && C.Plugins.CapacitorHttp && C.Plugins.CapacitorHttp.get) {
      return C.Plugins.CapacitorHttp.get({ url: url, headers: H }).then(function (r) {
        var d = r && r.data;
        if (typeof d === "string") { try { d = JSON.parse(d); } catch (e) {} }
        return { json: d, headers: (r && r.headers) || {}, status: r && r.status };
      });
    }
    return fetch(url, { headers: H }).then(function (r) {
      return r.json().then(function (j) { return { json: j, headers: {}, status: r.status }; });
    });
  }
  function httpJSON(url) {
    var C = window.Capacitor;
    var p;
    if (C && C.Plugins && C.Plugins.CapacitorHttp && C.Plugins.CapacitorHttp.get) {
      p = C.Plugins.CapacitorHttp.get({
        url: url,
        headers: { "User-Agent": "Mozilla/5.0", "Referer": "https://www.bilibili.com" },
        connectTimeout: 15000, readTimeout: 20000
      }).then(function (r) {
        var d = r && (r.data !== undefined ? r.data : r);
        return typeof d === "string" ? JSON.parse(d) : d;
      });
    } else {
      p = fetch(url, { headers: { "Referer": "https://www.bilibili.com" } }).then(function (r) { return r.json(); });
    }
    return p;
  }
  var HIST_CAP = 1500, HIST_TRIM = 500;
  function appendArchive(arr) {
    if (!arr || !arr.length) return Promise.resolve();
    return rd("chat/archive.json").then(function (s2) {
      var a = jp(s2, []);
      if (!Array.isArray(a)) a = [];
      a = a.concat(arr);
      if (a.length > 6000) a = a.slice(-6000);
      return wr("chat/archive.json", JSON.stringify(a));
    }, function () { return null; });
  }
  /* 每天第一份快照：交替写 snapA / snapB，永远留两份完整历史 */
  var SNAP_DAY = "";
  function dailySnapshot() {
    var d = new Date(), key = d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate();
    if (SNAP_DAY === key) return;
    SNAP_DAY = key;
    rd("chat/history.json").then(function (cur) {
      if (!cur) return null;
      var target = (d.getDate() % 2 === 0) ? "chat/history.snapA.json" : "chat/history.snapB.json";
      return wr(target, cur);
    }, function () {});
  }
  function histJSON() {
    return JSON.stringify(HIST, function (k, v) { return k === "_vurl" ? undefined : v; });
  }
  function saveHist() {
    if (!HReady) return Promise.resolve();
    dailySnapshot();
    wr("chat/recent.json", JSON.stringify(HIST.slice(-RECENT_N), function (k, v) { return k === "_vurl" ? undefined : v; }));
    var cut = 0, p = Promise.resolve();
    if (HIST.length > HIST_CAP + HIST_TRIM) cut = HIST.length - HIST_CAP;
    if (cut > 0) {
      var oldArr = HIST.slice(0, cut);
      /* 先归档成功，才敢裁内存；归档失败就不裁，宁可不裁 */
      p = appendArchive(oldArr).then(function () {
        HIST = HIST.slice(cut);
        if (window.MEMORY && MEMORY.noteTrim) { try { MEMORY.noteTrim(cut); } catch (e) {} }
      }, function () { cut = 0; });
    }
    return p.then(function () {
      if (window.MEMORY && MEMORY.setIdx) {
        try { MEMORY.setIdx(HIST.length, HIST.length ? (HIST[HIST.length - 1].t || Date.now()) : 0); } catch (e) {}
      }
      return wr("chat/history.json", histJSON());
    });
  }
  function ensureHist() {
    if (HReady) return Promise.resolve();
    return rd("chat/history.json").then(function (s2) {
      var a = jp(s2, []);
      if (Array.isArray(a) && a.length >= HIST.length) HIST = a;
      var dirty = false;
      for (var hi = 0; hi < HIST.length; hi++) {
        if (HIST[hi] && HIST[hi]._vurl) { delete HIST[hi]._vurl; dirty = true; }
      }
      HReady = true;
      if (dirty) return wr("chat/history.json", histJSON()).catch(function () {});
    });
  }
  function loadStkData() {
    if (STK_DATA_LOADED) return Promise.resolve();
    return rd("chat/stk-data.json").then(function (s2) {
      var map = jp(s2, {}) || {};
      STK.forEach(function (x, i) {
        if (!x.data) {
          var v = map[i + "|" + (x.name || "")];
          if (v) x.data = v;
        }
      });
      STK_DATA_LOADED = true;
    });
  }

  var PAPER_CSS = [
    "/* ===== 旧信纸 Letter（无气泡） ===== */",
    "body.t-paper{--desk:#E4E6E8;--ui:#1F2A3A;--ui2:#6B7480;--grain:.05}",
    "body.t-paper #app{--paper:#E4E6E8;--paper2:#EDEFF1;--ink:#1F2A3A;--soft:#6B7480;--accent:#B5483A;--line:rgba(31,42,58,.16);--danger:#B5483A;--dot:rgba(31,42,58,.10)}",
    "body.t-paper:has(.cbar){background:#E4E6E8}",
    "body.t-paper .cl{background-color:transparent;background-image:repeating-linear-gradient(180deg,transparent 0 31px,rgba(31,42,58,.06) 31px 32px)}",
    "body.t-paper .mrow{max-width:85%;gap:8px}",
    "body.t-paper .mrow.a{border-left:2px solid rgba(31,42,58,.6);padding-left:10px}",
    "body.t-paper .mrow.grp .av,body.t-paper .mrow.grp .nm{display:none}",
    "body.t-paper .mrow.grp:not(.a){margin-top:-8px}",
    "body.t-paper .mrow + .mrow:not(.grp){border-top:1px dashed rgba(31,42,58,.12);padding-top:10px;margin-top:2px}",
    "body.t-paper .m{background:none;border:0;box-shadow:none;padding:0;max-width:100%;line-height:1.8;font-size:15px;border-radius:0}",
    "body.t-paper .m.a{background:none;border:0;color:#1F2A3A}",
    "body.t-paper .m.a::before{display:none}",
    "body.t-paper .m.u{background:none;border:0;color:#1F2A3A;padding:0 0 6px;border-bottom:1px solid rgba(31,42,58,.7);border-radius:0;text-align:left}",
    "body.t-paper .m.e{border:0;background:none;color:#6B7480;font-size:11px;letter-spacing:.1em}",
    "body.t-paper .mrow .av{width:24px;height:24px;border-radius:50%;border:1px solid rgba(31,42,58,.3);margin-top:1px;box-shadow:none;outline:none}",
    "body.t-paper .mrow .nm{font-size:11px;letter-spacing:.14em;color:#6B7480;margin:0 0 3px}",
    "body.t-paper .mrow.a .nm{color:#1F2A3A}",
    "body.t-paper .mts{color:#B5483A;font-size:10px;letter-spacing:.08em;font-family:ui-monospace,'Courier New',monospace;margin:6px 0 2px;opacity:1;font-variant-numeric:tabular-nums}",
    "body.t-paper .mc.a .mts{text-align:left}",
    "body.t-paper .mc.u .mts{text-align:right}",
    "body.t-paper .cbar{background:#E4E6E8;border-bottom:1px dashed rgba(31,42,58,.25)}",
    "body.t-paper .cbar h1{position:absolute;left:50%;transform:translateX(-50%);margin:0;font-style:normal;font-size:15px;letter-spacing:.2em;text-indent:.2em;color:#1F2A3A}",
    "body.t-paper .cbar button{color:#1F2A3A}",
    "body.t-paper .cbar svg *{stroke-width:1.5}",
    "body.t-paper .ci{background:transparent;border-top:0;border-bottom:1px solid rgba(31,42,58,.25)}",
    "body.t-paper .ci textarea{color:#1F2A3A;background:transparent;border:0;border-bottom:1px solid rgba(31,42,58,.25);border-radius:0}",
    "body.t-paper .ci textarea:focus{border-bottom-color:#1F2A3A}",
    "body.t-paper .ci button{border:0;background:none;color:#B5483A}",
    "body.t-paper .ci button:active{transform:none;opacity:.7;background:none;color:#B5483A}",
    "body.t-paper ::placeholder{color:#8E959F}",
    "body.t-paper .vbub{background:none;border:0;border-radius:0;padding:4px 0 6px;border-bottom:1px dashed rgba(31,42,58,.22);min-width:150px}",
    "body.t-paper .vbub.a,body.t-paper .vbub.u{background:none;color:#1F2A3A}",
    "body.t-paper .vwave i{background:#1F2A3A;opacity:.45}",
    "body.t-paper .vbub.playing .vwave i{background:#B5483A;opacity:1}",
    "body.t-paper .vdur{font-family:ui-monospace,'Courier New',monospace;color:#6B7480}",
    "body.t-paper .stkimg,body.t-paper .mimg{background:#fff;padding:6px;border:0;border-radius:2px;box-shadow:0 1px 4px rgba(31,42,58,.14);transform:rotate(-1deg)}",
    "body.t-paper .mrow:nth-child(even) .stkimg,body.t-paper .mrow:nth-child(even) .mimg{transform:rotate(1deg)}",
    "body.t-paper .quote{background:#EDEFF1}",
    "body.t-paper .quote .qtx{border-left-color:#B5483A}",
    "body.t-paper .m.a a{color:#B5483A}",
    "body.t-paper .thsw.on{border-color:#B5483A}",
    "body.t-paper .cf .row #sv{background:#B5483A;border-color:#B5483A;color:#fff}",
    "body.t-paper .cl-menu button.pri{background:#B5483A;border-color:#B5483A;color:#fff}",
    "body.t-paper #mup{background:linear-gradient(180deg,#E9EBED 0%,#E4E6E8 60%,#DDE0E3 100%);color:#1F2A3A}",
    "body.t-paper #mup .fog{background:radial-gradient(60% 40% at 15% 20%,rgba(255,255,255,.85),transparent 60%),radial-gradient(55% 45% at 85% 78%,rgba(255,255,255,.6),transparent 62%)}",
    "body.t-paper #mup .topbar button{background:rgba(255,255,255,.7);color:#1F2A3A;border:1px solid rgba(31,42,58,.2);box-shadow:none}",
    "body.t-paper #mup .head{color:#6B7480}",
    "body.t-paper #mup .song{color:#1F2A3A}",
    "body.t-paper #mup .art,body.t-paper #mup .tl{color:#6B7480}",
    "body.t-paper #mup .facepad{background:#F7F8F9}",
    "body.t-paper #mup .bub{background:rgba(255,255,255,.8);border-color:rgba(31,42,58,.2);color:#1F2A3A;box-shadow:none}",
    "body.t-paper #mup .bub:before{background:#fff;border-color:rgba(31,42,58,.2)}",
    "body.t-paper #mup .bgline,body.t-paper #mup .flat{stroke:rgba(31,42,58,.22)}",
    "body.t-paper #mup .hiline{stroke:#B5483A;filter:none}",
    "body.t-paper #mup .dot{background:radial-gradient(circle at 35% 32%,#fff,#B5483A);box-shadow:0 0 7px rgba(181,72,58,.35)}",
    "body.t-paper #mup .lyrline{color:#9DA4AD}",
    "body.t-paper #mup .lyrline.cur{color:#1F2A3A}",
    "body.t-paper #mup .lyrline.near{color:#6B7480}",
    "body.t-paper #mup .lyrempty{color:#9DA4AD}",
    "/* ===== 各主题背景（默认不用波点） ===== */",
    "body::after{content:'';position:fixed;inset:0;z-index:400;pointer-events:none;opacity:var(--grain,0);background-image:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPScxNDAnIGhlaWdodD0nMTQwJz48ZmlsdGVyIGlkPSduJz48ZmVUdXJidWxlbmNlIHR5cGU9J2ZyYWN0YWxOb2lzZScgYmFzZUZyZXF1ZW5jeT0nLjg1JyBudW1PY3RhdmVzPSczJyBzdGl0Y2hUaWxlcz0nc3RpdGNoJy8+PC9maWx0ZXI+PHJlY3Qgd2lkdGg9JzE0MCcgaGVpZ2h0PScxNDAnIGZpbHRlcj0ndXJsKCNuKScgb3BhY2l0eT0nLjU1Jy8+PC9zdmc+);background-size:140px 140px}",
    "body.t-day{--grain:.03}",
    "body.night{--grain:0}",
    "body.night .cl{background-image:radial-gradient(140% 110% at 50% 42%,#2c2620 0%,#241f19 46%,#131110 100%),radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 52%,rgba(0,0,0,.42) 100%)}",
    "body.t-pink .cl{background-image:linear-gradient(180deg,#f4dfdd 0%,#fbf1ef 58%,#fdf9f7 100%)}",
    "body.t-blue .cl{background-image:linear-gradient(180deg,#d7e3ef 0%,#eef4f9 58%,#f8fbfd 100%),radial-gradient(58% 38% at 18% 22%,rgba(255,255,255,.9),transparent 66%),radial-gradient(52% 42% at 82% 68%,rgba(255,255,255,.75),transparent 64%)}",
    "body.t-green .cl{background-image:linear-gradient(0deg,rgba(110,145,96,.055) 0 1px,transparent 1px 4px),linear-gradient(90deg,rgba(110,145,96,.055) 0 1px,transparent 1px 4px),linear-gradient(180deg,#f4f8f1 0%,#e9f0e4 100%)}",
    "body.bgdots .cl{background-image:radial-gradient(circle,var(--dot) 1px,transparent 1.4px);background-size:18px 18px}"
  ].join("");
  var SOFT_CSS = [
    "/* ===== 主题细化：晨光 / 深夜玻璃 / 软糖 / 蓝图 / 植物手账 ===== */",
    "/* --- 晨光（日间） --- */",
    "body.t-day{--desk:#F4F5F7;--ui:#1C1C1E;--ui2:#6E7278;--grain:0}",
    "body.t-day #app{--paper:#F4F5F7;--paper2:#FFFFFF;--ink:#1C1C1E;--soft:#6E7278;--accent:#3B3F46;--line:#E6E8EC;--danger:#C1554E;--dot:#E6E8EC;font-family:system-ui,-apple-system,'PingFang SC','Noto Sans SC',sans-serif}",
    "body.t-day:has(.cbar){background:#F4F5F7}",
    "body.t-day .cl{background-color:#F4F5F7;background-image:radial-gradient(60% 45% at 8% 4%,rgba(255,206,160,.06),transparent 70%)}",
    "body.t-day .m{border-radius:22px;box-shadow:none}",
    "body.t-day .m.a{background:#FFFFFF;color:#1C1C1E;border:1px solid #E6E8EC;border-radius:4px 22px 22px 22px;box-shadow:0 1px 3px rgba(28,28,30,.05)}",
    "body.t-day .m.u{background:#1C1C1E;color:#FFFFFF;border:0;border-radius:22px 4px 22px 22px}",
    "body.t-day .mrow .av{border:0;border-radius:50%;box-shadow:none}",
    "body.t-day .mrow .nm{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#8A8F96;opacity:1}",
    "body.t-day .mrow.a .nm{color:#8A8F96}",
    "body.t-day .cbar{background:#F4F5F7;border-bottom:1px solid #E6E8EC}",
    "body.t-day .cbar h1{position:absolute;left:50%;transform:translateX(-50%);margin:0;font-family:system-ui,-apple-system,sans-serif;font-style:normal;font-weight:600;font-size:19px;letter-spacing:0;text-indent:0;color:#1C1C1E}",
    "body.t-day .cbar button{color:#3B3F46}",
    "body.t-day .ci{background:transparent;border-top:0}",
    "body.t-day .ci textarea{background:#EDEFF2;border:0;border-radius:999px;padding:12px 18px;color:#1C1C1E}",
    "body.t-day .ci button{border:0;background:transparent;color:#3B3F46;border-radius:0}",
    "body.t-day .ci button:active{transform:none;opacity:.65;background:transparent;color:#3B3F46}",
    "body.t-day .quote{background:#FFFFFF}",
    "body.t-day .stkimg,body.t-day .mimg{border-radius:14px}",
    "/* --- 深夜玻璃（夜间） --- */",
    "body.night{--desk:#0E0F12;--ui:#ECEEF2;--ui2:#9DB4D0;--grain:0;background:linear-gradient(180deg,#16181D 0%,#0E0F12 100%)}",
    "body.night #app{--paper:#16181D;--paper2:rgba(255,255,255,.08);--ink:#ECEEF2;--soft:#A8B4C4;--accent:#9DB4D0;--line:rgba(255,255,255,.14);--danger:#D9838A;--dot:rgba(255,255,255,.1)}",
    "body.night::before{content:'';position:fixed;inset:-10%;z-index:0;pointer-events:none;background:radial-gradient(34% 26% at 24% 20%,rgba(157,180,208,.09),transparent 70%),radial-gradient(30% 24% at 76% 74%,rgba(168,146,216,.09),transparent 70%);animation:glassdrift 30s ease-in-out infinite alternate}",
    "@keyframes glassdrift{from{transform:translate3d(-2%,-1%,0) scale(1)}to{transform:translate3d(3%,2%,0) scale(1.08)}}",
    "body.night .cl{background-color:transparent;background-image:none}",
    "body.night .m{border-radius:16px;box-shadow:none}",
    "body.night .m.a{background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);border-radius:16px;color:#ECEEF2}",
    "body.night .m.u{background:rgba(157,180,208,.18);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid rgba(157,180,208,.32);border-radius:16px;color:#ECEEF2}",
    "body.night .m.a::before{display:none}",
    "body.night .mrow .av{border:2px solid transparent;border-radius:50%;background:linear-gradient(#16181D,#16181D) padding-box,linear-gradient(135deg,#9DB4D0,#C9D6E8) border-box;box-shadow:none}",
    "body.night .cbar{background:rgba(22,24,29,.55);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-bottom:1px solid rgba(255,255,255,.08)}",
    "body.night .cbar h1{color:#ECEEF2}",
    "body.night .cbar button{color:#9DB4D0}",
    "body.night .ci{background:rgba(22,24,29,.55);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border-top:1px solid rgba(255,255,255,.08)}",
    "body.night .ci textarea{color:#ECEEF2;border-bottom:1px solid rgba(255,255,255,.18)}",
    "body.night .ci textarea:focus{border-bottom-color:#9DB4D0}",
    "body.night .ci button{border:1px solid rgba(157,180,208,.4);color:#9DB4D0;background:transparent}",
    "body.night .vbub.a{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14)}",
    "body.night .vbub.u{background:rgba(157,180,208,.2)}",
    "/* --- 软糖（奶茶粉） --- */",
    "body.t-pink{--desk:#FBEFF0;--ui:#5A3E44;--ui2:#967A7E;--grain:0}",
    "body.t-pink #app{--paper:#FBEFF0;--paper2:#FFFDFD;--ink:#5A3E44;--soft:#967A7E;--accent:#C98A94;--line:#F0DADD;--danger:#C2707A;--dot:rgba(201,138,148,.14)}",
    "body.t-pink:has(.cbar){background:#FBEFF0}",
    "body.t-pink .cl{background-color:#FBEFF0;background-image:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc0MjAnIGhlaWdodD0nNjAnPjxnIGZpbGw9J25vbmUnIHN0cm9rZT0nI2ZmZmZmZicgc3Ryb2tlLW9wYWNpdHk9Jy41JyBzdHJva2Utd2lkdGg9JzInPjxwYXRoIGQ9J00wIDIwIFE1MiAyIDEwNSAyMCBUMjEwIDIwIFQzMTUgMjAgVDQyMCAyMCcvPjxwYXRoIGQ9J00wIDQwIFE1MiAyMiAxMDUgNDAgVDIxMCA0MCBUMzE1IDQwIFQ0MjAgNDAnLz48cGF0aCBkPSdNMCA1NiBRNTIgNDAgMTA1IDU2IFQyMTAgNTYgVDMxNSA1NiBUNDIwIDU2Jy8+PC9nPjwvc3ZnPg==),linear-gradient(180deg,#FBEFF0 0%,#F6E1E4 100%);background-repeat:repeat-x,no-repeat;background-position:left bottom,center;background-size:420px 60px,100% 100%}",
    "body.t-pink .m{position:relative;border-radius:24px;box-shadow:none}",
    "body.t-pink .m.a{background:#FFFDFD;color:#5A3E44;border:0;border-radius:24px;box-shadow:inset 0 -2px 0 rgba(201,138,148,.10)}",
    "body.t-pink .m.a::after{content:'';position:absolute;left:16px;bottom:-5px;width:12px;height:12px;background:#FFFDFD;border-radius:0 0 12px 0;transform:rotate(45deg)}",
    "body.t-pink .m.u{background:#C98A94;color:#FFFFFF;border:0;border-radius:24px;box-shadow:inset 0 -2px 0 rgba(255,255,255,.18)}",
    "body.t-pink .mrow .av{border:3px solid #fff;border-radius:50%;box-shadow:0 2px 8px rgba(201,138,148,.28)}",
    "body.t-pink .mrow .nm{display:inline-block;font-size:11px;letter-spacing:.06em;color:#8E6E74;background:rgba(201,138,148,.18);padding:2px 9px;border-radius:999px;opacity:1}",
    "body.t-pink .mrow.a .nm{color:#8E6E74}",
    "body.t-pink .cbar{background:transparent;border-bottom:1px solid rgba(201,138,148,.22)}",
    "body.t-pink .cbar h1{font-style:normal;font-family:Georgia,serif;color:#5A3E44}",
    "body.t-pink .cbar h1::before{content:'\\2661\\00a0';color:#C98A94;font-style:normal}",
    "body.t-pink .cbar h1::after{content:'\\00a0\\2661';color:#C98A94;font-style:normal}",
    "body.t-pink .cbar button{color:#C98A94}",
    "body.t-pink .ci{background:transparent;border-top:0}",
    "body.t-pink .ci textarea{background:#FFFFFF;border:0;border-radius:999px;padding:12px 18px;color:#5A3E44;box-shadow:0 2px 10px rgba(201,138,148,.18)}",
    "body.t-pink .ci button{border:0;background:#FFFFFF;color:#C98A94;box-shadow:0 2px 10px rgba(201,138,148,.18)}",
    "body.t-pink .ci button:active{transform:none;opacity:.75;background:#FFFFFF;color:#C98A94}",
    "body.t-pink .quote{background:#FFFDFD}",
    "/* --- 蓝图（雾霾蓝） --- */",
    "body.t-blue{--desk:#EAF0F6;--ui:#223548;--ui2:#5D7B96;--grain:0}",
    "body.t-blue #app{--paper:#EAF0F6;--paper2:#FFFFFF;--ink:#223548;--soft:#5D7B96;--accent:#4F6F8F;--line:rgba(79,111,143,.28);--danger:#B0574F;--dot:rgba(79,111,143,.10)}",
    "body.t-blue:has(.cbar){background:#EAF0F6}",
    "body.t-blue .cl{background-color:#EAF0F6;background-image:linear-gradient(rgba(79,111,143,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(79,111,143,.06) 1px,transparent 1px);background-size:24px 24px,24px 24px}",
    "body.t-blue .m{position:relative;border-radius:2px;box-shadow:none;clip-path:polygon(0 0,calc(100% - 8px) 0,100% 8px,100% 100%,0 100%)}",
    "body.t-blue .m.a{background:#FFFFFF;color:#223548;border:1px solid #4F6F8F}",
    "body.t-blue .m.u{background:#4F6F8F;color:#FFFFFF;border:1px solid #3E5B77}",
    "body.t-blue .m.a::before{display:none}",
    "body.t-blue .mrow{position:relative}",
    "body.t-blue .mrow .av{border-radius:6px;border:1px solid #4F6F8F;box-shadow:none}",
    "body.t-blue .mrow.a::after,body.t-blue .mrow.u::after{content:'+';position:absolute;top:30px;font:11px/1 ui-monospace,monospace;color:#4F6F8F;opacity:.75}",
    "body.t-blue .mrow.a::after{left:30px}",
    "body.t-blue .mrow.u::after{right:30px}",
    "body.t-blue .mrow .nm{font-family:ui-monospace,'Courier New',monospace;font-size:10px;letter-spacing:.12em;color:#5D7B96}",
    "body.t-blue .mrow.a .nm{color:#5D7B96}",
    "body.t-blue .mts{font-family:ui-monospace,'Courier New',monospace;font-size:10px;letter-spacing:.06em}",
    "body.t-blue .cbar{background:transparent;border-bottom:1px solid rgba(79,111,143,.3)}",
    "body.t-blue .cbar h1{font-family:ui-monospace,'Courier New',monospace;font-style:normal;letter-spacing:.16em;font-size:17px;color:#223548}",
    "body.t-blue .cbar h1::before{content:'\\2014\\2014\\00a0';color:#4F6F8F}",
    "body.t-blue .cbar h1::after{content:'\\00a0\\2014\\2014';color:#4F6F8F}",
    "body.t-blue .cbar button{color:#4F6F8F}",
    "body.t-blue .ci{background:transparent;border-top:0}",
    "body.t-blue .ci textarea{background:transparent;border:0;border-bottom:2px solid #4F6F8F;border-radius:0;color:#223548;caret-color:#4F6F8F}",
    "body.t-blue .ci button{border:1px solid #4F6F8F;color:#4F6F8F;background:transparent;border-radius:6px}",
    "body.t-blue .ci button:active{transform:none;opacity:.75;background:transparent;color:#4F6F8F}",
    "body.t-blue .quote{background:#FFFFFF}",
    "/* --- 植物手账（抹茶绿） --- */",
    "body.t-green{--desk:#EEF1E6;--ui:#2F3A22;--ui2:#6D7A5A;--grain:.03}",
    "body.t-green #app{--paper:#EEF1E6;--paper2:#FAFBF5;--ink:#2F3A22;--soft:#6D7A5A;--accent:#7A8F5C;--line:#DCE3CE;--danger:#B05E4E;--dot:rgba(122,143,92,.12)}",
    "body.t-green:has(.cbar){background:#EEF1E6}",
    "body.t-green .cl{background-color:#EEF1E6;background-image:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc5MCcgaGVpZ2h0PSc5MCc+PGcgZmlsbD0nbm9uZScgc3Ryb2tlPScjN0E4RjVDJyBzdHJva2Utb3BhY2l0eT0nLjQnIHN0cm9rZS13aWR0aD0nMS4yJz48cGF0aCBkPSdNNCA4NiBDMjYgNzAgMzQgNTIgNDAgMzAnLz48cGF0aCBkPSdNMjIgNjYgQzMwIDU4IDM4IDU2IDQ2IDU4Jy8+PHBhdGggZD0nTTMwIDUwIEMzOCA0NCA0NiA0NCA1NCA0NicvPjxwYXRoIGQ9J00zNCAzNCBDNDAgMjcgNDggMjYgNTUgMjgnLz48cGF0aCBkPSdNMjYgNzAgQzIwIDYyIDE0IDYwIDggNjAnLz48L2c+PC9zdmc+),url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc5MCcgaGVpZ2h0PSc5MCc+PGcgZmlsbD0nbm9uZScgc3Ryb2tlPScjN0E4RjVDJyBzdHJva2Utb3BhY2l0eT0nLjQnIHN0cm9rZS13aWR0aD0nMS4yJz48cGF0aCBkPSdNNCA4NiBDMjYgNzAgMzQgNTIgNDAgMzAnLz48cGF0aCBkPSdNMjIgNjYgQzMwIDU4IDM4IDU2IDQ2IDU4Jy8+PHBhdGggZD0nTTMwIDUwIEMzOCA0NCA0NiA0NCA1NCA0NicvPjxwYXRoIGQ9J00zNCAzNCBDNDAgMjcgNDggMjYgNTUgMjgnLz48cGF0aCBkPSdNMjYgNzAgQzIwIDYyIDE0IDYwIDggNjAnLz48L2c+PC9zdmc+),url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc5MCcgaGVpZ2h0PSc5MCc+PGcgZmlsbD0nbm9uZScgc3Ryb2tlPScjN0E4RjVDJyBzdHJva2Utb3BhY2l0eT0nLjQnIHN0cm9rZS13aWR0aD0nMS4yJz48cGF0aCBkPSdNNCA4NiBDMjYgNzAgMzQgNTIgNDAgMzAnLz48cGF0aCBkPSdNMjIgNjYgQzMwIDU4IDM4IDU2IDQ2IDU4Jy8+PHBhdGggZD0nTTMwIDUwIEMzOCA0NCA0NiA0NCA1NCA0NicvPjxwYXRoIGQ9J00zNCAzNCBDNDAgMjcgNDggMjYgNTUgMjgnLz48cGF0aCBkPSdNMjYgNzAgQzIwIDYyIDE0IDYwIDggNjAnLz48L2c+PC9zdmc+),url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPSc5MCcgaGVpZ2h0PSc5MCc+PGcgZmlsbD0nbm9uZScgc3Ryb2tlPScjN0E4RjVDJyBzdHJva2Utb3BhY2l0eT0nLjQnIHN0cm9rZS13aWR0aD0nMS4yJz48cGF0aCBkPSdNNCA4NiBDMjYgNzAgMzQgNTIgNDAgMzAnLz48cGF0aCBkPSdNMjIgNjYgQzMwIDU4IDM4IDU2IDQ2IDU4Jy8+PHBhdGggZD0nTTMwIDUwIEMzOCA0NCA0NiA0NCA1NCA0NicvPjxwYXRoIGQ9J00zNCAzNCBDNDAgMjcgNDggMjYgNTUgMjgnLz48cGF0aCBkPSdNMjYgNzAgQzIwIDYyIDE0IDYwIDggNjAnLz48L2c+PC9zdmc+),linear-gradient(0deg,rgba(110,145,96,.055) 0 1px,transparent 1px 4px),linear-gradient(90deg,rgba(110,145,96,.055) 0 1px,transparent 1px 4px),linear-gradient(180deg,#EEF1E6 0%,#E6EBDC 100%);background-repeat:no-repeat;background-position:left top,right top,left bottom,right bottom,0 0,0 0,0 0;background-size:90px 90px,90px 90px,90px 90px,90px 90px,4px 4px,4px 4px,100% 100%}",
    "body.t-green .m{position:relative;padding:11px 15px;border-radius:28px 22px 26px 20px/20px 26px 22px 28px}",
    "body.t-green .m.a{background:#FAFBF5;color:#2F3A22;border:0;border-left:4px solid #7A8F5C;box-shadow:0 2px 6px rgba(47,58,34,.06)}",
    "body.t-green .m.u{background:#7A8F5C;color:#FFFFFF;border:0;border-bottom-right-radius:20px}",
    "body.t-green .mrow .av{border:2px solid #EEF1E6;border-radius:50%;outline:1px dashed rgba(122,143,92,.65);outline-offset:2px}",
    "body.t-green .mrow .nm{font-size:11px;letter-spacing:.1em;color:#6D7A5A;opacity:1}",
    "body.t-green .mrow.a .nm{color:#6D7A5A}",
    "body.t-green .cbar{background:transparent;border-bottom:1px solid #DCE3CE}",
    "body.t-green .cbar h1{font-style:normal;color:#2F3A22}",
    "body.t-green .cbar h1::after{content:'\\00a0\\2767';color:#7A8F5C;font-style:normal}",
    "body.t-green .cbar button{color:#7A8F5C}",
    "body.t-green .ci{background:transparent;border-top:0}",
    "body.t-green .ci textarea{background:transparent;border:0;border-bottom:1px dashed #C3CDB2;border-radius:0;color:#2F3A22}",
    "body.t-green .ci textarea:focus{border-bottom-color:#7A8F5C}",
    "body.t-green .ci button{border:1px solid #C3CDB2;border-radius:50%;color:#7A8F5C;background:#FAFBF5}",
    "body.t-green .ci button:active{transform:none;opacity:.75;background:#FAFBF5;color:#7A8F5C}",
    "body.t-green .quote{background:#FAFBF5}"
  ].join("");
  var ANIM_CSS = [
    "/* ===== 动效系统 ===== */",
    ".thripple{position:fixed;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;pointer-events:none;z-index:9999;background:radial-gradient(circle,var(--accent,#888) 0%,transparent 70%);opacity:.35;animation:thrip .32s ease-out forwards}",
    "@keyframes thrip{from{transform:scale(.4);opacity:.35}to{transform:scale(26);opacity:0}}",
    "body.motion-off *,body.motion-off *::before,body.motion-off *::after{animation:none!important;transition:none!important}",
    "body.motion-less .mrow,body.motion-less .mc,body.motion-less .m{animation-duration:.12s!important}",
    "body.anim-paused *{animation-play-state:paused!important}",
    ".cl .mrow:nth-last-child(2){animation-delay:.06s}",
    ".cl .mrow:nth-last-child(3){animation-delay:.12s}",
    "/* 旧信纸 */",
    "body.t-paper .tw{opacity:0}",
    "body.t-paper .tw.on{opacity:1}",
    "body.t-paper .twc{display:inline-block;width:.5em;color:#B5483A;animation:blink .9s steps(1) infinite}",
    "@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}",
    "body.t-paper .mrow.anim.u .m{position:relative}",
    "body.t-paper .mrow.anim.u .m::after{content:'';position:absolute;left:0;right:0;bottom:-1px;height:1px;background:#1F2A3A;transform-origin:left;animation:uldraw .3s ease-out both}",
    "@keyframes uldraw{from{transform:scaleX(0)}to{transform:scaleX(1)}}",
    "body.t-paper .mrow.anim .stkimg{animation:stickpop .34s cubic-bezier(.34,1.56,.64,1) both}",
    "@keyframes stickpop{0%{transform:rotate(-3deg) scale(1.1);filter:drop-shadow(0 6px 6px rgba(0,0,0,.3))}100%{transform:rotate(.6deg) scale(1);filter:drop-shadow(0 1px 2px rgba(0,0,0,.15))}}",
    "body.t-paper .ci #cb{position:relative}",
    "body.t-paper .ci #cb.stamped::after{content:'寄';position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid #B5483A;border-radius:50%;color:#B5483A;font-size:13px;line-height:26px;text-align:center;background:transparent;pointer-events:none;animation:stamp .4s ease-out forwards}",
    "@keyframes stamp{0%{transform:scale(1.6) rotate(-12deg);opacity:0}30%{opacity:.9}70%{opacity:.9}100%{transform:scale(1) rotate(-12deg);opacity:0}}",
    "body.t-paper .dots{position:relative;width:36px;height:12px;gap:0}",
    "body.t-paper .dots span{display:none}",
    "body.t-paper .dots::before{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:rgba(31,42,58,.45)}",
    "body.t-paper .dots::after{content:'';position:absolute;left:0;bottom:1px;width:4px;height:4px;border-radius:1px;background:#1F2A3A;animation:penslide 1.6s ease-in-out infinite}",
    "@keyframes penslide{0%{transform:translateX(0)}50%{transform:translateX(28px)}100%{transform:translateX(0)}}",
    "/* 票根 */",
    "body.t-ticket .mrow.anim .mc{animation:tear .28s cubic-bezier(.2,.8,.3,1) both}",
    "@keyframes tear{0%{opacity:0;transform:translateX(-16px) rotate(-2deg);clip-path:inset(0 55% 0 0 round 4px)}70%{opacity:1;transform:translateX(2px) rotate(.3deg);clip-path:inset(0 0 0 0 round 4px)}100%{opacity:1;transform:none;clip-path:inset(0 0 0 0 round 4px)}}",
    "body.t-ticket .mrow.anim .mc .mts::after{animation:roll .4s ease-out both}",
    "@keyframes roll{0%{transform:translateY(-8px);opacity:0}55%{transform:translateY(2px);opacity:1}100%{transform:none;opacity:1}}",
    "body.t-ticket .cbar::after{animation:fansway 6s ease-in-out infinite}",
    "@keyframes fansway{0%,100%{transform:translateY(0)}50%{transform:translateY(2px)}}",
    "body.t-ticket .cbar::before{content:'';position:absolute;left:0;right:0;bottom:-9px;height:10px;pointer-events:none;background:linear-gradient(100deg,transparent 0%,rgba(255,236,190,.55) 50%,transparent 100%);background-size:45% 100%;background-repeat:no-repeat;background-position:-60% 0;animation:glint 8s linear infinite}",
    "@keyframes glint{0%{background-position:-60% 0}18%{background-position:160% 0}100%{background-position:160% 0}}",
    "body.t-ticket .dots{position:relative;width:62px;height:14px;gap:0}",
    "body.t-ticket .dots span{display:none}",
    "body.t-ticket .dots::before{content:'打印中…';position:absolute;left:0;top:0;font-size:10px;letter-spacing:.1em;color:rgba(42,26,26,.75);white-space:nowrap}",
    "body.t-ticket .dots::after{content:'';position:absolute;left:62px;top:3px;width:10px;height:6px;background:repeating-linear-gradient(90deg,#F1E9D6 0 2px,transparent 2px 3px);animation:strip 1.1s linear infinite}",
    "@keyframes strip{0%{transform:translateX(0);opacity:1}100%{transform:translateX(12px);opacity:0}}",
    "/* 软糖 */",
    "body.t-pink .mrow.anim .m{animation:qb .44s cubic-bezier(.34,1.56,.64,1) both}",
    "@keyframes qb{0%{opacity:0;transform:scale(.85)}55%{opacity:1;transform:scale(1.06)}100%{transform:scale(1)}}",
    "body.t-pink .mrow.anim.u .mc{position:relative}",
    "body.t-pink .mrow.anim.u .mc::after{content:'\\2665';position:absolute;right:8px;top:-2px;font-size:13px;color:#C98A94;opacity:0;animation:heartup 1s ease-out .1s both;pointer-events:none}",
    "@keyframes heartup{0%{opacity:0;transform:translateY(4px) scale(.7)}25%{opacity:.9}100%{opacity:0;transform:translateY(-26px) scale(1.05)}}",
    "body.t-pink .cbar h1::before,body.t-pink .cbar h1::after{display:inline-block;animation:breathe 3s ease-in-out infinite}",
    "@keyframes breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}",
    "/* 黑胶 */",
    "body.t-vinyl ::-webkit-scrollbar{width:0}",
    "/* 深夜玻璃 */",
    "body.night .mrow.anim .m{animation:blurin .4s ease-out both}",
    "@keyframes blurin{0%{opacity:0;filter:blur(8px)}100%{opacity:1;filter:blur(0)}}",
    "body.night .cl{animation:spotdrift 30s ease-in-out infinite alternate}",
    "@keyframes spotdrift{0%{background-position:0 0,0 0}100%{background-position:6% 4%,-5% -3%}}",
    "/* 蓝图 */",
    "body.t-blue .mrow.anim .m::after{content:'';position:absolute;inset:-1px;border:1px solid #4F6F8F;transform-origin:left center;animation:drawline .4s ease-out both;pointer-events:none}",
    "@keyframes drawline{from{transform:scaleX(0)}to{transform:scaleX(1)}}",
    "body.t-blue .cl{animation:gridpan 24s linear infinite}",
    "@keyframes gridpan{from{background-position:0 0,0 0}to{background-position:24px 24px,24px 24px}}",
    "/* 植物手账 */",
    "body.t-green .mrow.anim .m{animation:leafopen .38s cubic-bezier(.2,.8,.3,1) both}",
    "@keyframes leafopen{0%{opacity:0;transform:scale(.9) translate(-4px,4px);border-radius:6px}100%{opacity:1;transform:none}}",
    "body.t-green::after{content:'';position:fixed;left:12%;top:-24px;width:14px;height:14px;z-index:2;pointer-events:none;opacity:0;background:radial-gradient(circle at 30% 30%,#A8BE8A,#7A8F5C);border-radius:0 70% 0 70%;animation:leaffall 60s linear infinite}",
    "@keyframes leaffall{0%{opacity:0;transform:translateY(0) rotate(0)}6%{opacity:.2}50%{transform:translateY(46vh) rotate(160deg)}92%{opacity:.2}100%{opacity:0;transform:translateY(92vh) rotate(320deg)}}",
    "/* 晨光 */",
    "body.t-day .cl{animation:glowmove 22s ease-in-out infinite alternate}",
    "@keyframes glowmove{0%{background-position:0 0}100%{background-position:12% 8%}}",
    "body.t-day .mrow .av:active{transform:scale(.9)}",
    "/* 减少动态效果 */",
    "@media (prefers-reduced-motion: reduce){.mrow,.mc,.m,.cl,.cbar::before,.cbar::after,.dots::after,.dots::before,.twc,body.t-green::after{animation:none!important}}"
  ].join("");
  var TICKET_CSS = [
    "/* ===== 票根 · 老电影院 ===== */",
    "body.t-ticket{--desk:#4A1820;--ui:#F1E9D6;--ui2:#C9A98E}",
    "body.t-ticket #app{--paper:#4A1820;--paper2:#F1E9D6;--ink:#F1E9D6;--soft:#C08C86;--accent:#D8B66A;--line:rgba(216,182,106,.35);--danger:#D9838A;--dot:rgba(216,182,106,.1)}",
    "body.t-ticket:has(.cbar){background:#4A1820}",
    "body.t-ticket .cl{background-color:#4A1820;background-image:repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 1px,transparent 1px 9px),linear-gradient(180deg,#4A1820 0%,#5A1F26 100%);background-repeat:repeat-x,no-repeat;background-size:9px 100%,100% 100%;counter-reset:tk}",
    "body.t-ticket .mrow{max-width:88%;counter-increment:tk}",
    "body.t-ticket .mrow.grp{margin-top:-8px}",
    "body.t-ticket .mrow.grp .av,body.t-ticket .mrow.grp .nm{visibility:hidden}",
    "body.t-ticket .mc{position:relative;background:#F1E9D6;color:#2A1A1A;border-radius:4px;padding:10px 48px 10px 12px;filter:drop-shadow(0 7px 14px rgba(0,0,0,.32));-webkit-mask-image:radial-gradient(circle 8px at 0 50%,transparent 8px,#000 8.6px),radial-gradient(circle 8px at 100% 50%,transparent 8px,#000 8.6px);mask-image:radial-gradient(circle 8px at 0 50%,transparent 8px,#000 8.6px),radial-gradient(circle 8px at 100% 50%,transparent 8px,#000 8.6px);-webkit-mask-composite:source-in;mask-composite:intersect}",
    "body.t-ticket .mc.u{background:#D8B66A;color:#3A1218}",
    "body.t-ticket .m{background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important;padding:0!important;color:inherit!important;max-width:100%}",
    "body.t-ticket .m.a::before,body.t-ticket .m.a::after{display:none}",
    "body.t-ticket .mc .nm{align-self:stretch;margin:0 0 7px;padding-bottom:5px;border-bottom:1px dashed rgba(42,26,26,.45);font-size:11px;letter-spacing:.14em;color:rgba(42,26,26,.78);text-align:left;opacity:1}",
    "body.t-ticket .mc.u .nm{color:rgba(58,18,24,.85);border-bottom-color:rgba(58,18,24,.45)}",
    "body.t-ticket .mc .mts{position:absolute;right:0;top:0;bottom:0;width:40px;margin:0;border-left:1px dashed rgba(42,26,26,.45);display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-family:ui-monospace,'Courier New',monospace;font-size:10px;letter-spacing:.14em;color:rgba(42,26,26,.72);opacity:1;font-variant-numeric:tabular-nums}",
    "body.t-ticket .mc.u .mts{border-left-color:rgba(58,18,24,.45);color:rgba(58,18,24,.75)}",
    "body.t-ticket .mc .mts::after{content:'  No.00' counter(tk)}",
    "body.t-ticket .mrow .av{border:2px solid #F1E9D6;border-radius:50%;box-shadow:0 3px 10px rgba(0,0,0,.32);background:#4A1820}",
    "body.t-ticket .stkimg,body.t-ticket .mimg{border:1px solid rgba(255,255,255,.9);border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.25)}",
    "body.t-ticket .cbar{background:linear-gradient(180deg,#5A1F26 0%,#4A1820 100%);border-bottom:0;overflow:visible;padding-bottom:12px}",
    "body.t-ticket .cbar::after{content:'';position:absolute;left:0;right:0;bottom:-9px;height:10px;background:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPScyNCcgaGVpZ2h0PScxMCcgdmlld0JveD0nMCAwIDI0IDEwJz48cGF0aCBkPSdNMCAuNmgyNCcgc3Ryb2tlPScjRDhCNjZBJyBzdHJva2Utd2lkdGg9JzEuMicgc3Ryb2tlLW9wYWNpdHk9Jy44NScvPjxwYXRoIGQ9J00wIDEgUTYgOS40IDEyIDEgUTE4IDkuNCAyNCAxJyBmaWxsPScjNEExODIwJyBzdHJva2U9JyNEOEI2NkEnIHN0cm9rZS13aWR0aD0nLjknIHN0cm9rZS1vcGFjaXR5PScuNycvPjwvc3ZnPg==);background-repeat:repeat-x;background-size:24px 10px;pointer-events:none}",
    "body.t-ticket .cbar h1{position:absolute;left:50%;transform:translateX(-50%);margin:0;color:#D8B66A;font-family:Georgia,serif;font-style:normal;font-weight:400;font-size:19px;letter-spacing:.08em;text-indent:.08em;white-space:nowrap}",
    "body.t-ticket .cbar h1::before{content:'\\2605\\00a0';font-size:11px;color:#D8B66A}",
    "body.t-ticket .cbar h1::after{content:'\\00a0\\2605';font-size:11px;color:#D8B66A}",
    "body.t-ticket .cbar button{color:#D8B66A}",
    "body.t-ticket .ci{background:transparent;border-top:0;padding:10px 14px 14px}",
    "body.t-ticket .ci textarea{background:#F1E9D6;color:#3A1218;border:0;border-radius:4px;padding:12px 16px;-webkit-mask-image:radial-gradient(circle 6px at 0 50%,transparent 6px,#000 6.6px),radial-gradient(circle 6px at 100% 50%,transparent 6px,#000 6.6px);mask-image:radial-gradient(circle 6px at 0 50%,transparent 6px,#000 6.6px),radial-gradient(circle 6px at 100% 50%,transparent 6px,#000 6.6px);-webkit-mask-composite:source-in;mask-composite:intersect}",
    "body.t-ticket ::placeholder{color:rgba(58,18,24,.55);opacity:1}",
    "body.t-ticket .ci button{border:0;background:transparent;color:#D8B66A;border-radius:0}",
    "body.t-ticket .ci button:active{transform:none;opacity:.7;background:transparent;color:#D8B66A}",
    "body.t-ticket .mts{color:rgba(42,26,26,.7)}",
    "body.t-ticket .quote{background:#F1E9D6}",
    "body.t-ticket .vbub.a{background:#F1E9D6;border:0;color:#2A1A1A}",
    "body.t-ticket .vbub.u{background:#D8B66A;border:0;color:#3A1218}"
  ].join("");
  var FIX_CSS = [
    "/* ===== 本轮修整 ===== */",
    ".cbar h1{max-width:calc(100% - 150px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    "/* 晨光：标题加粗居中 + 靠头像角真收 4px */",
    "body.t-day .cbar h1{font-weight:700!important;font-size:20px!important}",
    "body.t-day .m.a{border-radius:4px 22px 22px 22px!important}",
    "body.t-day .m.u{border-radius:22px 4px 22px 22px!important}",
    "/* 深夜玻璃：冷底 + 可见光斑 + 我的气泡更蓝 */",
    "body.night:has(.cbar){background:linear-gradient(180deg,#16181D 0%,#0E0F12 100%)!important}",
    "body.night .cl{background-color:transparent;background-image:radial-gradient(28% 20% at 22% 18%,rgba(157,180,208,.12),transparent 72%),radial-gradient(26% 20% at 78% 74%,rgba(184,164,232,.12),transparent 72%)!important;background-repeat:no-repeat!important}",
    "body.night .m.u{background:rgba(157,180,208,.22)!important;border-color:rgba(157,180,208,.4)!important}",
    "body.night .m.a{background:rgba(255,255,255,.08)!important}",
    "/* 蓝图：横线缩短、十字移到框外 */",
    "body.t-blue .cbar h1::before{content:'\\2014\\00a0'!important}",
    "body.t-blue .cbar h1::after{content:'\\00a0\\2014'!important}",
    "body.t-blue .mrow.a::after{top:-3px!important;left:-7px!important}",
    "body.t-blue .mrow.u::after{top:-3px!important;right:-7px!important}",
    "/* 软糖：输入栏三个按钮改圆 */",
    "body.t-pink .ci #mc,body.t-pink .ci #ce,body.t-pink .ci #cp{border-radius:50%!important;background:#FFFFFF!important;box-shadow:0 2px 10px rgba(201,138,148,.18)!important;color:#C98A94!important;border:0!important}",
    "/* 旧信纸：日期小字在标题正下方居中 */",
    "body.t-paper .cbar h1{text-align:center}",
    "body.t-paper .cbar h1::after{content:attr(data-d);display:block;font-size:9px;letter-spacing:.18em;color:#B5483A;margin-top:1px;font-family:ui-monospace,'Courier New',monospace}"
  ].join("");
  var VINYL_CSS = [
    "/* ===== 午夜黑胶 Midnight Vinyl ===== */",
    "body.t-vinyl{--desk:#14161C;--ui:#E9E4D8;--ui2:#9A9686}",
    "body.t-vinyl #app{--paper:#14161C;--paper2:#1B1E26;--ink:#E9E4D8;--soft:#9A9686;--accent:#C9A96E;--line:rgba(201,169,110,.18);--danger:#C2665C;--dot:rgba(201,169,110,.09)}",
    "body.t-vinyl:has(.cbar){background:#14161C}",
    "body.t-vinyl::before{content:'';position:fixed;inset:0;z-index:0;pointer-events:none;background:repeating-radial-gradient(circle at 116% 108%,rgba(201,169,110,.06) 0 1px,transparent 1px 13px)}",
    "body.t-vinyl::after{content:'';position:fixed;inset:0;z-index:400;pointer-events:none;opacity:.04;background-image:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPScxNDAnIGhlaWdodD0nMTQwJz48ZmlsdGVyIGlkPSduJz48ZmVUdXJidWxlbmNlIHR5cGU9J2ZyYWN0YWxOb2lzZScgYmFzZUZyZXF1ZW5jeT0nLjg1JyBudW1PY3RhdmVzPSczJyBzdGl0Y2hUaWxlcz0nc3RpdGNoJy8+PC9maWx0ZXI+PHJlY3Qgd2lkdGg9JzE0MCcgaGVpZ2h0PScxNDAnIGZpbHRlcj0ndXJsKCNuKScgb3BhY2l0eT0nLjU1Jy8+PC9zdmc+);background-size:140px 140px}",
    "body.t-vinyl .cl{background-color:transparent;background-image:radial-gradient(circle,rgba(201,169,110,.09) 1px,transparent 1.4px);background-size:22px 22px;gap:14px}",
    "body.t-vinyl .mrow{max-width:82%}",
    "body.t-vinyl .mrow.grp{margin-top:-10px}",
    "body.t-vinyl .mrow.grp .av,body.t-vinyl .mrow.grp .nm{visibility:hidden}",
    "body.t-vinyl .m{max-width:100%;padding:9px 14px;border-radius:3px;line-height:1.6}",
    "body.t-vinyl .m.a{background:transparent;color:#E9E4D8;border:1px solid rgba(201,169,110,.45);box-shadow:none}",
    "body.t-vinyl .m.a::before{display:none}",
    "body.t-vinyl .m.u{background:#D9CFB8;color:#1A1A1A;border:0;box-shadow:none}",
    "body.t-vinyl .m.u pre.code{background:rgba(0,0,0,.07)}",
    "body.t-vinyl .m.u pre.code .cp{color:#1A1A1A;background:transparent}",
    "body.t-vinyl .m.u .fcard{background:rgba(0,0,0,.05);border-color:rgba(0,0,0,.14)}",
    "body.t-vinyl .m.u .fcard .fbody b{color:#1A1A1A}",
    "body.t-vinyl .m.e{border-color:rgba(201,169,110,.22);color:#9A9686}",
    "body.t-vinyl .mrow .nm{font-size:11px;letter-spacing:.14em;color:#8F7A4F}",
    "body.t-vinyl .mrow.a .nm{color:#8F7A4F}",
    "body.t-vinyl .mts{color:#7E7A6C;font-variant-numeric:tabular-nums}",
    "body.t-vinyl .mrow .av{border-radius:4px;border:0;outline:none;background:#1B1E26;box-shadow:0 0 0 3px #14161C,0 0 0 4px rgba(201,169,110,.45)}",
    "body.t-vinyl .avp img{border-radius:4px;border:0;box-shadow:0 0 0 3px #14161C,0 0 0 4px rgba(201,169,110,.45)}",
    "body.t-vinyl .cbar{background:#14161C;border-bottom:1px solid rgba(201,169,110,.45)}",
    "body.t-vinyl .cbar::after{content:'';position:absolute;left:0;right:0;bottom:-4px;height:1px;background:rgba(201,169,110,.18)}",
    "body.t-vinyl .cbar h1{color:#C9A96E;font-style:italic}",
    "body.t-vinyl .cbar button{color:#C9A96E}",
    "body.t-vinyl .cbar svg *{stroke-width:1.5}",
    "body.t-vinyl .ci{background:#14161C;border-top:1px solid rgba(201,169,110,.18)}",
    "body.t-vinyl .ci textarea{color:#E9E4D8;background:transparent;border:0;border-bottom:1px solid rgba(201,169,110,.45);border-radius:0}",
    "body.t-vinyl .ci textarea:focus{border-bottom-color:#C9A96E}",
    "body.t-vinyl .ci button{border:0;background:transparent;color:#C9A96E}",
    "body.t-vinyl .ci button svg *{stroke-width:1.5}",
    "body.t-vinyl .ci button:active{transform:none;opacity:.7;background:transparent;color:#C9A96E}",
    "body.t-vinyl ::placeholder{color:#9A9686;opacity:1}",
    "body.t-vinyl .vbub{border-radius:3px;min-width:140px}",
    "body.t-vinyl .vbub.a{background:transparent;border:1px solid rgba(201,169,110,.45)}",
    "body.t-vinyl .vbub.u{background:#D9CFB8;color:#1A1A1A}",
    "body.t-vinyl .vwave i{background:#8F7A4F;opacity:.75}",
    "body.t-vinyl .vbub.playing .vwave i{background:#C9A96E;opacity:1}",
    "body.t-vinyl .vdur{font-variant-numeric:tabular-nums;color:#9A9686}",
    "body.t-vinyl .vbub.u .vdur{color:#5B5040}",
    "body.t-vinyl .stkimg,body.t-vinyl .mimg{border:1px solid rgba(201,169,110,.45);border-radius:3px}",
    "body.t-vinyl .quote{background:#1B1E26}",
    "body.t-vinyl .m.a a{color:#C9A96E}",
    "body.t-vinyl .cf .row #sv{background:#C9A96E;border-color:#C9A96E;color:#14161C}",
    "body.t-vinyl .cl-menu button.pri{color:#14161C}",
    "body.t-vinyl .accb{border-color:rgba(201,169,110,.5)}",
    "body.t-vinyl .thsw.on{border-color:#C9A96E}",
    "body.t-vinyl #mup{background:radial-gradient(120% 90% at 50% 0%,#1B1E26 0%,#14161C 55%,#101218 100%);color:#E9E4D8}",
    "body.t-vinyl #mup .fog{background:radial-gradient(60% 40% at 15% 20%,rgba(201,169,110,.10),transparent 60%),radial-gradient(55% 45% at 85% 78%,rgba(201,169,110,.07),transparent 62%)}",
    "body.t-vinyl #mup .topbar button{background:rgba(201,169,110,.10);color:#C9A96E;box-shadow:none;border:1px solid rgba(201,169,110,.3)}",
    "body.t-vinyl #mup .head{color:#8F7A4F}",
    "body.t-vinyl #mup .song{color:#E9E4D8}",
    "body.t-vinyl #mup .art,body.t-vinyl #mup .tl{color:#9A9686}",
    "body.t-vinyl #mup .facepad{background:#1B1E26}",
    "body.t-vinyl #mup .bub{background:rgba(27,30,38,.88);border-color:rgba(201,169,110,.28);color:#E9E4D8;box-shadow:none}",
    "body.t-vinyl #mup .bub:before{background:#1B1E26;border-color:rgba(201,169,110,.28)}",
    "body.t-vinyl #mup .bgline,body.t-vinyl #mup .flat{stroke:rgba(201,169,110,.26)}",
    "body.t-vinyl #mup .hiline{stroke:#C9A96E;filter:none}",
    "body.t-vinyl #mup .dot{background:radial-gradient(circle at 35% 32%,#F0E7D2,#8F7A4F);box-shadow:0 0 7px rgba(201,169,110,.5)}",
    "body.t-vinyl #mup .lyrline{color:#7E7A6C}",
    "body.t-vinyl #mup .lyrline.cur{color:#E9E4D8}",
    "body.t-vinyl #mup .lyrline.near{color:#A39B86}",
    "body.t-vinyl #mup .lyrempty{color:#7E7A6C}",
    "@keyframes vspin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}",
    "body.t-vinyl::before{animation:vspin 60s linear infinite}",
    "@keyframes vflash{0%{border-color:rgba(201,169,110,0)}35%{border-color:rgba(201,169,110,.8)}100%{border-color:rgba(201,169,110,.45)}}",
    "body.t-vinyl .mrow.anim .m.a{animation:vflash .45s ease-out both}",
    "@keyframes vline{from{transform:scaleX(0)}to{transform:scaleX(1)}}",
    "body.t-vinyl .cbar::after{transform-origin:left center;animation:vline .18s ease-out both}",
    "@keyframes vpulse{from{box-shadow:0 0 0 0 rgba(201,169,110,.55)}to{box-shadow:0 0 0 9px rgba(201,169,110,0)}}",
    "body.t-vinyl .ci button:active{animation:vpulse .36s ease-out}"
  ].join("");
  /* ---------------- 样式：沿用你给的 chat-css.js，末尾追加记忆栏 ---------------- */
  function css() {
    var old = document.getElementById("chat-css");
    if (old) old.remove();
    var s = document.createElement("style");
    s.id = "chat-css";
    s.textContent =
      "#app{--paper:#faf7f2;--paper2:#f4f0ea;--ink:#3a342d;--soft:#6a625a;--accent:#a9543f;--line:#d9cdb8;--danger:#cf5a56}" +
      "body.night #app{--paper:#241f19;--paper2:#2b251e;--ink:#e9dfcd;--soft:#a89f90;--accent:#c0715c;--line:rgba(233,223,205,.2);--danger:#d9706b}" +
      "body.t-pink #app{--paper:#fbf3f1;--paper2:#f6e7e3;--ink:#4a3a38;--soft:#8a6f6a;--accent:#c4787a;--line:#ead6d2;--danger:#c8666a}" +
      "body.t-pink{--desk:#fbf3f1}" +
      "body.t-blue #app{--paper:#f2f5f8;--paper2:#e6edf3;--ink:#2f3a45;--soft:#607080;--accent:#5a7f9e;--line:#cfdae4;--danger:#b45a56}" +
      "body.t-blue{--desk:#f2f5f8}" +
      "body.t-green #app{--paper:#f3f7f0;--paper2:#e8f0e2;--ink:#33402f;--soft:#6a7a63;--accent:#6e9160;--line:#d3e0ca;--danger:#c25b52}" +
      "body.t-green{--desk:#f3f7f0}" +
      "body.f-sys #app{font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif}" +
      "body.f-serif #app{font-family:Georgia,'Songti SC','SimSun',serif}" +
      "body.f-round #app{font-family:'YouYuan','Yuanti SC','PingFang SC',system-ui,sans-serif}" +
      "body.fs-s #app{--fsM:13px}body.fs-m #app{--fsM:15px}body.fs-l #app{--fsM:17px}" +
      ".thsws{display:flex;gap:10px;margin-top:8px;flex-wrap:wrap}" +
      ".thsw{flex:1 0 0;min-width:74px;height:46px;border-radius:10px;border:2px solid transparent;display:flex;align-items:flex-end;justify-content:center;padding-bottom:4px;font-size:11px;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.4);box-sizing:border-box}" +
      ".thsw.on{border-color:var(--accent);box-shadow:0 0 0 2px rgba(169,84,63,.12)}" +
      ".fnts,.fss{display:flex;gap:8px;margin-top:8px}" +
      ".fnt,.fssw{flex:1;padding:9px 0;border:1px solid var(--line);border-radius:8px;font-size:13px;color:var(--soft);text-align:center;background:var(--paper2)}" +
      ".fnt.on,.fssw.on{border-color:var(--accent);color:var(--accent);font-weight:600}" +
      ".cbar,.cl,.ci,.cf{background:var(--paper);color:var(--ink)}" +
      ".cbar{position:relative;display:flex;align-items:center;justify-content:space-between;padding:10px 14px 8px;border-bottom:1px solid var(--line)}" +
      ".cbar h1{position:absolute;left:50%;transform:translateX(-50%);margin:0;pointer-events:none;font-size:19px;font-weight:500;font-style:italic;font-family:Georgia,serif;letter-spacing:.04em;text-indent:.04em}" +
      ".cbar button{color:var(--accent);font-size:14px;letter-spacing:.08em}" +
      ".cl{flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}" +
      ".m{max-width:calc(100vw - 110px);width:fit-content;padding:10px 14px 11px;white-space:pre-wrap;word-break:break-word;overflow-wrap:break-word;min-width:0;line-height:1.8;font-size:var(--fsM,15px)}" +
      ".m.a{align-self:flex-start;background:var(--paper2);border:1px solid var(--line);border-radius:3px 12px 12px 12px}" +
      ".m.a::before{content:'';display:none}" +
      ".m.u{align-self:flex-end;background:var(--accent);color:#fff;border-radius:12px 3px 12px 12px}" +
      "body.night .m.u{color:#241f19}" +
      ".m.e{align-self:center;max-width:92%;padding:8px 12px;font-size:12px;letter-spacing:.04em;line-height:1.7;color:var(--soft);text-align:center;border:1px dashed var(--line);border-radius:8px;background:transparent}" +
      ".m.e button{margin-top:6px;padding:2px 4px;color:var(--accent);border-bottom:1px solid var(--accent)}" +
      ".quote{display:none;align-items:center;gap:8px;padding:7px 14px;background:var(--paper2);border-top:1px solid var(--line);font-size:12px;color:var(--soft)}" +
      ".quote.on{display:flex}" +
      ".quote .qtx{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-left:3px solid var(--accent);padding-left:8px;line-height:1.5}" +
      ".quote #qx{flex:none;padding:0 6px;font-size:16px;color:var(--soft);line-height:1}" +
      ".imgs{display:none;gap:8px;padding:8px 14px;flex-wrap:wrap;border-top:1px solid var(--line)}" +
      ".imgs.on{display:flex}" +
      ".imgs .thumb{position:relative;width:64px;height:64px;border-radius:8px;overflow:hidden;border:1px solid var(--line)}" +
      ".imgs .thumb img{width:100%;height:100%;object-fit:cover;display:block}" +
      ".imgs .thumb .rm{position:absolute;top:0;right:0;width:18px;height:18px;background:rgba(0,0,0,.62);color:#fff;font-size:12px;line-height:18px;text-align:center;border-radius:0 0 0 8px}" +
      ".mimg{display:block;max-width:60vw;max-height:260px;border-radius:14px;object-fit:cover}" +
      ".mbody{display:flex;flex-direction:column}" +
      ".mc.u .mbody{align-items:flex-end}.mc.a .mbody{align-items:flex-start}" +
      ".mimgs{display:flex;flex-direction:column;gap:6px}" +
      ".m.hasimg{margin-top:6px}" +
      ".ci #cp{font-size:20px;line-height:1}" +
      ".ci{display:flex;gap:10px;align-items:flex-end;padding:8px 14px 14px;border-top:1px solid var(--line)}" +
      ".ci textarea{flex:1;min-width:0;max-height:120px;resize:none;font:inherit;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px;outline:none}" +
      ".ci button{flex:none;width:50px;height:50px;padding:0;border:1px solid var(--accent);border-radius:50%;color:var(--accent);font-size:12px}" +
      ".ci textarea:focus,.cf input:focus{border-bottom-color:var(--accent)}" +
      "::placeholder{color:var(--soft);opacity:.6}" +
      ".cf{flex:1;overflow:auto;padding:10px 20px 28px;display:flex;flex-direction:column;gap:4px}" +
      ".cf label{margin-top:14px;font-size:12px;letter-spacing:.08em;color:var(--soft)}" +
      ".cf input{flex:none;width:100%;box-sizing:border-box;font:inherit;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px;outline:none}" +
      ".cf textarea{flex:none;width:100%;box-sizing:border-box;font:inherit;color:var(--ink);background:var(--paper2);border:1px solid var(--line);border-radius:4px;padding:10px 12px;resize:none;outline:none}" +
      ".cf .row{display:flex;gap:12px;margin-top:20px}" +
      ".cf .row button{padding:9px 18px;border:1px solid var(--accent);border-radius:4px;color:var(--accent);letter-spacing:.08em}" +
      /* ---- 升级：点阵纸、出场动画、按钮状态、修小毛病 ---- */
      ".cl{background-image:none}" +
      "#app{--dot:rgba(212,198,175,.5)}" +
      "body.night #app{--dot:rgba(233,223,205,.12)}" +
      ".cl .mrow:last-child{animation:cin .22s ease both}" +
      "@keyframes cin{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}" +
      ".m.a{box-shadow:0 1px 0 var(--line),0 10px 18px -14px rgba(58,52,45,.45)}" +
      ".m.u{box-shadow:0 10px 18px -12px rgba(169,84,63,.5)}" +
      "body.night .m.a{box-shadow:0 1px 0 var(--line),0 10px 18px -14px rgba(0,0,0,.55)}" +
      "body.night .m.u{box-shadow:none}" +
      ".ci button{transition:opacity .16s,transform .1s,background .16s,color .16s}" +
      ".ci button:active{transform:scale(.94);background:var(--accent);color:#fff}" +
      ".ci textarea:placeholder-shown+button{opacity:.42}" +
      ".m.e:empty{display:none}" +
      ".cf .row #sv{background:var(--accent);color:#fff;border-color:var(--accent)}" +
      "body.night .cf .row #sv{color:#241f19}" +
      ".cf .row #cl2{color:var(--soft);border-color:var(--line)}" +
      "body:has(.cbar){background:#faf7f2}" +
      "body.night:has(.cbar){background:#241f19}" +
      ".avs{display:flex;gap:20px;padding:6px 0 2px}" +
      ".avp{display:flex;flex-direction:column;align-items:center;gap:5px;font-size:11px;letter-spacing:.08em;color:var(--soft)}" +
      ".avp img{width:58px;height:58px;border-radius:50%;object-fit:cover;border:1px solid var(--line);background:var(--paper2)}" +
      ".avp:active img{opacity:.65}" +
      /* ---- 记忆栏与提示字 ---- */
      ".cf .mem{display:flex;flex-direction:column;gap:0;margin-top:2px}" +
      ".cf .mi{display:flex;align-items:flex-start;gap:8px;padding:7px 0;border-bottom:1px dashed var(--line);font-size:14px;line-height:1.7}" +
      ".cf .mi span{flex:1;min-width:0;word-break:break-word}" +
      ".cf .mi button{flex:none;color:var(--soft);font-size:13px;padding:0 4px;opacity:.7}" +
      ".cf .mi button:active{color:var(--accent)}" +
      ".cf .mempty{font-size:13px;color:var(--soft);opacity:.7;padding:6px 0}" +
      ".cf .madd{display:flex;gap:8px;margin-top:10px}" +
      ".cf .madd input{flex:1;min-width:0;width:auto}" +
      ".cf .madd button{flex:none;padding:0 14px;border:1px solid var(--accent);border-radius:4px;color:var(--accent);font-size:14px}" +
      ".cf .wbtn{display:block;width:100%;margin-top:8px;padding:8px 0;border:1px dashed var(--line);border-radius:4px;color:var(--soft);font-size:13px;letter-spacing:.06em}" +
      ".cf .wbtn:active{color:var(--accent);border-color:var(--accent)}" +
      ".mrow{display:flex;align-items:flex-start;gap:9px;max-width:86%}" +
      ".mrow.a{align-self:flex-start}" +
      ".mrow.u{align-self:flex-end;flex-direction:row-reverse}" +
      ".mrow .av{flex:none;width:40px;height:40px;border-radius:50%;object-fit:cover;border:1px solid var(--line);background:var(--paper2);margin-top:2px}" +
      ".mrow .mc{display:flex;flex-direction:column;min-width:0;max-width:100%}" +
      ".mc.u{align-items:flex-end}" +
      ".mc.a{align-items:flex-start}" +
      ".nm{margin:0 5px 4px;font-size:11px;letter-spacing:.14em;color:var(--soft)}" +
      ".mts{font-size:11px;letter-spacing:.06em;color:var(--soft);opacity:.65;margin:3px 6px 0;width:100%}" +
      ".mc.u .mts{text-align:right}.mc.a .mts{text-align:left}" +
      ".m pre.code{position:relative;margin:9px 0 2px;padding:11px 12px;border-radius:8px;background:rgba(0,0,0,.055);white-space:pre;overflow-x:auto;max-width:100%;box-sizing:border-box;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.65;-webkit-overflow-scrolling:touch}" +
      ".m pre.code code{white-space:pre}" +
      ".m.u pre.code{background:rgba(255,255,255,.16)}" +
      ".m pre.code code{font:inherit;white-space:pre;background:none;padding:0}" +
      ".m pre.code .ch{position:absolute;top:5px;right:54px;padding:1px 7px;font-size:11px;line-height:1.7;border:1px solid currentColor;border-radius:4px;color:var(--accent);opacity:.7;background:var(--paper);font-family:inherit;cursor:pointer}" +
      ".m pre.code .ch:active{opacity:1}" +
      ".m pre.code .cp{position:absolute;top:5px;right:5px;padding:1px 7px;font-size:11px;line-height:1.7;border:1px solid currentColor;border-radius:4px;color:var(--soft);opacity:.6;background:var(--paper);font-family:inherit}" +
      ".m.u pre.code .cp{color:#fff;background:transparent;opacity:.75}" +
      ".m pre.code .cp:active{opacity:1}" +
      ".mrow.a .nm{color:var(--accent);opacity:.85}" +
      ".mrow.u .nm{text-align:right}" +
      ".mc .m{max-width:calc(100vw - 110px);min-width:0;flex:0 1 auto}" +
      ".dots{display:inline-flex;gap:3px;align-items:center;height:1.1em}" +
      ".dots span{display:inline-block;width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.55;animation:db 1.2s ease-in-out infinite}" +
      ".dots span:nth-child(2){animation-delay:.2s}" +
      ".dots span:nth-child(3){animation-delay:.4s}" +
      "@keyframes db{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-6px)}}" +
      ".fcard{display:flex;gap:11px;align-items:center;margin:9px 0 2px;padding:11px 13px;border-radius:10px;background:rgba(0,0,0,.045);border:1px solid var(--line);cursor:pointer;max-width:100%;box-sizing:border-box}" +
      ".m.u .fcard{background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.28)}" +
      ".fcard .fico{flex:none;width:40px;height:40px;border-radius:9px;background:#2f80ff;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;font-family:ui-monospace,Menlo,Consolas,monospace}" +
      ".fcard .fbody{min-width:0;flex:1}" +
      ".fcard .fbody b{display:block;font-size:13px;font-weight:600;line-height:1.5;word-break:break-all;color:var(--ink)}" +
      ".m.u .fcard .fbody b{color:#fff}" +
      ".fcard .fbody small{display:block;font-size:11px;color:var(--soft);margin-top:2px}" +
      ".m.u .fcard .fbody small{color:rgba(255,255,255,.72)}" +
      ".fcard:active{opacity:.72}" +
      ".mrow.anim{animation:ma .22s ease-out}" +
      "@keyframes ma{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}" +
      ".memwrap{margin-top:6px}" +
      ".memhead{display:flex;align-items:center;justify-content:space-between;margin:2px 0}" +
      ".memhead #memcount{font-size:12px;letter-spacing:.06em;color:var(--soft)}" +
      ".memmenu{position:relative}" +
      ".memmenu #memmore{width:30px;height:30px;border:1px solid var(--line);border-radius:8px;color:var(--soft);font-size:16px;line-height:1;padding:0}" +
      ".memdrop{position:absolute;right:0;top:36px;z-index:9;display:none;min-width:150px;background:var(--paper);border:1px solid var(--line);border-radius:10px;box-shadow:0 8px 22px rgba(0,0,0,.18);overflow:hidden}" +
      ".memdrop.on{display:block}" +
      ".memdrop button{display:block;width:100%;padding:11px 14px;text-align:left;font-size:13px;color:var(--ink);border-top:1px solid var(--line)}" +
      ".memdrop button:first-child{border-top:0}" +
      ".memsearch{width:100%;box-sizing:border-box;margin:6px 0;font:inherit;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);padding:7px 2px;outline:none;font-size:14px}" +
      ".cf .mem{display:block;max-height:40vh;overflow-y:auto;-webkit-overflow-scrolling:touch;margin-top:2px}" +
      ".mgrp{border-bottom:1px solid var(--line)}" +
      ".mgrph{display:flex;align-items:center;justify-content:space-between;padding:9px 2px;cursor:pointer;font-size:13px;color:var(--accent);letter-spacing:.04em}" +
      ".mgrph em{font-style:normal;color:var(--soft);font-size:11px;margin-left:4px}" +
      ".mgrph b{font-weight:400;color:var(--soft)}" +
      ".mgrpb{padding-bottom:4px}" +
      ".mmore{display:block;width:100%;padding:8px 0;color:var(--soft);font-size:12px;letter-spacing:.04em}" +
      ".mmore:active{color:var(--accent)}" +
      ".row.savebar{display:flex;gap:10px}" +
      ".row.savebar #sv{flex:2;border-radius:10px;padding:12px 0}" +
      ".row.savebar #cl2{flex:1;color:var(--soft);border-color:transparent;background:transparent;font-size:13px;padding:12px 0}" +
      ".ci #cb{border-color:var(--line);color:var(--soft);background:transparent}" +
      ".ci textarea:not(:placeholder-shown)+#cb{border-color:var(--accent);color:#fff;background:var(--accent)}" +
      ".ci #cp{width:44px;height:44px;font-size:18px}" +
      ".ci #cp{display:flex;align-items:center;justify-content:center}" +
      ".ci #cp svg{display:block}" +
      ".cbar #ss,.cbar #cs{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;background:transparent}" +
      ".cbar #ss svg,.cbar #cs svg{display:block}" +
      ".mm-sheet .mm-emo{display:flex;gap:4px;justify-content:space-around;padding:10px 10px;border-bottom:1px solid var(--line)}" +
      ".mm-sheet .mm-emo button{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;font-size:22px;line-height:1;padding:0;border:0;border-radius:50%}" +
      ".mm-sheet .mm-emo button:active{background:var(--paper2)}" +
      ".rx{display:flex;gap:5px;flex-wrap:wrap;margin-top:5px}" +
      ".rxk{font-size:12px;background:var(--paper2);border:1px solid var(--line);border-radius:11px;padding:1px 8px;line-height:1.65}" +
      ".stk-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:6px}" +
      ".stk-cell{position:relative;aspect-ratio:1;border:1px solid var(--line);border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:var(--paper2)}" +
      ".stk-cell img{width:100%;height:100%;object-fit:contain}" +
      ".stk-cell .stk-nm{position:absolute;left:0;right:0;bottom:0;font-size:10px;text-align:center;background:rgba(0,0,0,.45);color:#fff;padding:1px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".stk-add{border-style:dashed;color:var(--soft);font-size:26px;font-weight:300}" +
      ".stk-hint{font-size:11px;color:var(--soft);opacity:.7;margin-top:8px}" +
      ".m.stkonly{background:transparent!important;box-shadow:none!important;padding:0!important;border:0!important;width:auto;max-width:100%}" +
      ".stkimg{display:block;max-width:40vw;max-height:180px;width:auto;height:auto;border-radius:8px;margin:0}" +
      ".ci #ce{display:flex;align-items:center;justify-content:center;width:44px;height:44px}" +
      ".stkpanel{max-height:0;overflow:hidden;background:var(--paper);transition:max-height .24s ease}" +
      ".stkpanel.on{max-height:40vh;overflow-y:auto;padding:10px 14px;border-top:1px solid var(--line)}" +
      ".ci{position:relative}" +
      ".ci #cb.hide{display:none}" +
      ".plusmenu{position:absolute;left:8px;bottom:100%;margin-bottom:8px;display:none;flex-direction:column;gap:2px;min-width:120px;background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.18);z-index:30}" +
      ".plusmenu.on{display:flex}" +
      ".plusmenu button{display:block;width:100%;box-sizing:border-box;padding:10px 0;font-size:14px;color:var(--ink);white-space:nowrap;text-align:center;border:0;background:transparent;border-radius:8px}" +
      ".plusmenu button:active{background:var(--paper2)}" +
      ".stk-tabs{display:flex;gap:8px;overflow-x:auto;padding:2px 0 10px;border-bottom:1px solid var(--line);margin-bottom:10px}" +
      ".stk-tabs::-webkit-scrollbar{display:none}" +
      ".stk-tab{flex:none;padding:5px 12px;border-radius:14px;font-size:13px;color:var(--soft);background:var(--paper2);border:1px solid transparent}" +
      ".stk-tab.on{color:#fff;background:var(--accent)}" +
      ".stk-tabad{font-size:15px;padding:5px 11px}" +
      ".stk-empty{grid-column:1/-1;text-align:center;color:var(--soft);font-size:13px;padding:20px 0;opacity:.7}" +
      ".callcard{align-self:center;margin:14px 0;padding:8px 16px;border:1px solid var(--line);border-radius:16px;background:var(--paper2);font-size:12px;color:var(--accent);letter-spacing:.04em;cursor:pointer}" +
      ".rcview{position:fixed;inset:0;z-index:550;background:var(--paper);display:flex;flex-direction:column;padding:calc(18px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))}" +
      ".rch{display:flex;align-items:center;justify-content:space-between;font-size:14px;color:var(--ink);margin-bottom:12px;flex:none}" +
      ".rch button{border:0;background:transparent;color:var(--accent);font-size:14px}" +
      ".rcb{flex:1;overflow-y:auto;font-size:14px;line-height:1.8;color:var(--ink)}" +
      ".rcb div{margin-bottom:8px;white-space:pre-wrap}" +
      ".rcb .who{color:var(--soft);font-size:12px;margin-right:6px}" +
      ".rcempty{color:var(--soft);font-size:13px}" +
      ".callcard:active{opacity:.7}" +
      "#lb{position:fixed;inset:0;background:rgba(0,0,0,.94);display:none;align-items:center;justify-content:center;z-index:200;overflow:hidden}" +
      "#lb.on{display:flex}" +
      "#lb img{max-width:100%;max-height:100%;transition:transform .05s linear;will-change:transform;user-select:none;-webkit-user-drag:none}" +
      ".mbody.flash{animation:fl 1.3s ease}" +
      "@keyframes fl{0%,100%{outline:0 solid transparent}20%,70%{outline:2px solid var(--accent);outline-offset:1px}}" +
      "#sbox{position:fixed;inset:0;background:var(--paper);z-index:120;display:none;flex-direction:column}" +
      "#sbox.on{display:flex}" +
      ".sbar{display:flex;gap:10px;align-items:center;padding:calc(30px + env(safe-area-inset-top,0px)) 16px 14px;border-bottom:1px solid var(--line)}" +
      "#sq{flex:1;min-width:0;font:inherit;color:var(--ink);background:var(--paper2);border:1px solid var(--line);border-radius:20px;padding:9px 14px;outline:none}" +
      "#sx{color:var(--soft);font-size:14px;padding:6px 8px;flex:none}" +
      ".sres{flex:1;overflow-y:auto;padding:6px 0}" +
      ".sres-item{padding:10px 16px;border-bottom:1px solid var(--line);cursor:pointer}" +
      ".sres-item:active{background:var(--paper2)}" +
      ".sr-nm{font-size:12px;color:var(--accent);margin-bottom:3px}" +
      ".sr-tx{font-size:14px;color:var(--ink);line-height:1.6;word-break:break-word}" +
      ".sr-tx mark{background:rgba(169,84,63,.22);color:inherit;border-radius:3px;padding:0 1px}" +
      ".sr-empty{padding:30px 16px;text-align:center;color:var(--soft);font-size:13px}" +
      ".pins{display:none;align-items:center;gap:8px;padding:6px 14px;background:var(--paper2);border-bottom:1px solid var(--line);font-size:12px;color:var(--soft)}" +
      ".pins.on{display:flex}" +
      ".pins .ptx{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-left:3px solid var(--accent);padding-left:8px;cursor:pointer;line-height:1.6}" +
      ".pins .pcnt{color:var(--accent);margin-right:4px}" +
      ".pins .pnav{flex:none;color:var(--accent);padding:0 6px;font-size:15px;line-height:1}" +
      ".favs{display:flex;flex-direction:column;gap:0;margin-top:2px}" +
      ".favitem{padding:9px 0;border-bottom:1px dashed var(--line);cursor:pointer}" +
      ".favitem:active{opacity:.6}" +
      ".favt{font-size:11px;color:var(--accent);margin-bottom:2px}" +
      ".fave{font-size:13px;color:var(--ink);line-height:1.6;word-break:break-word}" +
      ".favempty{font-size:13px;color:var(--soft);opacity:.7;padding:6px 0}" +
      ".ttswrap{display:flex;align-items:flex-end;gap:6px;max-width:100%}" +
      ".ttsbtn{flex:none;color:var(--soft);padding:4px;border-radius:6px;opacity:.65;line-height:0}" +
      ".ttsbtn:active{background:var(--paper2)}" +
      ".ttsbtn.speaking{color:var(--accent);opacity:1}" +
      ".ttsbtn.speaking svg{animation:ttsp 1s ease-in-out infinite}" +
      "@keyframes ttsp{0%,100%{opacity:.35}50%{opacity:1}}" +
      ".ttsbox{margin-top:6px;display:flex;flex-direction:column;gap:8px}" +
      ".ttsline{display:flex;align-items:center;gap:10px}" +
      ".ttswrap.multi{display:flex;flex-direction:column;align-items:flex-start;gap:6px}" +
      ".ttswrap.multi .m{max-width:calc(100vw - 110px)}" +
      ".ttswrap.multi .ttsbtn{align-self:flex-end;margin-top:-2px}" +
      ".ttsline>label{flex:none;width:88px;font-size:12px;color:var(--soft);margin:0}" +
      ".ttstry{padding:7px 16px;border:1px solid var(--accent);border-radius:6px;color:var(--accent);background:transparent;font-size:13px;line-height:1.4}" +
      ".ttsact2{flex:1;display:flex;align-items:center;gap:12px;min-height:34px;min-width:0}" +
      ".ttseye{flex:none;border:0;background:transparent;color:var(--accent);font-size:12px;padding:0 2px;line-height:1.4}" +
      ".ttsms{font-size:12px;line-height:1.4;display:flex;align-items:center;min-width:0;word-break:break-all}" +
      ".ttsline>input,.ttsline>select{flex:1;min-width:0;font:inherit;font-size:13px;color:var(--ink);background:var(--paper2);border:1px solid var(--line);border-radius:6px;padding:7px 9px;outline:none}" +
      ".ttsline>select#f2{-webkit-appearance:none;appearance:none;flex:0 1 220px;max-width:66%;margin-left:auto;padding:8px 30px 8px 13px;border-radius:12px;border:1px solid var(--line);background-color:var(--paper2);background-repeat:no-repeat;background-position:right 10px center;background-size:12px 12px;background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239a8a8a' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'><path d='M6 9l6 6 6-6'/></svg>\");color:var(--ink);font-size:13px;line-height:1.4}" +
      ".ttsline>select#f2:focus{outline:none;border-color:var(--accent)}" +
      ".ttstog{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--ink)}" +
      ".ttsms{color:var(--soft)}" +
      ".vbub{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:14px;min-width:120px;max-width:70%;cursor:pointer}" +
      ".vbub.a{background:var(--paper2);border:1px solid var(--line)}" +
      ".vbub.u{background:var(--accent);color:#fff}" +
      ".vplay{flex:none;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:1px solid currentColor;color:inherit;opacity:.9;line-height:0}" +
      ".vplay .ic-pause{display:none}.vbub.playing .ic-play{display:none}.vbub.playing .ic-pause{display:block}" +
      ".vwave{flex:1;display:flex;align-items:center;gap:3px;height:20px;min-width:40px}" +
      ".vwave i{display:block;width:3px;border-radius:2px;background:currentColor;opacity:.5}" +
      ".vbub.playing .vwave i{animation:vw .9s ease-in-out infinite}" +
      ".vwave i:nth-child(1){height:40%}.vwave i:nth-child(2){height:70%}.vwave i:nth-child(3){height:100%}.vwave i:nth-child(4){height:60%}.vwave i:nth-child(5){height:45%}" +
      ".vwave i:nth-child(2){animation-delay:.1s}.vwave i:nth-child(3){animation-delay:.2s}.vwave i:nth-child(4){animation-delay:.3s}.vwave i:nth-child(5){animation-delay:.4s}" +
      "@keyframes vw{0%,100%{transform:scaleY(.5)}50%{transform:scaleY(1.15)}}" +
      ".vdur{flex:none;font-size:12px;opacity:.8;font-variant-numeric:tabular-nums}" +
      ".vtx{margin-top:6px;padding:8px 10px;background:var(--paper2);border:1px solid var(--line);border-radius:8px;font-size:13px;color:var(--soft);max-width:84vw;word-break:break-word}" +
      ".ci #mc,#ci #rbtn{flex:none;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);color:var(--accent);display:flex;align-items:center;justify-content:center;line-height:0}" +
      ".ci #rbtn{display:none;width:auto;flex:1;border-radius:10px;font-size:14px;letter-spacing:.06em;height:44px}" +
      ".ci.recmode textarea,.ci.recmode #cb,.ci.recmode #ce{display:none}" +
      ".ci.recmode #rbtn{display:flex}" +
      "#recmask{position:fixed;left:0;right:0;top:0;bottom:0;background:rgba(0,0,0,.45);z-index:260;display:none;align-items:center;justify-content:center}" +
      "#recmask.on{display:flex}" +
      "#recmask .rc{width:70%;max-width:300px;background:var(--paper);border-radius:16px;padding:20px;text-align:center;color:var(--ink)}" +
      "#recmask .rt{font-size:22px;margin-bottom:10px;font-variant-numeric:tabular-nums}" +
      "#recmask .rh{font-size:12px;color:var(--soft);margin-top:8px}" +
      "#recmask .cancel{color:var(--accent)}" +
      "#recmask.cancel .rc{border:1px solid #e0483a;box-shadow:0 0 0 3px rgba(224,72,58,.20)}" +
      "#recmask.cancel .rt,#recmask.cancel .rh{color:#e0483a}" +
      "#recmask .rcx{position:absolute;left:50%;bottom:calc(28px + env(safe-area-inset-bottom));transform:translateX(-50%);border:0;border-radius:22px;padding:11px 26px;font-size:14px;background:rgba(255,255,255,.94);color:#333;box-shadow:0 6px 18px rgba(0,0,0,.18)}" +
      ".vfail{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:280;display:flex;align-items:center;justify-content:center}" +
      ".vfail .rc{width:78%;max-width:340px;background:var(--paper);border-radius:16px;padding:18px;color:var(--ink)}" +
      ".vfail .vfmsg{font-size:13px;line-height:1.6;color:var(--soft);margin-bottom:14px;word-break:break-word;white-space:pre-line}" +
      ".vfail .vfbtns{display:flex;gap:8px}" +
      ".vfail button{flex:1;padding:9px 0;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px}" +
      ".vfail button[data-v=x]{border-color:var(--line);color:var(--soft)}" +
      ".ttsms.ok{color:#4a7a4a}.ttsms.bad{color:var(--accent)}" +
      ".toast{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);background:rgba(58,52,45,.92);color:#faf7f2;font-size:13px;padding:8px 16px;border-radius:20px;z-index:300;opacity:0;transition:opacity .25s}" +
      ".toast.in{opacity:1}" +
      ".selchk{position:absolute;left:-2px;top:50%;transform:translateY(-50%);width:18px;height:18px;border-radius:50%;border:1.5px solid var(--line);background:var(--paper);z-index:5;box-sizing:border-box;display:none}" +
      "#cl.selmode .mrow{position:relative;padding-left:26px}" +
      "#cl.selmode .selchk{display:block}" +
      ".mrow.sel .selchk{background:var(--accent);border-color:var(--accent)}" +
      ".mrow.sel .selchk:after{content:\"\";position:absolute;left:5px;top:3px;width:5px;height:9px;border:2px solid #fff;border-top:0;border-left:0;transform:rotate(45deg)}" +
      "#selbar{position:fixed;left:0;right:0;bottom:0;z-index:150;display:none;gap:6px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:var(--paper);border-top:1px solid var(--line)}" +
      "#selbar.on{display:flex}" +
      "#selbar button{flex:1;padding:10px 0;border:1px solid var(--line);border-radius:8px;font-size:13px;color:var(--ink);background:var(--paper2)}" +
      "#selbar button#sbDel{color:var(--accent);border-color:var(--accent)}" +
      ".sfxrow{display:flex;align-items:center;gap:12px;padding:6px 0}" +
      ".sw{position:relative;width:48px;height:28px;flex:none}" +
      ".sw input{position:absolute;opacity:0;width:100%;height:100%;margin:0;border:0;cursor:pointer}" +
      ".sw .swk{position:absolute;left:0;right:0;top:0;bottom:0;background:var(--line);border-radius:14px;transition:background .18s}" +
      ".sw .swk::after{content:'';position:absolute;top:2px;left:2px;width:24px;height:24px;border-radius:50%;background:#fff;transition:left .18s;box-shadow:0 1px 3px rgba(0,0,0,.25)}" +
      ".sw input:checked+.swk{background:var(--accent)}" +
      ".sw input:checked+.swk::after{left:22px}" +
      ".spk{width:36px;height:36px;border:1px solid var(--line);border-radius:50%;background:var(--paper2);color:var(--soft);display:flex;align-items:center;justify-content:center;padding:0;flex:none}" +
      ".bgbt button{padding:7px 12px;font-size:13px;border:1px solid var(--line);border-radius:8px;color:var(--soft)}" +
      ".sec{border-bottom:1px solid var(--line)}" +
      ".sech{display:flex;align-items:center;justify-content:space-between;padding:15px 20px;color:var(--accent);font-size:13.5px;letter-spacing:.06em;cursor:pointer}" +
      ".sech .chev{font-style:normal;font-size:11px;color:var(--soft);transition:transform .2s}" +
      ".sec.closed .chev{transform:rotate(-90deg)}" +
      ".sec.closed .secb{display:none}" +
      ".secb{padding:0 20px 14px}" +
      ".secb .ttsline{display:flex;align-items:center;gap:12px;margin:0 0 16px}" +
      ".secb .ttsline.lab{display:block;margin:0 0 8px}" +
      ".secb .ttsline>label{flex:0 0 96px;font-size:13px;color:var(--soft);margin:0}" +
      ".secb .ttsline.lab>label{flex:none}" +
      ".secb .ttsline>input[type=text],.secb .ttsline>input[type=password],.secb .ttsline>select{flex:1;min-width:0}" +
      ".secb .ttsline>input[type=number]{flex:0 0 84px}" +
      ".secb .ttsline>select{flex:0 1 190px;max-width:60%;margin-left:auto;white-space:nowrap}" +
      ".secb .ttsline .sw{margin-left:auto;flex:none}" +
      ".ttsline>label.sw,.secb .ttsline>label.sw{width:48px;min-width:48px;height:28px;flex:0 0 48px;margin-left:auto;background:none;padding:0}" +
      ".secb .fhint{font-size:11.5px;color:var(--soft);opacity:.85;margin:-8px 0 16px;line-height:1.6}" +
      ".secb>label{display:block;font-size:13px;color:var(--soft);margin:18px 0 8px}" +
      ".secb>input,.secb>textarea{width:100%;box-sizing:border-box;margin-bottom:16px}" +
      ".secb>textarea{margin-bottom:6px}" +
      ".secb .ttsbox{background:transparent;border:0;padding:0}" +
      ".xgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:4px 0 18px}" +
      ".xgrid button{padding:11px 0;border:1px solid var(--accent);border-radius:10px;background:transparent;color:var(--accent);font-size:12.5px}" +
      ".testrow{display:flex;align-items:center;gap:12px;margin:-6px 0 16px}" +
      ".testrow button{padding:8px 18px;border:1px solid var(--accent);border-radius:10px;background:transparent;color:var(--accent);font-size:13px}" +
      ".testrow .vmsg{margin:0;font-size:12px;color:var(--soft);opacity:.85}" +
      ".cf{padding-bottom:150px}" +
      "*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}" +
      "body::before,body::after{animation:none!important}" +
      "#app::before,#app::after{animation:none!important}" +
      ".savefoot{position:fixed;left:0;right:0;bottom:0;z-index:90;background:var(--paper);border-top:1px solid var(--line);padding:10px 20px calc(10px + env(safe-area-inset-bottom));box-shadow:0 -6px 18px rgba(0,0,0,.05)}" +
      ".savefoot .sm{text-align:center;margin-top:4px}" +
      ".cf .sm{font-size:12px;color:var(--soft);text-align:center;min-height:1em;margin-top:10px;letter-spacing:.04em}" +
      /* ===== 思考链胶囊（.tc- 专属前缀，只用主题变量） ===== */
      ".tc-wrap{display:block;margin:0 0 6px;font-style:normal}" +
      ".tc-cap{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border-radius:999px;box-sizing:border-box;max-width:100%;white-space:nowrap;font-family:inherit;font-size:.8em;line-height:1;letter-spacing:.02em;background:color-mix(in srgb,var(--accent)15%,transparent);border:1px solid color-mix(in srgb,var(--accent)30%,transparent);color:color-mix(in srgb,var(--accent)76%,var(--ink));transition:background .18s,border-color .18s}" +
      ".tc-cap:active{background:color-mix(in srgb,var(--accent)24%,transparent)}" +
      ".tc-ico{display:inline-flex;align-items:center;justify-content:center;width:10px;flex:none;opacity:.9;font-size:10px;line-height:1}" +
      ".tc-arr{display:inline-block;font-size:10px;opacity:.65;transition:transform .18s}" +
      ".tc-wrap.tc-open .tc-arr{transform:rotate(180deg)}" +
      ".tc-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:currentColor;animation:tcpl 1.1s ease-in-out infinite}" +
      "@keyframes tcpl{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}" +
      ".tc-pan{display:grid;grid-template-rows:0fr;opacity:0;margin-top:0;contain:content;transition:grid-template-rows .18s ease,opacity .18s ease,margin-top .18s ease}" +
      ".tc-wrap.tc-open .tc-pan{grid-template-rows:1fr;opacity:1;margin-top:6px}" +
      ".tc-clip{overflow:hidden;min-height:0}" +
      ".tc-body{max-height:40vh;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;box-sizing:border-box;border-radius:16px;padding:10px 12px;font-size:.85em;line-height:1.6;white-space:pre-wrap;word-break:break-word;background:color-mix(in srgb,var(--accent)7%,var(--paper));border:1px solid color-mix(in srgb,var(--accent)16%,transparent);color:color-mix(in srgb,var(--ink)60%,var(--paper));contain:content}" +
      ".tc-tok{margin-top:6px;font-size:.72em;opacity:.55;letter-spacing:.02em}" +
      ".tc-empty{opacity:.5}";
    s.textContent +=
      ".ci{display:flex;gap:8px;align-items:center;padding:8px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--line);position:relative}" +
      ".ci button{border:0!important;background:transparent!important;border-radius:0!important;width:44px!important;height:44px!important;padding:0!important;display:flex;align-items:center;justify-content:center;color:var(--accent);font-size:12px;flex:none}" +
      ".ci button:active{transform:scale(.94);background:transparent!important;color:var(--accent)!important}" +
      ".ci #mc svg,.ci #ce svg,.ci #cp svg{width:24px;height:24px;display:block}" +
      ".ci textarea{flex:1;min-width:0;max-height:120px;resize:none;font:inherit;font-size:15px;color:var(--ink);background:transparent;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px;outline:none}" +
      ".ci textarea:focus{border-bottom-color:var(--accent)}" +
      ".ci #cb{flex:none;width:auto!important;min-width:64px;height:34px!important;padding:0 16px!important;border-radius:17px!important;background:var(--accent)!important;color:#fff!important;font-size:14px;letter-spacing:.02em}" +
      ".ci #cb.hide{display:none!important}" +
      ".ci #cp.hide{display:none!important}" +
      ".ci #rbtn{display:none;flex:1;height:44px;align-items:center;justify-content:center;border-radius:10px;background:var(--paper2);color:var(--ink);font-size:14px;letter-spacing:.06em;user-select:none;touch-action:none}" +
      ".ci.recmode textarea,.ci.recmode #cb,.ci.recmode #ce,.ci.recmode #cp{display:none!important}" +
      ".ci.recmode #rbtn{display:flex}" +
      ".cbar #ss,.cbar #cs{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;background:transparent;color:var(--accent)}" +
      ".cbar #ss svg,.cbar #cs svg{width:24px;height:24px;display:block}" +
      ".cards{margin-top:6px;max-width:100%}" +
      ".mcard{border:1px solid var(--line);border-radius:10px;background:var(--paper);max-width:100%;box-sizing:border-box;overflow:hidden;transition:background .2s ease,border-color .2s ease}" +
      ".mcard.mu{padding:10px 12px}" +
      ".mcard.on{border-color:var(--accent)}" +
      ".cdrow{display:flex;gap:10px;align-items:center}" +
      ".cdimg{width:52px;height:52px;border-radius:6px;object-fit:cover;flex:none;background:var(--line)}" +
      ".cdb{flex:1;min-width:0}" +
      ".cdt{font-size:14px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".cds{font-size:11px;color:var(--soft);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".cdprog{height:1px;background:var(--line);margin-top:8px;overflow:hidden}" +
      ".cdprog i{display:block;height:1px;width:0;background:var(--accent);transition:width .3s linear}" +
      ".cdfoot{display:flex;justify-content:flex-end;margin-top:7px}" +
      ".cdgo{flex:none;border:1px solid var(--accent);color:var(--accent);background:none;border-radius:20px;height:24px;padding:0 12px;font-size:11px;line-height:1}" +
      ".vdwrap{width:100%;padding-top:56.25%;position:relative;background:var(--line);overflow:hidden}" +
      ".vdcov{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;display:block}" +
      ".vdt{padding:10px 12px 0;font-size:14px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}" +
      ".vdf{display:flex;align-items:center;gap:8px;padding:8px 12px 11px}" +
      ".vds{flex:1;min-width:0;font-size:11px;color:var(--soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".cdgo2{flex:none;border:1px solid var(--accent);color:var(--accent);background:none;border-radius:20px;height:24px;padding:0 12px;font-size:11px;line-height:1}" +
      ".hubbar{max-height:0;opacity:0;overflow:hidden;background:var(--paper2);border-bottom:1px solid transparent;transition:max-height .22s ease,opacity .22s ease,border-color .22s ease}" +
      ".hubbar.on{max-height:24px;opacity:1;border-bottom-color:var(--line)}" +
      ".hubin{height:24px;display:flex;align-items:center;gap:6px;padding:0 12px;font-size:11px;color:var(--soft)}" +
      ".hubtxt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".hubx{flex:none;background:none;border:0;color:var(--soft);font-size:13px;padding:0 2px;line-height:1}" +
      ".pptitle{grid-column:1/-1;font-size:10px;color:var(--soft);letter-spacing:.06em;margin:2px 0 -2px 2px;text-align:left}" +
      ".pp.set .ppi{background:transparent;border:1px solid var(--line)}" +
      ".accwrap{position:fixed;left:0;top:0;right:0;bottom:0;z-index:700;background:var(--paper);display:flex;flex-direction:column;box-sizing:border-box;padding-top:env(safe-area-inset-top)}" +
      ".acch{height:48px;display:flex;align-items:center;gap:10px;padding:0 14px;border-bottom:1px solid var(--line);background:var(--paper);flex:none}" +
      ".acch button{background:none;border:0;color:var(--ink);font-size:17px;line-height:1;padding:2px 4px}" +
      ".acch span{font-size:14px}" +
      ".acclist{flex:1;overflow-y:auto}" +
      ".accrow{display:flex;align-items:center;gap:9px;padding:14px 16px;border-bottom:1px solid var(--line)}" +
      ".accn{font-size:15px;flex:none}" +
      ".accsp{flex:1}" +
      ".accdot{width:8px;height:8px;border-radius:50%;border:1px solid var(--line);flex:none;box-sizing:border-box}" +
      ".accdot.on{background:var(--accent);border-color:var(--accent)}" +
      ".accs{font-size:11px;color:var(--soft);flex:none}" +
      ".accb{flex:none;height:28px;padding:0 14px;border-radius:20px;border:1px solid var(--accent);color:var(--accent);background:none;font-size:12px}" +
      ".accb.quit{border:0;color:var(--soft);padding:0 4px}" +
      ".qrw{position:fixed;left:0;top:0;right:0;bottom:0;z-index:800;background:rgba(20,16,12,.38);display:flex;align-items:center;justify-content:center;padding:24px}" +
      ".qrcard{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:20px 18px;width:100%;max-width:300px;text-align:center;box-sizing:border-box}" +
      ".qrt{font-size:13px;color:var(--ink);margin-bottom:14px;line-height:1.5}" +
      ".qrimg{width:196px;height:196px;background:#fff;border-radius:10px;display:block;margin:0 auto;padding:6px;box-sizing:border-box}" +
      ".qrs{font-size:12px;color:var(--soft);margin-top:12px;min-height:18px}" +
      ".qrx{margin-top:14px;height:30px;padding:0 20px;border-radius:20px;border:1px solid var(--line);background:none;color:var(--soft);font-size:12px}" +
      ".qrdbg{font-size:10px;color:var(--soft);margin-top:8px;line-height:1.4;word-break:break-all;max-height:64px;overflow:hidden;opacity:.8}" +
      ".accfoot{margin-top:2px;padding:14px 16px;font-size:12px;color:var(--soft);line-height:1.6;border-top:1px solid var(--line)}" +
      ".pluspanel{max-height:0;overflow:hidden;background:var(--paper);transition:max-height .24s ease}" +
      ".pluspanel.on{max-height:40vh;overflow-y:auto;padding:16px 12px 10px;border-top:1px solid var(--line)}" +
      ".ppgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px 8px}" +
      ".pp{display:flex;flex-direction:column;align-items:center;gap:6px;background:transparent;border:0;color:var(--ink);font-size:12px;padding:4px 0;letter-spacing:.04em}" +
      ".ppi{width:48px;height:48px;border-radius:14px;background:var(--paper2);display:flex;align-items:center;justify-content:center;color:var(--accent)}" +
      ".ppi svg{width:24px;height:24px;display:block}" +
      ".pp:active .ppi{background:var(--line)}";
    s.textContent += PAPER_CSS + VINYL_CSS + SOFT_CSS + TICKET_CSS + FIX_CSS + ANIM_CSS;
    document.head.appendChild(s);
  }

  /* 中性默认头像：内置 SVG，发布包里不含任何图片文件 */
  var AVA_DEF = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
    '<rect width="96" height="96" fill="#ece4d8"/>' +
    '<circle cx="48" cy="37" r="16" fill="#c6b9a4"/>' +
    '<path d="M14 90c5-19 17-28 34-28s29 9 34 28z" fill="#c6b9a4"/></svg>');
  function ava(who) {
    var v = who === "me" ? SET.avatarMe : SET.avatarHe;
    return v || AVA_DEF;
  }
  /* 聊天里显示/称呼取昵称；昵称空则退回名字 */
  function dispMe() { return (SET.nick || "").trim() || (SET.nameMe || "").trim() || "我"; }
  function dispHe() { return (SET.nameEn || "").trim() || (SET.nameHe || "").trim() || "对方"; }
  /* {{用户}} / {{角色}} 占位符 */
  function tpl(str) {
    return String(str == null ? "" : str)
      .split("{{用户}}").join(dispMe())
      .split("{{角色}}").join(dispHe());
  }
  /* 去掉 [语音] 这类内部标记 */
  function noTag(str) {
    return String(str == null ? "" : str)
      .replace(/\[语音\]/g, "")
      .replace(/^\s+/, "");
  }
  function pickAvatar(who, done) {
    var AVN = null;
    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AvatarIo) {
        AVN = window.Capacitor.Plugins.AvatarIo;
      }
    } catch (eA) {}
    function finish(dataUrl) {
      var img = new Image();
      img.onload = function () {
        var s0 = Math.min(img.width, img.height);
        var c = document.createElement("canvas");
        c.width = 256; c.height = 256;
        var g = c.getContext("2d");
        if (!g) return;
        g.drawImage(img, (img.width - s0) / 2, (img.height - s0) / 2, s0, s0, 0, 0, 256, 256);
        var d = null;
        try { d = c.toDataURL("image/jpeg", 0.85); } catch (eT) { d = null; }
        if (!d) { alert("头像转换失败：canvas 导出为空"); return; }
        if (who === "me") SET.avatarMe = d; else SET.avatarHe = d;
        try { localStorage.removeItem(who === "me" ? "mu_av_A" : "mu_av_B"); } catch (eA2) {}
        saveSet().then(function () { if (done) done(); }, function () { if (done) done(); });
      };
      img.onerror = function () { alert("头像显示失败：图已经拿到，但页面无法解码这个格式"); };
      img.src = dataUrl;
    }
    if (AVN) {
      AVN.pick().then(function (r) {
        if (r && r.dataUrl) finish(r.dataUrl);
        else alert("选图返回是空的");
      }).catch(function (e) {
        var m = (e && e.message) ? String(e.message) : String(e);
        if (m === "cancelled") return;
        alert("换头像失败\n" + m);
      });
      return;
    }
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.style.display = "none";
    document.body.appendChild(inp);
    inp.onchange = function () {
      var f = inp.files ? inp.files[0] : null;
      if (!f) { inp.remove(); return; }
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var c = document.createElement("canvas"), s0 = Math.min(img.width, img.height);
          c.width = 256; c.height = 256;
          var g = c.getContext("2d");
          if (!g) { inp.remove(); return; }
          g.drawImage(img, (img.width - s0) / 2, (img.height - s0) / 2, s0, s0, 0, 0, 256, 256);
          var d = c.toDataURL("image/jpeg", 0.85);
          if (who === "me") SET.avatarMe = d; else SET.avatarHe = d;
          saveSet().then(function () { inp.remove(); if (done) done(); }, function () { inp.remove(); });
        };
        img.onerror = function () { inp.remove(); };
        img.src = fr.result;
      };
      fr.readAsDataURL(f);
    };
    inp.click();
  }

  /* 给记忆库的线索：最近几条的原话（去掉附件标记） */
  function tailForMemory(n) {
    var out = [], i, m, c, t;
    for (i = Math.max(0, HIST.length - (n || 4)); i < HIST.length; i++) {
      m = HIST[i];
      if (!m || m.note) continue;
      c = m.content;
      if (Array.isArray(c)) t = c.filter(function (p) { return p && p.type === "text"; }).map(function (p) { return p.text || ""; }).join(" ");
      else t = String(c == null ? "" : c);
      t = t.replace(/\[(语音|图片|表情|用户发了表情|用户发了语音)[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
      if (t) out.push(t.slice(0, 200));
    }
    return out.join(" ");
  }

  /* ---------------- 提示词：角色 + 我 + 记忆 ---------------- */
  /* 能力说明：独立成段，始终带上，不被任何功能覆盖 */
  var CAPS = [
    "【能力说明】",
    "你可以写代码、写网页、写文档。",
    "- 代码（HTML / CSS / JS / Python 等）：用 ``` 围起来，开头那行标注语言，例如 ```html",
    "- 网页：要完整 HTML 就给可直接打开的完整代码（<!doctype html> 到 </html>）；应用会把代码块渲染出来，用户可以点开预览",
    "- 文档与长文：用标题、分段、列表写清楚；表格和公式用 Markdown",
    "输出格式规则：",
    "1. 日常聊天就正常说话，不要为了显得能干硬塞代码。",
    "2. 只有用户要代码 / 网页 / 文档 时才输出相应格式，代码块必须完整闭合。",
    "3. 代码块里只放代码，解释放在代码块外面。",
    "4. 不确定的就直接说不知道，不要编。",
    "5. 一律用简体中文，不要写繁体字或日文假名。"
  ].join("\n");

  /* 身份说明：由设置字段自动生成，永远放在 system prompt 最开头 */
  function identityLine() {
    var me = (SET.nameMe || "").trim() || "我";
    var nk = (SET.nick || "").trim();
    var he = (SET.nameHe || "").trim() || "对方";
    var en = (SET.nameEn || "").trim() || "助手";
    if (!nk || nk === me) {
      return "用户的名字是" + me + "，你可以叫她" + me +
        "。你是" + he + "，英文名 " + en + "，平时可以自称 " + en + "，这是你自己的两个名字，不是用户的账号名。";
    }
    return "用户的名字是" + me + "，昵称是" + nk + "，平时称呼她为" + nk + "（也可以叫她" + me + "）。你是" + he + "，英文名 " + en +
      "，平时可以自称 " + en + "，这是你自己的两个名字，不是用户的账号名。";
  }

  function buildSystem() {
    var out = [];
    out.push(identityLine());
    /* 固定层：由字段生成，不参与检索，永远在最前面 */
    out.push("【固定记忆】以下永远成立：\n- 用户的名字是" + (SET.nameMe || "你") + (SET.nick ? "，昵称是" + SET.nick : "") + "，她是真人。\n- 我是" + (SET.nameHe || "助手") + "，英文名 " + (SET.nameEn || "助手") + "，这是我自己的两个名字。\n- 我和" + (SET.nameMe || "你") + "是彼此熟悉、亲近的两个人。");
    out.push(CAPS);
    var p = tpl((SET.persona || "").trim());
    if (p) out.push(p);
    var me = tpl((SET.personaMe || "").trim());
    if (me) out.push("【关于我】\n" + me);
    var _mcount = (window.MEMORY && MEMORY.count && MEMORY.count()) || 0;
    if (_mcount) {
      var _mb = MEMORY.promptBlock(tailForMemory(4), { he: SET.nameHe || "对方", me: SET.nameMe || "我" });
      if (_mb) out.push(tpl(_mb.replace(/^\n+/, "")));
      try { MEMORY.markPicked(); } catch (e) {}
    } else {
      var mem = (SET.memory || []).filter(function (m) { return m && m.text; });
      if (mem.length) {
        out.push("【你本来就记得的事】\n" + mem.slice(-80).map(function (m) { return "· " + tpl(m.text); }).join("\n"));
      }
    }
    var _stk = (STK || []).filter(function (x) { return x && x.name; });
    if (_stk.length) {
      var _by = {}; _stk.forEach(function (x) {
        var _g = x.group || "未分类";
        var _d = x.desc || x.tag || "";
        (_by[_g] = _by[_g] || []).push(x.name + (_d ? "（" + _d + "）" : ""));
      });
      var _list = Object.keys(_by).map(function (_g) { return _g + "：" + _by[_g].join("、"); }).join("；");
      out.push("【你可以发表情包】\n偶尔可以发一个表情包，格式为 [表情:名字]，单独占一行。只能使用以下表情：" + _list + "。不要每句话都发，大约每 3～4 句最多发一次，不要连续重复同一张。用户有时也会发表情包，格式为 [用户发了表情:名字（标签）]，请根据表情的意思自然回应，不要复述这段格式。");
    }
    out.push("【关于语音】\n你想发语音时，在这条回复的最开头写 [语音]（只写一个标记，不要解释、不要重复）；不写就是文字。用户的消息可能来自语音，格式是 [用户发了语音：内容]，请自然回应内容，不要复述这个格式。");
    var _callp = (window.CALL && CALL.promptText && CALL.promptText()) || "";
    if (_callp) out.push(_callp);
    out.push("（你叫「" + dispHe() + "」，她叫「" + dispMe() + "」。以上是你心里本来就在的东西。聊天时让它自然渗在语气和回应里，不要逐条复述，也不要提到「记忆」「设定」这类词。）");
    return out.join("\n\n");
  }

  function mount(root, opt) {
    css();
    opt = opt || {};
    var p = loaded ? Promise.resolve() : Promise.all([
      rd("chat/settings.json"),
      rd("chat/recent.json"),
      rd("chat/stk-meta.json"),
      rd("chat/stk-groups.json"),
      window.ChatBg ? ChatBg.load() : null
    ]).then(function (r) {
      var s = jp(r[0], {});
      for (var k in s) SET[k] = s[k];
      if (!SET.model || SET.model === "deepseek-chat") { SET.model = "deepseek-v4-pro"; try { saveSet(); } catch (e) {} }
      if (!Array.isArray(SET.memory)) SET.memory = [];
      SET.memory = SET.memory.filter(function (m) { return m && m.text; });
      HIST = jp(r[1], []);
      if (!Array.isArray(HIST)) HIST = [];
      var meta = jp(r[2], null);
      STKG = jp(r[3], null);
      STK = Array.isArray(meta) ? meta : [];
      var after = Promise.resolve();
      if (!Array.isArray(meta)) {
        after = rd("chat/stickers.json").then(function (os) {
          var arr = jp(os, []);
          if (!Array.isArray(arr)) arr = [];
          STK = arr;
          var map = {};
          arr.forEach(function (x, i) { if (x && x.data) map[i + "|" + (x.name || "")] = x.data; });
          var m2 = arr.map(function (x) { return { name: x.name, tag: x.tag, group: x.group, fav: x.fav, lastUse: x.lastUse }; });
          wr("chat/stk-data.json", JSON.stringify(map));
          return wr("chat/stk-meta.json", JSON.stringify(m2));
        });
      }
      return after.then(function () {
        STK.forEach(function (x) { if (typeof x.group !== "string" || !x.group) x.group = "未分类"; if (!x.fav) x.fav = false; if (typeof x.lastUse !== "number") x.lastUse = 0; });
        if (!Array.isArray(STKG) || !STKG.length) STKG = ["默认"];
        if (STKG.indexOf("未分类") < 0) STKG.push("未分类");
        STK.forEach(function (x) { if (STKG.indexOf(x.group) < 0) STKG.push(x.group); });
        loaded = true;
      });
    });
    (window.requestIdleCallback || function (f) { return setTimeout(f, 400); })(function () {
      if (window.MEMORY) MEMORY.warm().then(function () { MEMORY.migrate(SET.memory); }).catch(function () {});
    });
    p.then(function () {
      chat(root, opt);
      (window.requestIdleCallback || function (f) { return setTimeout(f, 500); })(function () {
        try { if (window.Sfx) Sfx.load(); } catch (e) {}
      });
    }, function () {
      chat(root, opt);
    });
  }


  /* ---------------- 聊天（旧版结构） ---------------- */
  function chat(root, opt) {
    var showNHist = 30, showAllHist = false;
    /* 每日睡眠整理：启动 + 回前台各试一次（内部会判 20h 间隔 / 60s 空闲） */
    try {
      if (window.MEMORY && MEMORY.sleepMaybe) {
        MEMORY.sleepMaybe();
        if (!window.__memSleepBound) {
          window.__memSleepBound = 1;
          document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "visible" && window.MEMORY) {
              try { if (MEMORY.sleepMaybe) MEMORY.sleepMaybe(); } catch (e) {}
              try { if (MEMORY.bgRun) MEMORY.bgRun(); } catch (e) {}
            }
          });
        }
      }
    } catch (e) {}
    applyTheme(); applyFont();
    var _tsk = Date.now(); window.__skT0 = _tsk;
    (window.requestIdleCallback || function (f) { return setTimeout(f, 700); })(function () {
      if (window.TTS) { try { TTS.load(); } catch (e) {} }
    });
    (window.requestIdleCallback || function (f) { return setTimeout(f, 600); })(function () {
      if (HReady) return;
      ensureHist().then(function () {
        wr("chat/recent.json", JSON.stringify(HIST.slice(-RECENT_N), function (k, v) { return k === "_vurl" ? undefined : v; }));
        try { draw(false); } catch (e) {}
      }, function () { HReady = true; });
    });
    root.innerHTML = '<div class="cbar chatbar" style="justify-content:flex-end"><h1 data-d="' + (function(){var d=new Date();return (d.getMonth()+1) + "." + (d.getDate()<10?"0":"") + d.getDate();})() + '">'+ esc(dispHe()) + '</h1><button id="mu" aria-label="播放页" style="position:absolute;left:4px;top:50%;transform:translateY(-50%);width:44px;height:44px;display:flex;align-items:center;justify-content:center;padding:0;line-height:0"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 16.4V5.4l6-1.5v9.6"/><circle cx="8.2" cy="16.9" r="2.9"/></svg></button><button id="ms" aria-label="记忆库"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="8.2"/><circle cx="9.4" cy="9.6" r="1.4" fill="currentColor" stroke="none"/><circle cx="14.8" cy="12.2" r="1.15" fill="currentColor" stroke="none"/><circle cx="10.4" cy="15.1" r="1.7" fill="currentColor" stroke="none"/></svg></button><button id="ss" aria-label="搜索"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg></button><button id="cs" aria-label="设置"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button></div>' +
      '<div class="hubbar" id="hubbar"><div class="hubin"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.6"/></svg><span class="hubtxt" id="hubtxt"></span><button class="hubx" id="hubx" type="button">×</button></div></div>' +
      '<div class="pins" id="pins"></div><div class="cl" id="cl"></div><div class="quote" id="qt"><span class="qtx" id="qtxt"></span><button id="qx" type="button">×</button></div><div class="imgs" id="imgs"></div><div class="stkpanel" id="stkpanel"><div class="stk-tabs" id="stktabs"></div><div class="stk-grid" id="stkpgrid"></div></div><div class="pluspanel" id="pluspanel"><div class="ppgrid"><div class="pptitle">我发给他</div>' +
      '<button class="pp" type="button" id="pm-photo"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.4" cy="10" r="1.6"/><path d="M21 15.6l-4.6-4.6L6.6 21"/></svg></span>相册</button>' +
      '<button class="pp" type="button" id="pm-cam"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5h3.2L8 6h8l1.8 2.5H21a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.2"/></svg></span>拍照</button>' +
      '<button class="pp" type="button" id="pm-voice"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.6 3.5h2.2l1.6 4-2 1.4a12 12 0 0 0 6.7 6.7l1.4-2 4 1.6v2.2a2.2 2.2 0 0 1-2.4 2.2A16.5 16.5 0 0 1 4.4 5.9 2.2 2.2 0 0 1 6.6 3.5z"/></svg></span>语音通话</button>' +
      '<button class="pp" type="button" id="pm-video"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6.5" width="13" height="11" rx="2.5"/><path d="M15.5 11.2l5-2.7v7l-5-2.7z"/></svg></span>视频通话</button>' +
      '<div class="pptitle">他的日常</div>' +
      '<button class="pp" type="button" id="pm-hub-song"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.6"/><circle cx="16.5" cy="16" r="2.6"/></svg></span>他在听歌</button>' +
      '<button class="pp" type="button" id="pm-hub-video"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2.5"/><path d="M8 22h8"/><path d="M11 9.5l4 2.2-4 2.2z"/></svg></span>他在刷视频</button>' +
      '<button class="pp" type="button" id="pm-hub-douyin"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4v9.5a3.8 3.8 0 1 1-3.8-3.8c.3 0 .6 0 .9.1"/><path d="M15 4c.5 2.3 2 3.8 4.3 4"/></svg></span>刷抖音</button>' +
      '<button class="pp" type="button" id="pm-skin"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13.5c0-4.1 3.1-7.3 7.2-7.3 3.2 0 5.9 1.9 6.9 4.6"/><path d="M18.1 10.8c1.4.2 2.4 1 2.4 1s-.9.9-2.4 1.1"/><path d="M11.2 13.6c1.7 0 3.1-.9 3.9-2.2.2 2.9-1.6 5.1-4.4 5.1H6.2c.9-1.7.7-3.5-1.2-5.4"/><circle cx="9.4" cy="10.6" r=".8" fill="currentColor" stroke="none"/></svg></span>小鲸鱼皮肤</button>' +
      '<button class="pp set" type="button" id="pm-account"><span class="ppi"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.4" r="3.4"/><path d="M5.5 20c.6-3.3 3.2-5.2 6.5-5.2s5.9 1.9 6.5 5.2"/><rect x="16.6" y="14.4" width="4" height="3.4" rx="1"/></svg></span>他的账号</button>' +
      '</div></div>' +
      '<div class="ci"><button id="mc" type="button" aria-label="语音"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg></button>' +
      '<textarea id="ct" rows="1" placeholder="说点什么…"></textarea>' +
      '<div id="rbtn">按住说话</div>' +
      '<button id="ce" type="button" aria-label="表情"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.8 1.3 2.1 2.1 3.5 2.1s2.7-.8 3.5-2.1"/><circle cx="9" cy="9.6" r=".7" fill="currentColor" stroke="none"/><circle cx="15" cy="9.6" r=".7" fill="currentColor" stroke="none"/></svg></button>' +
      '<button id="cp" type="button" aria-label="更多"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5.5v13M5.5 12h13"/></svg></button>' +
      '<button id="cb" class="hide">发送</button></div>';
    if (window.ChatBg) ChatBg.apply(root);
    try { ensureWard(root); } catch (e) {}
    var list = root.querySelector("#cl"), ta = root.querySelector("#ct");
    /* ===== 大图查看 ===== */
    var lb = document.createElement("div"); lb.id = "lb"; lb.innerHTML = '<img id="lbimg" alt="">'; root.appendChild(lb);
    var lbimg = lb.querySelector("#lbimg");
    var _ls = 1, _lx = 0, _ly = 0, _pinch = null, _st = null;
    function _lbApply() { lbimg.style.transform = "translate(" + _lx + "px," + _ly + "px) scale(" + _ls + ")"; }
    function openLb(src) { lbimg.src = src; _ls = 1; _lx = 0; _ly = 0; _lbApply(); lb.classList.add("on"); }
    function closeLb() { lb.classList.remove("on"); lbimg.removeAttribute("src"); }
    function _td(e) { var a = e.touches[0], b = e.touches[1]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
    lb.addEventListener("click", function (e) { if (e.target === lb) closeLb(); });
    lbimg.addEventListener("click", function (e) { e.stopPropagation(); });
    lb.addEventListener("touchstart", function (e) {
      if (e.touches.length === 2) { _pinch = { d: _td(e), s: _ls }; }
      else if (e.touches.length === 1) { _st = { x: e.touches[0].clientX, y: e.touches[0].clientY, sx: _lx, sy: _ly, t: Date.now(), moved: false }; }
    }, { passive: true });
    lb.addEventListener("touchmove", function (e) {
      if (e.touches.length === 2 && _pinch) { var nd = _td(e); _ls = Math.max(1, Math.min(4, _pinch.s * nd / (_pinch.d || 1))); _lbApply(); }
      else if (e.touches.length === 1 && _st && _ls > 1) { _lx = _st.sx + (e.touches[0].clientX - _st.x); _ly = _st.sy + (e.touches[0].clientY - _st.y); if (Math.abs(e.touches[0].clientY - _st.y) > 8) _st.moved = true; _lbApply(); }
    }, { passive: true });
    lb.addEventListener("touchend", function (e) {
      if (_pinch) { _pinch = null; if (_ls <= 1.02) { _ls = 1; _lx = 0; _ly = 0; _lbApply(); } return; }
      if (_st) { var dt = Date.now() - _st.t; var dy = e.changedTouches[0] ? (e.changedTouches[0].clientY - _st.y) : 0; if (_ls <= 1 && dy > 90) { closeLb(); } else if (_ls <= 1 && !_st.moved && dt < 300) { closeLb(); } _st = null; }
    }, { passive: true });
    list.addEventListener("click", function (e) {
      if (SELMODE) { var row = e.target.closest ? e.target.closest(".mrow") : null; if (row) { var mb = row.querySelector(".mbody"); if (mb) { e.preventDefault(); e.stopPropagation(); toggleSel(+mb.getAttribute("data-i"), row); } } return; }
      var im = e.target && e.target.closest ? (e.target.closest(".mimg") || e.target.closest(".stkimg")) : null;
      if (im) { e.preventDefault(); e.stopPropagation(); openLb(im.getAttribute("src")); }
    }, true);
    /* ===== 聊天搜索 ===== */
    var sbtn = root.querySelector("#ss");
    var sbox = document.createElement("div"); sbox.id = "sbox"; sbox.innerHTML = '<div class="sbar"><input id="sq" placeholder="搜索聊天记录…" autocomplete="off"><button id="sx" type="button">取消</button></div><div id="sres" class="sres"></div>'; root.appendChild(sbox);
    var sq = sbox.querySelector("#sq"), sres = sbox.querySelector("#sres");
    function openS() { sbox.classList.add("on"); sq.value = ""; sres.innerHTML = '<div class="sr-empty">输入关键词搜索</div>'; setTimeout(function () { try { sq.focus(); } catch (e) {} }, 100); }
    function closeS() { sbox.classList.remove("on"); }
    function plainTxt(m) { var c = m.content; if (Array.isArray(c)) return c.map(function (p) { if (!p) return ""; if (p.type === "text") return p.text || ""; if (p.type === "image_url") return "[图片]"; return ""; }).filter(Boolean).join(" "); return String(c == null ? "" : c); }
    function doSearch() {
      var q = sq.value.trim();
      if (!q) { sres.innerHTML = '<div class="sr-empty">输入关键词搜索</div>'; return; }
      var ql = q.toLowerCase(), h = "", n = 0;
      HIST.forEach(function (m, i) {
        var t = plainTxt(m); var idx = t.toLowerCase().indexOf(ql); if (idx < 0) return;
        n++;
        var nm = m.role === "user" ? dispMe() : dispHe();
        var raw = t.slice(Math.max(0, idx - 18), idx + 58); if (idx > 18) raw = "…" + raw; if (idx + 58 < t.length) raw = raw + "…";
        var safe = esc(raw); var mq = esc(q); safe = safe.split(mq).join("<mark>" + mq + "</mark>");
        h += '<div class="sres-item" data-i="' + i + '"><div class="sr-nm">' + esc(nm) + '</div><div class="sr-tx">' + safe + '</div></div>';
      });
      sres.innerHTML = n ? h : '<div class="sr-empty">没有找到「' + esc(q) + '」</div>';
      [].forEach.call(sres.querySelectorAll(".sres-item"), function (it) {
        it.onclick = function () {
          var i = +it.getAttribute("data-i"); closeS();
          var el = list.querySelector('.mbody[data-i="' + i + '"]');
          if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(function () { el.classList.remove("flash"); }, 1300); }
        };
      });
    }
    var _cb0 = root.querySelector("#cb");
    if (_cb0) _cb0.addEventListener("click", function () { _cb0.classList.add("stamped"); setTimeout(function () { _cb0.classList.remove("stamped"); }, 520); });
    if (sbtn) sbtn.onclick = function () { if (sbox.classList.contains("on")) closeS(); else openS(); };
    sbox.querySelector("#sx").onclick = closeS;
    sq.addEventListener("input", doSearch);
    var quoting = null;
    function setQuote(i) {
      var m = HIST[i]; if (!m) return;
      var nm = (m.role === "user" ? dispMe() : dispHe());
      quoting = { name: nm, text: m.content };
      var qb = root.querySelector("#qt"), qx = root.querySelector("#qtxt");
      if (qb && qx) { qx.textContent = nm + "：" + m.content.replace(/\n/g, " ").slice(0, 50); qb.classList.add("on"); }
      if (ta) { try { ta.focus(); } catch (e) {} }
    }
    function clearQuote() { quoting = null; var qb = root.querySelector("#qt"); if (qb) qb.classList.remove("on"); }
    var qxb0 = root.querySelector("#qx"); if (qxb0) qxb0.onclick = clearQuote;
    var pendingImgs = [];
    var AVN = null;
    try { if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AvatarIo) AVN = window.Capacitor.Plugins.AvatarIo; } catch (eAV) {}
    var fileInput = document.createElement("input");
    fileInput.type = "file"; fileInput.accept = "image/*"; fileInput.style.display = "none";
    root.appendChild(fileInput);
    function renderImgs() {
      var box = root.querySelector("#imgs"); if (!box) return;
      if (!pendingImgs.length) { box.classList.remove("on"); box.innerHTML = ""; if (window.__refreshSend) window.__refreshSend(); return; }
      box.classList.add("on");
      box.innerHTML = pendingImgs.map(function (u, k) { return '<div class="thumb"><img src="' + u + '"><span class="rm" data-k="' + k + '">×</span></div>'; }).join("");
      [].forEach.call(box.querySelectorAll(".rm"), function (x) { x.onclick = function () { pendingImgs.splice(+x.getAttribute("data-k"), 1); renderImgs(); }; });
      if (window.__refreshSend) window.__refreshSend();
    }
    function compressImage(file, cb) {
      var done = false;
      function fin(u) { if (done) return; done = true; cb(u || null); }
      if (!file) return fin(null);
      if (file.size > 48 * 1024 * 1024) { fin("big"); return; }
      var timer = setTimeout(function () { fin(null); }, 25000);

      function draw(bm) {
        try {
          var w = bm.width || bm.naturalWidth, h = bm.height || bm.naturalHeight;
          var mw = 820, mh = 1100;
          var sc = Math.min(1, mw / w, mh / h);
          var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
          var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
          cv.getContext("2d").drawImage(bm, 0, 0, cw, ch);
          var u = cv.toDataURL("image/jpeg", 0.68);
          cv.width = cv.height = 0;
          if (bm.close) bm.close();
          clearTimeout(timer); fin(u);
        } catch (e) {
          if (bm && bm.close) { try { bm.close(); } catch (e2) {} }
          clearTimeout(timer); fin(null);
        }
      }

      /* 首选：让浏览器直接把图解码到 820 宽，避免全尺寸位图占内存 */
      if (window.createImageBitmap) {
        try {
          createImageBitmap(file, { resizeWidth: 820, resizeQuality: "medium" }).then(function (bm) {
            if (bm) draw(bm); else fallback();
          }, function () { fallback(); });
          return;
        } catch (e) {}
      }
      fallback();

      function fallback() {
        var fr = new FileReader();
        fr.onerror = function () { clearTimeout(timer); fin(null); };
        fr.onload = function () {
          var im = new Image();
          im.onerror = function () { clearTimeout(timer); fin(null); };
          im.onload = function () {
            draw(im);
            try { im.src = ""; } catch (e) {}
          };
          im.src = fr.result;
        };
        fr.readAsDataURL(file);
      }
    }
    var imgBusy = false;
    function addPendingImg(u) {
      if (!u) { toast("这张图读不出来，换一张试试"); return; }
      if (pendingImgs.length >= 4) { toast("一次最多 4 张"); return; }
      pendingImgs.push(u); renderImgs();
      if (window.__refreshSend) window.__refreshSend();
    }
    function nativePickPhoto() {
      if (!AVN || typeof AVN.pickPhoto !== "function") { fileInput.click(); return; }
      if (imgBusy) { toast("上一张还在处理"); return; }
      if (pendingImgs.length >= 4) { toast("一次最多 4 张"); return; }
      imgBusy = true; toast("正在处理图片…");
      AVN.pickPhoto().then(function (r) {
        imgBusy = false;
        if (!r || !r.dataUrl) { toast("选图返回是空的"); return; }
        addPendingImg(r.dataUrl);
      }, function (e) {
        imgBusy = false;
        var m = (e && e.message) ? String(e.message) : String(e);
        if (m === "cancelled") return;
        toast("原生选图失败，改用文件选择");
        fileInput.click();
      });
    }
    fileInput.onchange = function () {
      var f = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!f) return;
      if (imgBusy) { toast("上一张还在处理"); return; }
      if (pendingImgs.length >= 4) { toast("一次最多 4 张"); return; }
      imgBusy = true;
      compressImage(f, function (u) {
        imgBusy = false;
        if (u === "big") { toast("这张太大（>48MB），先在相册里裁一下"); return; }
        addPendingImg(u);
      });
    };
    var cpBtn = root.querySelector("#cp"); var _pm = root.querySelector("#pluspanel");
    function openPlus() { closePanel(); if (_pm) _pm.classList.add("on"); }
    function closePlus() { if (_pm) _pm.classList.remove("on"); }
    if (cpBtn) cpBtn.onclick = function () {
      if (_pm && _pm.classList.contains("on")) closePlus(); else openPlus();
    };
    var _pmPhoto = root.querySelector("#pm-photo"); if (_pmPhoto) _pmPhoto.onclick = function () { closePlus(); nativePickPhoto(); };
    var _pmVoice = root.querySelector("#pm-voice");
    if (_pmVoice) _pmVoice.onclick = function () { closePlus(); if (window.CALL) CALL.openVoice(); };
    var _pmVideo = root.querySelector("#pm-video");
    if (_pmVideo) _pmVideo.onclick = function () { closePlus(); if (window.CALL) CALL.openVideo(); };
    var _pmSong = root.querySelector("#pm-hub-song");
    if (_pmSong) _pmSong.onclick = function () { closePlus(); hubMusic(); };
    var _pmVid = root.querySelector("#pm-hub-video");
    if (_pmVid) _pmVid.onclick = function () { closePlus(); hubVideo(); };
    var _pmDy = root.querySelector("#pm-hub-douyin");
    if (_pmDy) _pmDy.onclick = function () { closePlus(); hubDouyin(); };
    var _pmSkin = root.querySelector("#pm-skin");
    if (_pmSkin) _pmSkin.onclick = function () { closePlus(); openWsk(); };
    /* ---------- 小鲸鱼皮肤选择 ---------- */
    var OUTFITS = [
      { k: "", n: "原样" },
      { k: "bow", n: "蝴蝶结" },
      { k: "crown", n: "皇冠" },
      { k: "shades", n: "墨镜" },
      { k: "flower", n: "小花" }
    ];
    var wskEl = null;
    function buildWsk() {
      if (wskEl) return wskEl;
      var st = document.createElement("style");
      st.textContent =
        "#wsk{position:fixed;inset:0;background:rgba(40,34,30,.34);display:none;align-items:center;justify-content:center;z-index:99999}" +
        "#wsk.on{display:flex}" +
        "#wsk .wskbox{background:#fff;border-radius:20px;padding:16px 14px 12px;width:min(86vw,352px);box-shadow:0 12px 40px rgba(0,0,0,.22)}" +
        "#wsk .wskt{font-size:14px;font-weight:600;text-align:center;margin-bottom:12px;color:#3a322c}" +
        "#wsk .wskrow{display:flex;flex-wrap:wrap;gap:9px;justify-content:center}" +
        "#wsk .wskbtn{border:1.5px solid #e6e1da;background:#fbfaf7;border-radius:15px;padding:8px 4px;width:74px;font-size:11px;color:#6d6259;font-family:inherit}" +
        "#wsk .wskbtn.on{border-color:#ff9bbb;background:#fff1f6;color:#dd5a8e}" +
        "#wsk .wskit{position:relative;display:block;width:54px;height:54px;margin:0 auto 3px}" +
        "#wsk .wskit img{position:absolute;left:0;top:0;width:54px;height:54px;image-rendering:pixelated}" +
        "#wsk .wskdone{display:block;margin:14px auto 0;border:0;background:#f2efeb;border-radius:999px;padding:8px 26px;font-size:13px;color:#6d6259;font-family:inherit}";
      document.head.appendChild(st);
      var d = document.createElement("div");
      d.id = "wsk";
      d.innerHTML = '<div class="wskbox"><div class="wskt">小鲸鱼皮肤</div><div class="wskrow" id="wskrow"></div><button class="wskdone" type="button" id="wskdone">好了</button></div>';
      root.appendChild(d);
      d.onclick = function (e) { if (e.target === d) closeWsk(); };
      d.querySelector("#wskdone").onclick = function () { closeWsk(); };
      wskEl = d;
      return d;
    }
    function renderWsk() {
      var box = buildWsk().querySelector("#wskrow");
      var cur = "";
      try { cur = localStorage.getItem("chat/curoutfit") || ""; } catch (e) {}
      box.innerHTML = OUTFITS.map(function (o) {
        var ov = o.k ? '<img src="assets/outfit_' + o.k + '.png" alt="">' : "";
        return '<button class="wskbtn' + (o.k === cur ? " on" : "") + '" type="button" data-o="' + o.k + '"><span class="wskit"><img src="assets/whale0.png" alt="">' + ov + '</span>' + o.n + '</button>';
      }).join("");
      Array.prototype.forEach.call(box.querySelectorAll(".wskbtn"), function (b) {
        b.onclick = function () {
          var k = b.getAttribute("data-o") || "";
          try { localStorage.setItem("chat/curoutfit", k); } catch (e) {}
          Array.prototype.forEach.call(box.querySelectorAll(".wskbtn"), function (x) { x.classList.remove("on"); });
          b.classList.add("on");
          var nm = "原样";
          OUTFITS.forEach(function (o) { if (o.k === k) nm = o.n; });
          toast(k ? "换上「" + nm + "」了" : "变回原样了");
        };
      });
    }
    function openWsk() { renderWsk(); buildWsk().classList.add("on"); }
    function closeWsk() { if (wskEl) wskEl.classList.remove("on"); }
    var _pmAcc = root.querySelector("#pm-account");
    if (_pmAcc) _pmAcc.onclick = function () { closePlus(); openAcc(); };
    var _pmCam = root.querySelector("#pm-cam"); if (_pmCam) _pmCam.onclick = function () { closePlus(); try { fileInput.setAttribute("capture", "environment"); } catch (e) {} fileInput.click(); setTimeout(function () { try { fileInput.removeAttribute("capture"); } catch (e) {} }, 600); };
    var _cbBtn = root.querySelector("#cb");
    function refreshSend() {
      if (!_cbBtn) return;
      var has = (ta.value.trim().length > 0) || (pendingImgs && pendingImgs.length > 0);
      _cbBtn.classList.toggle("hide", !has);
      if (cpBtn) cpBtn.classList.toggle("hide", !!has);
    }
    window.__refreshSend = refreshSend;
    ta.addEventListener("input", refreshSend);
    refreshSend();
    var CUR_TAB = "最近";
    function drawTabs() {
      var bar = root.querySelector("#stktabs"); if (!bar) return;
      var names = ["最近", "收藏"].concat(STKG), seen = {}, arr = [];
      names.forEach(function (t) { if (t && !seen[t]) { seen[t] = 1; arr.push(t); } });
      var h = arr.map(function (t) { return '<button class="stk-tab' + (t === CUR_TAB ? " on" : "") + '" data-tab="' + esc(t) + '" type="button">' + esc(t) + '</button>'; }).join("");
      h += '<button class="stk-tab" id="stkdesc" type="button">🏷</button>';
      h += '<button class="stk-tab stk-tabad" id="stktabad" type="button">＋</button>';
      bar.innerHTML = h;
      [].forEach.call(bar.querySelectorAll("[data-tab]"), function (b) {
        var nm = b.getAttribute("data-tab"), tt = null;
        b.onclick = function () { CUR_TAB = nm; drawTabs(); drawPanel(); };
        b.addEventListener("touchstart", function () { tt = setTimeout(function () { tt = null; editTab(nm); }, 550); }, { passive: true });
        b.addEventListener("touchend", function () { if (tt) clearTimeout(tt); }, { passive: true });
        b.addEventListener("touchmove", function () { if (tt) clearTimeout(tt); }, { passive: true });
        b.addEventListener("contextmenu", function (e) { e.preventDefault(); editTab(nm); });
      });
      var ad = bar.querySelector("#stktabad"); if (ad) ad.onclick = addTab;
      var sd = bar.querySelector("#stkdesc"); if (sd) sd.onclick = function () { genStkDesc(); };
    }
    function panelList() {
      var arr;
      if (CUR_TAB === "最近") arr = STK.map(function (x, k) { return { x: x, k: k }; }).filter(function (o) { return o.x.lastUse > 0; }).sort(function (a, b) { return b.x.lastUse - a.x.lastUse; }).slice(0, 24);
      else if (CUR_TAB === "收藏") arr = STK.map(function (x, k) { return { x: x, k: k }; }).filter(function (o) { return o.x.fav; });
      else arr = STK.map(function (x, k) { return { x: x, k: k }; }).filter(function (o) { return (o.x.group || "未分类") === CUR_TAB; });
      return arr;
    }
    function drawPanel() {
      var grid = root.querySelector("#stkpgrid"); if (!grid) return;
      drawTabs();
      var list = panelList();
      var h = '<div class="stk-cell stk-add" id="stkpadd"><span>＋</span></div>';
      list.forEach(function (o) { var st = o.x; h += '<div class="stk-cell" data-sk="' + o.k + '"><img src="' + st.data + '" alt=""><span class="stk-nm">' + esc(st.name || "") + '</span></div>'; });
      if (!list.length) h += '<div class="stk-empty">' + (CUR_TAB === "最近" ? "还没有用过的表情" : CUR_TAB === "收藏" ? "还没有收藏的表情（长按表情可收藏）" : "这个分组还没有表情") + '</div>';
      grid.innerHTML = h;
      var ab = grid.querySelector("#stkpadd"); if (ab) ab.onclick = function () { uploadPanel(); };
      [].forEach.call(grid.querySelectorAll("[data-sk]"), function (cell) {
        var k = +cell.getAttribute("data-sk"), moved = false, long = false, timer = null;
        cell.addEventListener("touchstart", function () { moved = false; long = false; timer = setTimeout(function () { long = true; editPanel(k); }, 500); }, { passive: true });
        cell.addEventListener("touchmove", function () { moved = true; clearTimeout(timer); }, { passive: true });
        cell.addEventListener("touchend", function () { clearTimeout(timer); if (!moved && !long) sendStk(STK[k]); }, { passive: true });
        cell.addEventListener("click", function () { if ("ontouchstart" in window) return; sendStk(STK[k]); });
        cell.addEventListener("contextmenu", function (e) { e.preventDefault(); editPanel(k); });
      });
    }
    function editTab(name) {
      if (name === "最近" || name === "收藏") return;
      var nm = prompt("分组名（清空=删除该分组，表情移入未分类）", name);
      if (nm === null) return;
      nm = nm.trim();
      if (!nm) {
        if (!confirm("删除分组「" + name + "」？其中的表情会移到未分类")) return;
        STK.forEach(function (x) { if ((x.group || "未分类") === name) x.group = "未分类"; });
        var i = STKG.indexOf(name); if (i >= 0) STKG.splice(i, 1);
        if (CUR_TAB === name) CUR_TAB = "未分类";
        saveStk(); saveSTKG(); drawTabs(); drawPanel(); return;
      }
      if (nm === name) return;
      if (STKG.indexOf(nm) >= 0) { alert("分组「" + nm + "」已存在"); return; }
      STK.forEach(function (x) { if ((x.group || "未分类") === name) x.group = nm; });
      var j = STKG.indexOf(name); if (j >= 0) STKG[j] = nm; else STKG.push(nm);
      if (CUR_TAB === name) CUR_TAB = nm;
      saveStk(); saveSTKG(); drawTabs(); drawPanel();
    }
    function addTab() {
      var nm = prompt("新分组名", "");
      if (nm === null) return; nm = nm.trim(); if (!nm) return;
      if (STKG.indexOf(nm) < 0) { STKG.push(nm); saveSTKG(); }
      CUR_TAB = nm; drawTabs(); drawPanel();
    }
    function uploadPanel() {
      var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.multiple = true;
      inp.onchange = function () {
        var files = [].slice.call(inp.files || []), i = 0, bad = [];
        function next() {
          if (i >= files.length) {
            drawPanel();
            if (bad.length) alert("这 " + bad.length + " 张没加进来：\n" + bad.join("\n") + "\n\n（格式不被系统支持，试着先转成 PNG/JPG）");
            return;
          }
          if (STK.length >= 300) { alert("表情包最多 300 张，先删一些吧"); return; }
          var f = files[i++];
          var isGif = /gif/i.test(f.type || f.name || "");
          function handle(u) {
            if (!u) { bad.push((f.name || "未命名") + "（读不出来）"); next(); return; }
            var nm = prompt("给这张表情起个名字（如：无语猫）", (f.name || "").replace(/\.[a-z0-9]+$/i, "").slice(0, 20));
            if (nm === null || !nm.trim()) { bad.push((f.name || "未命名") + "（没填名字）"); next(); return; }
            var tg = prompt("情绪标签（如：无语/嫌弃）", "");
            var defG = (STKG.indexOf(CUR_TAB) >= 0) ? CUR_TAB : "未分类";
            var gp = prompt("放到哪个分组？（现有：" + STKG.join("、") + "）", defG);
            if (gp === null) { bad.push((f.name || "未命名") + "（取消了）"); next(); return; }
            gp = gp.trim() || "未分类";
            if (STKG.indexOf(gp) < 0) { STKG.push(gp); saveSTKG(); }
            STK.push({ name: nm.trim(), tag: (tg || "").trim(), group: gp, fav: false, lastUse: 0, data: u });
            saveStk();
            next();
          }
          if (isGif) { try { toast("动图原样保存…"); } catch (e) {} readRaw(f, handle); }
          else compressImg(f, 480, handle);
        }
        next();
      };
      inp.click();
    }
    function editPanel(k) {
      var st = STK[k]; if (!st) return;
      var act = prompt("编辑「" + (st.name || "") + "」\n1 改名\n2 改标签\n3 移到分组\n4 " + (st.fav ? "取消收藏" : "收藏") + "\n5 删除\n输入数字：", "1");
      if (act === null) return;
      act = act.trim();
      if (act === "1") { var nm = prompt("新名字", st.name || ""); if (nm === null) return; nm = nm.trim(); if (!nm) return; st.name = nm; }
      else if (act === "2") { var tg = prompt("新标签", st.tag || ""); if (tg === null) return; st.tag = tg.trim(); }
      else if (act === "3") { var gp = prompt("移到哪个分组？（现有：" + STKG.join("、") + "，也可填新名字）", st.group || "未分类"); if (gp === null) return; gp = gp.trim() || "未分类"; st.group = gp; if (STKG.indexOf(gp) < 0) { STKG.push(gp); saveSTKG(); } }
      else if (act === "4") { st.fav = !st.fav; }
      else if (act === "5") { if (!confirm("删除表情「" + (st.name || "") + "」？")) return; STK.splice(k, 1); }
      else return;
      saveStk(); drawTabs(); drawPanel();
    }
    function sendStk(st) {
      if (!st || busy) return;
      st.lastUse = Date.now(); saveStk();
      var marker = "[用户发了表情:" + st.name + (st.tag ? "（" + st.tag + "）" : "") + "]";
      HIST.push({ role: "user", content: marker, t: Date.now() });
      if (window.Sfx) Sfx.send();
      saveHist();
      closePanel();
      if (SET.apiKey) ask(); else { ERR = "还没有填 API Key，点右上角设置。"; draw(); }
    }
    function openPanel() {
      var p0 = root.querySelector("#stkpanel"); if (p0) p0.classList.add("on");
      loadStkData().then(function () { try { drawPanel(); } catch (e) {} });
    }
    function closePanel() { var p = root.querySelector("#stkpanel"); if (p) p.classList.remove("on"); }
    var ceBtn = root.querySelector("#ce");
    if (ceBtn) ceBtn.onclick = function () {
      var p = root.querySelector("#stkpanel");
      if (p && p.classList.contains("on")) { closePanel(); return; }
      closePlus(); openPanel();
    };
    /* ---- 按住说话 ---- */
    var ciBox = root.querySelector(".ci");
    var micBtn = root.querySelector("#mc");
    if (!micBtn) {
      micBtn = document.createElement("button");
      micBtn.id = "mc"; micBtn.type = "button"; micBtn.setAttribute("aria-label", "语音");
      micBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>';
      var _ct0 = root.querySelector("#ct");
      if (_ct0) _ct0.parentNode.insertBefore(micBtn, _ct0);
    }
    var recBtn = root.querySelector("#rbtn");
    if (!recBtn) {
      recBtn = document.createElement("div");
      recBtn.id = "rbtn"; recBtn.textContent = "按住说话";
      var _ct1 = root.querySelector("#ct");
      if (_ct1) _ct1.parentNode.insertBefore(recBtn, _ct1.nextSibling);
    }
    var recMask = document.createElement("div");
    recMask.id = "recmask";
    recMask.innerHTML = '<div class="rc"><div class="rt">0:00</div><span class="vwave" style="justify-content:center;color:var(--accent)"><i></i><i></i><i></i><i></i><i></i></span><div class="rh">松开发送 · 上滑取消</div></div>';
    /* 节点已在 HTML 中就位 */
    root.appendChild(recMask);

    var recOn = false, recStart = 0, recTimer = null, recCancel = false;
    var recStartY = 0, REC_UP_CANCEL = 80;
    var recRt = recMask.querySelector(".rt"), recRh = recMask.querySelector(".rh");
    var recX = recMask.querySelector(".rcx");
    micBtn.onclick = function () { ciBox.classList.toggle("recmode"); };
    function showMask(on) { recMask.classList.toggle("on", !!on); }
    function setCancelUI(on) {
      recMask.classList.toggle("cancel", !!on);
      if (recRh) recRh.textContent = on ? "松开手指，取消发送" : "松开发送 · 上滑取消";
    }
    /* 统一复位：状态 / 计时器 / 遮罩 / 手势基线，保证能立刻重录 */
    function resetRec() {
      recOn = false; recCancel = false; recStartY = 0;
      clearInterval(recTimer); recTimer = null;
      showMask(false); setCancelUI(false);
    }
    function startRec() {
      if (recOn) return;
      if (window.CALL && CALL.active) { toast("通话中不能录音，先挂断吧"); return; }
      if (!window.VOICE) { toast("语音模块未加载"); return; }
      recOn = true; recCancel = false; recStart = Date.now();
      if (recRt) recRt.textContent = "0:00";
      showMask(true); setCancelUI(false);
      VOICE.startRecord(function (blob) {
        var wasCancel = recCancel;
        clearInterval(recTimer); recTimer = null;
        var dur = (Date.now() - recStart) / 1000;
        if (wasCancel) { resetRec(); return; }      /* 取消：丢弃，不发送、不识别 */
        resetRec();
        if (dur < 0.6) { toast("说话太短了"); return; }
        handleVoice(blob, dur);
      }).catch(function (e) { resetRec(); toast(e.message || String(e)); });
      recTimer = setInterval(function () {
        if (recRt) recRt.textContent = fmtDur((Date.now() - recStart) / 1000);
      }, 200);
    }
    /* cancel=true：只停录丢音频；cancel=false：交给 recCancel 决定 */
    function endRec(cancel) {
      if (!recOn) { resetRec(); return; }
      if (cancel) recCancel = true;
      try { VOICE.stopRecord(); } catch (e) {}
    }
    function moveJudge(y) {
      if (!recOn || !recStartY) return;
      var want = (recStartY - y) > REC_UP_CANCEL;
      if (want !== recCancel) { recCancel = want; setCancelUI(want); }
    }
    recBtn.addEventListener("touchstart", function (e) {
      e.preventDefault();
      try { recStartY = e.touches[0].clientY; } catch (err) { recStartY = 0; }
      startRec();
    }, { passive: false });
    recBtn.addEventListener("touchmove", function (e) {
      if (!recOn) return;
      try { moveJudge(e.touches[0].clientY); } catch (err) {}
    }, { passive: true });
    recBtn.addEventListener("touchend", function (e) { e.preventDefault(); endRec(recCancel); }, { passive: false });
    recBtn.addEventListener("touchcancel", function () { endRec(true); });
    if (recX) recX.addEventListener("click", function (e) {
      e.preventDefault(); e.stopPropagation(); endRec(true);
    });
    recX && (recX.ontouchstart = function (e) { e.stopPropagation(); });
    recBtn.addEventListener("mousedown", function (e) { e.preventDefault(); recStartY = e.clientY; startRec(); });
    document.addEventListener("mousemove", function (e) { if (recOn) moveJudge(e.clientY); });
    document.addEventListener("mouseup", function () { if (recOn) endRec(recCancel); });
    /* 系统打断：来电 / 切后台 / 权限弹窗 → 按取消处理 */
    document.addEventListener("visibilitychange", function () { if (document.hidden && recOn) endRec(true); });
    window.addEventListener("blur", function () { if (recOn) endRec(true); });
    window.addEventListener("pagehide", function () { if (recOn) endRec(true); });

    function saveClip(blob) {
      return blobToDataUrl(blob).then(function (d) {
        var b64 = d.slice(d.indexOf(",") + 1);
        if (FS) { var name = "voice/clips/" + Date.now() + ".webm"; return FS.writeFile({ path: name, data: b64, directory: "DATA", encoding: "base64", recursive: true }).then(function () { return { va: name }; }); }
        return { vaudio: d };
      });
    }
    function pushVoice(blob, dur, txt) {
      return saveClip(blob).then(function (meta) {
        var m = { role: "user", content: txt ? ("[用户发了语音：" + txt + "]") : "[用户发了语音]", t: Date.now(), v: 1, vtext: txt || "", vdur: dur };
        if (meta.va) m.va = meta.va; if (meta.vaudio) m.vaudio = meta.vaudio;
        HIST.push(m); saveHist(); draw();
        if (SET.apiKey) ask(); else { ERR = "还没有填 API Key，点右上角 ⚙ 设置。"; draw(); }
      });
    }
    function handleVoice(blob, dur) {
      if (!window.VOICE) return;
      VOICE.ready().then(function (problem) {
        if (problem) { var e0 = new Error(problem); e0.code = "NO_KEY"; throw e0; }
        toast("正在识别…");
        return VOICE.transcribe(blob).then(function (txt) {
          if (!txt) throw new Error("没有识别到内容");
          pushVoice(blob, dur, txt);
        });
      }).catch(function (e) { showVoiceFail(blob, dur, e); });
    }
    function showVoiceFail(blob, dur, err) {
      var w = document.createElement("div"); w.className = "vfail";
      var noKey = !!(err && err.code === "NO_KEY");
      w.innerHTML = '<div class="rc"><div class="vfmsg"></div><div class="vfbtns">' +
        (noKey ? '<button data-v="cfg">去设置</button>' : '<button data-v="retry">重试</button>') +
        '<button data-v="raw">只发语音</button><button data-v="x">取消</button></div></div>';
      w.querySelector(".vfmsg").textContent = noKey
        ? "还没配置语音识别（API Key 是空的）。\n可以去 设置 → 语音 → 语音识别 里填上，或者先直接发送语音。"
        : "识别失败：" + (err && err.message || err) + "\n录音已保留，可以重试或直接发送语音。";
      w.addEventListener("click", function (e) {
        var b = e.target.closest ? e.target.closest("button") : null; if (!b) return;
        var a = b.getAttribute("data-v");
        if (a === "cfg") { w.remove(); var csEl = root.querySelector("#cs"); if (csEl) csEl.click(); return; }
        if (a === "retry") { w.remove(); handleVoice(blob, dur); }
        else if (a === "raw") { w.remove(); pushVoice(blob, dur, ""); }
        else { w.remove(); }
      });
      root.appendChild(w);
    }

    list.addEventListener("click", function (ev) {
      var card = ev.target && ev.target.closest ? ev.target.closest(".mcard") : null;
      if (card) {
        var play = card.getAttribute("data-play") || "", link = card.getAttribute("data-link") || "";
        var isBtn = ev.target.classList && ev.target.classList.contains("cdgo");
        if (play && isBtn) {
          try {
            var btn = ev.target;
            var box = card;
            if (window.__nbAudio && window.__nbAudio.__box === box) {
              if (!window.__nbAudio.paused) {
                window.__nbAudio.pause();
                btn.textContent = "▶ 播放";
                box.classList.remove("on");
                return;
              }
            }
            if (window.__nbAudio) { try { window.__nbAudio.pause(); } catch (e) {} }
            var a = new Audio(play);
            a.__box = box;
            window.__nbAudio = a;
            var pr = box.querySelector(".cdprog i");
            a.addEventListener("timeupdate", function () {
              if (!pr || !a.duration) return;
              pr.style.width = Math.min(100, (a.currentTime / a.duration) * 100) + "%";
            });
            a.addEventListener("ended", function () {
              btn.textContent = "▶ 播放";
              box.classList.remove("on");
              if (pr) pr.style.width = "0%";
            });
            a.play().then(function () {
              btn.textContent = "⏸ 暂停";
              box.classList.add("on");
            }, function () { toast("这首歌要会员，换个方式吧"); });
          } catch (e) { toast("播放失败"); }
          return;
        }
        if (link) {
          if (String(link).indexOf("douyin.com") >= 0) {
            try { if (openSavedDy()) return; } catch (e) {}
          }
          try {
            if (window.CapApp && CapApp.openUrl) CapApp.openUrl(link);
            else window.open(link, "_blank");
          } catch (e) { try { window.open(link, "_blank"); } catch (e2) {} }
          return;
        }
        return;
      }
      closePanel();
    });
    if (window.MsgMenu) MsgMenu.bind(list, {
      text: function (i) { var c = HIST[i] ? HIST[i].content : ""; if (Array.isArray(c)) { return c.filter(function (p) { return p.type === "text"; }).map(function (p) { return p.text || ""; }).join("\n"); } return c; },
      quote: setQuote,
      react: react,
      pin: pinMsg,
      fav: favMsg,
      pinState: pinState,
      hasImg: function (i) { var m = HIST[i]; return !!(m && Array.isArray(m.content) && m.content.some(function (x) { return x.type === "image_url"; })); },
      saveImg: saveImg,
      sel: enterSel,
      hasVoice: function (i) { return !!(HIST[i] && HIST[i].v); },
      trans: toggleTrans,
      del: function (i) { HIST.splice(i, 1); saveHist(); draw(); },
      canRegen: function (i) { return i === HIST.length - 1 && HIST[i].role === "assistant"; },
      regen: function (i) { HIST.splice(i, 1); saveHist(); draw(); ask(); }
    });

    var SELMODE = false, SELSEL = {};
    function pushCard(card, text) {
      var m = { role: "assistant", content: [{ type: "text", text: text }], card: card, t: Date.now() };
      HIST.push(m);
      saveHist();
      draw(false);
    }
    var HUBST = { on: false, text: "" };
    function setHub(text) {
      HUBST.on = !!text; HUBST.text = text || "";
      var hb = root.querySelector("#hubbar");
      if (!hb) return;
      if (text) {
        var t = root.querySelector("#hubtxt");
        if (t) t.textContent = text;
        hb.classList.add("on");
      } else hb.classList.remove("on");
    }
    var ACC = {};
    try { ACC = JSON.parse(localStorage.getItem("chat/hub.json") || "{}") || {}; } catch (e) { ACC = {}; }
    var ACCN = { netease: "网易云音乐", bili: "哔哩哔哩", douyin: "抖音" };
    function saveAcc() { try { localStorage.setItem("chat/hub.json", JSON.stringify(ACC)); } catch (e) {} }
    var DY_READ = "(function(){try{var o={t:document.title,u:location.href,c:0,list:[]};"
      + "var imgs=document.querySelectorAll('img[class*=\"discover-video-card-img\"]');"
      + "o.c=imgs.length;"
      + "for(var i=0;i<imgs.length&&o.list.length<16;i++){var im=imgs[i];"
      + "var card=im.closest('.discover-video-card-item')||im.parentElement;"
      + "var txt=(card?card.innerText:'').replace(/\\s+/g,' ').trim();"
      + "var title=(im.alt||'').replace(/\\s+/g,' ').trim();"
      + "if(!title||title.length<4)continue;"
      + "var dur=(txt.match(/(\\d{1,2}:\\d{2})/)||[])[1]||'';"
      + "var like=(txt.match(/(^|\\s)([\\d.]+万?)(\\s|$)/)||[])[2]||'';"
      + "var au=(txt.match(/@([^@·]{1,30})\\s*·/)||[])[1]||'';"
      + "o.list.push({t:title.slice(0,120),d:dur,k:like,a:au,img:(im.src||'').slice(0,400)});}"
      + "return JSON.stringify(o);}catch(e){return 'ERR:'+e;}})()";
    var DY_OPEN = "(function(){try{var imgs=document.querySelectorAll('img[class*=\"discover-video-card-img\"]');"
      + "if(!imgs.length)return 'NOLIST';"
      + "var n=Math.min(8,imgs.length);var i=Math.floor(Math.random()*n);"
      + "var im=imgs[i];var card=im.closest('.discover-video-card-item')||im;"
      + "var go=function(t){if(!t)return;var r=t.getBoundingClientRect();"
      + "var x=r.left+Math.max(4,r.width/2),y=r.top+Math.max(4,r.height/2);"
      + "var b={bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,view:window,button:0,buttons:1};"
      + "try{t.dispatchEvent(new PointerEvent('pointerover',b));t.dispatchEvent(new PointerEvent('pointerdown',b));"
      + "t.dispatchEvent(new MouseEvent('mousedown',b));t.dispatchEvent(new PointerEvent('pointerup',b));"
      + "t.dispatchEvent(new MouseEvent('mouseup',b));t.dispatchEvent(new MouseEvent('click',b));}catch(e){}};"
      + "go(card);go(im.parentElement);go(im);"
      + "return 'OK:'+i+'/'+imgs.length;}catch(e){return 'ERR:'+e;}})()";
    var DY_DETAIL = "(function(){try{var u=location.href;"
      + "var m=u.match(/modal_id=(\\d+)/);var v=u.match(/\\/video\\/(\\d+)/);"
      + "return JSON.stringify({u:u,vid:(m?m[1]:(v?v[1]:'')),t:document.title});"
      + "}catch(e){return 'ERR:'+e;}})()";
    var DY_OPEN_MATCH = "(function(){try{var key=__KEY__;"
      + "var imgs=document.querySelectorAll('img[class*=\"discover-video-card-img\"]');"
      + "var go=function(t){if(!t)return;var r=t.getBoundingClientRect();"
      + "var x=r.left+Math.max(4,r.width/2),y=r.top+Math.max(4,r.height/2);"
      + "var b={bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,view:window,button:0,buttons:1};"
      + "try{t.dispatchEvent(new PointerEvent('pointerover',b));t.dispatchEvent(new PointerEvent('pointerdown',b));"
      + "t.dispatchEvent(new MouseEvent('mousedown',b));t.dispatchEvent(new PointerEvent('pointerup',b));"
      + "t.dispatchEvent(new MouseEvent('mouseup',b));t.dispatchEvent(new MouseEvent('click',b));}catch(e){}};"
      + "for(var i=0;i<imgs.length;i++){var im=imgs[i];var card=im.closest('.discover-video-card-item')||im;"
      + "var txt=(card.innerText||'').replace(/\\s+/g,' ');var alt=im.alt||'';"
      + "if(txt.indexOf(key)>=0||alt.indexOf(key)>=0){go(card);go(im.parentElement);go(im);return 'OK:'+i;}}"
      + "return 'NOTFOUND';}catch(e){return 'ERR:'+e;}})()";
    function openSavedDy() {
      var pl = hisPl();
      if (!pl) return false;
      var cur = null;
      try { cur = JSON.parse(localStorage.getItem("chat/dy.json") || "null"); } catch (e) {}
      var title = cur && cur.cur ? String(cur.cur.title || "") : "";
      var key = title.slice(0, 16).replace(/["\\]/g, "");
      bindHis();
      pl.open({ url: PLAT.douyin.home, title: "抖音（电脑版）", desktop: true, bg: hexCol("--paper"), fg: hexCol("--ink"), line: hexCol("--line") });
      if (key.length >= 4) {
        setTimeout(function () {
          try { pl.read({ js: DY_OPEN_MATCH.replace("__KEY__", JSON.stringify(key)) }); } catch (e) {}
        }, 9000);
      }
      return true;
    }
    /* ---------- 一起刷抖音：用户正在摸屏幕就先让开 ---------- */
    function waitIdle(cb) {
      if (!pl || !pl.userBusy) { cb(); return; }
      pl.userBusy().then(function (r) {
        var busy = !!(r && r.busy);
        try { pl.cursorFrame({ name: busy ? "idle" : "move" }); } catch (e) {}
        if (busy) {
          curLog("user busy, wait " + ((r && r.ms) || 0) + "ms");
          setTimeout(function () { waitIdle(cb); }, 1000);
        } else {
          cb();
        }
      }).catch(function () { cb(); });
    }

    /* ---------- 一起刷抖音：光标 ---------- */
    var DY_CARD_RECT = "(function(){try{var i=__I__;"
      + "var imgs=document.querySelectorAll('img[class*=\"discover-video-card-img\"]');"
      + "if(!imgs.length)return 'NULL';var im=imgs[i]||imgs[0];"
      + "var r=im.getBoundingClientRect();"
      + "return JSON.stringify({ok:1,cx:r.left+r.width/2,cy:r.top+r.height/2,iw:window.innerWidth,ih:window.innerHeight});"
      + "}catch(e){return 'ERR:'+e;}})()";

    function curLog(msg) {
      try {
        var on = localStorage.getItem("chat/curdebug") === "1";
        if (on) { console.log("[cursor] " + msg); if (window.CUR_DEBUG_TOAST) toast("[cursor] " + msg); }
      } catch (e) {}
    }

    /* 换装：读 localStorage 里的选择（bow / crown / shades / flower） */
    function applyCurOutfit(pl) {
      var o = "";
      try { o = localStorage.getItem("chat/curoutfit") || ""; } catch (e) {}
      try { pl.cursorOutfit({ name: o }); } catch (e) {}
    }

    /* 把页面坐标换算成屏幕坐标，再驱动原生光标走过去 */
    function cursorGo(pl, idx, opts) {
      opts = opts || {};
      if (!pl || !pl.cursorAt) return Promise.resolve(false);
      var tries = 0;
      function attempt() {
        tries++;
        return pl.read({ js: DY_CARD_RECT.replace("__I__", String(idx)) }).then(function (r) {
          var d = jval((r && r.text) || "");
          if (!d || !d.ok) {
            if (tries < 4) {
              curLog("rect retry " + tries);
              return new Promise(function (res) { setTimeout(res, 900); }).then(attempt);
            }
            curLog("rect null: " + ((r && r.text) || ""));
            return false;
          }
          var fx = d.cx / (d.iw || 1), fy = d.cy / (d.ih || 1);
          curLog("ratio " + fx.toFixed(3) + "," + fy.toFixed(3));
          return pl.cursorFrame({ name: "move" }).then(function () {
            return pl.cursorAt({ fx: fx, fy: fy, ms: (opts.ms == null ? 800 : opts.ms), tap: opts.tap !== false });
          }).then(function (g) {
            curLog("at " + JSON.stringify(g || {}));
            return true;
          });
        });
      }
      return attempt().catch(function (e) { curLog("err " + e); return false; });
    }

    var DY_FEEL = ["刚刷到这个，有点想看完：", "这个有点意思：", "在抖音看到这个，笑了半天：", "刷到这个，先记着："];
    function jval(t) {
      var x = t;
      for (var i = 0; i < 3; i++) {
        try {
          var o = JSON.parse(x);
          if (typeof o === "string") { x = o; continue; }
          return o;
        } catch (e) { break; }
      }
      return null;
    }
    var PLAT = {
      netease: { url: "https://music.163.com/", test: "MUSIC_U=", home: "https://music.163.com/", qr: "" },
      bili: { url: "https://www.bilibili.com/", test: "SESSDATA=", home: "https://www.bilibili.com/", qr: "" },
      douyin: { url: "https://www.douyin.com/", test: "sessionid=", home: "https://www.douyin.com/", qr: "" }
    };
    function saveCookie(k, c) {
      if (!c) return;
      ACC[k] = true;
      ACC.cookies = ACC.cookies || {};
      ACC.cookies[k] = c;
      saveAcc();
    }
    function getCookie(k) {
      return (ACC.cookies && ACC.cookies[k]) || "";
    }
    function showQr(k, content, pollFn) {
      var old = root.querySelector("#qrw");
      if (old) old.parentNode.removeChild(old);
      var w = document.createElement("div");
      w.className = "qrw"; w.id = "qrw";
      w.innerHTML = '<div class="qrcard"><div class="qrt">用手机上的' + ACCN[k] + '扫一下</div>' +
        '<img class="qrimg" alt="" src="https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=6&data=' + encodeURIComponent(content) + '">' +
        '<div class="qrs" id="qrs">等待扫码…</div>' +
        '<div class="qrdbg" id="qrdbg"></div>' +
        '<button class="qrx" type="button">取消</button></div>';
      root.appendChild(w);
      var stop = false, timer = null;
      var setS = function (t) { var e = w.querySelector("#qrs"); if (e) e.textContent = t; };
      var setD = function (t) { var e = w.querySelector("#qrdbg"); if (e) e.textContent = t; };
      var end = function () { stop = true; if (timer) clearInterval(timer); if (w.parentNode) w.parentNode.removeChild(w); };
      w.querySelector(".qrx").onclick = end;
      var tick = function () {
        if (stop) return;
        pollFn().then(function (r) {
          if (stop || !r) return;
          if (r.raw) setD(String(r.raw).slice(0, 160));
          if (r.state === "scan") setS("已扫码，在手机上点确认");
          else if (r.state === "ok") {
            saveCookie(k, r.cookie);
            end();
            toast(ACCN[k] + "登录好了");
            var aw = root.querySelector("#accwrap");
            if (aw) { aw.parentNode.removeChild(aw); openAcc(); }
          } else if (r.state === "noauth") {
            setS("账号授权了，但凭证没拿到，点取消重来一次");
            if (timer) clearInterval(timer);
          } else if (r.state === "expire") { setS("二维码过期了，点取消重来"); if (timer) clearInterval(timer); }
          else setS("等待扫码…");
        }).catch(function () {});
      };
      timer = setInterval(tick, 2200);
      setTimeout(tick, 1200);
    }
    function qrLogin(k) {
      bindHis();
      if (k === "netease") {
        httpJSON("https://music.163.com/api/login/qrcode/unikey?type=1").then(function (d) {
          if (!d || d.code !== 200 || !d.unikey) throw new Error("no key");
          var key = d.unikey;
          showQr(k, "https://music.163.com/login?codekey=" + key, function () {
            return httpFull("https://music.163.com/api/login/qrcode/client/login?key=" + key + "&type=1", { "Referer": "https://music.163.com/" })
              .then(function (f) {
                var r = (f && f.json) || {};
                var raw = JSON.stringify(r);
                var c = r.code;
                var ck = r.cookie || "";
                if (!ck) {
                  var hs = (f && f.headers) || {};
                  Object.keys(hs).forEach(function (hk) {
                    var v = hs[hk];
                    var one = Array.isArray(v) ? v.join("; ") : String(v);
                    if (!one) return;
                    var m = one.match(/MUSIC_U=[^;,\s]+/);
                    if (m && !ck) ck = "MUSIC_U=" + m[0].split("MUSIC_U=")[1];
                  });
                  if (!ck && raw.indexOf("MUSIC_U=") >= 0) {
                    var m2 = raw.match(/MUSIC_U=[^;,\"\s]+/);
                    if (m2) ck = "MUSIC_U=" + m2[0].split("MUSIC_U=")[1];
                  }
                }
                if (c === 802) {
                  if (r.nickname && !ACC.nick) { ACC.nick = r.nickname; }
                  return { state: ck ? "ok" : "noauth", cookie: ck, raw: raw + " | ck:" + (ck ? ck.slice(0, 24) : "none") };
                }
                if (c === 801) return { state: "scan", raw: raw };
                if (c === 800) return { state: "wait", raw: raw };
                return { state: "wait", raw: raw };
              });
          });
        }).catch(function () { toast("二维码拿不到，检查网络"); });
        return;
      }
      if (k === "bili") {
        httpFull("https://passport.bilibili.com/x/passport-login/web/qrcode/generate", { "Referer": "https://www.bilibili.com" })
          .then(function (d) {
            var dd = d && d.json && d.json.data;
            if (!dd || !dd.qrcode_key) throw new Error("no key");
            var key = dd.qrcode_key;
            showQr(k, dd.url, function () {
              return httpFull("https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=" + key, { "Referer": "https://www.bilibili.com" })
                .then(function (r) {
                  var j = (r && r.json) || {};
                  var c = j.code;
                  var rawB = JSON.stringify(j).slice(0, 120);
                  if (c === 0) {
                    var hs = (r && r.headers) || {};
                    var hdr = hs["set-cookie"] || hs["Set-Cookie"] || "";
                    if (Array.isArray(hdr)) hdr = hdr.join(",");
                    hdr = String(hdr || "");
                    var parts = hdr ? hdr.split(/,(?=\s*[A-Za-z0-9_]+=)/)
                      .map(function (x) { return x.split(";")[0].trim(); })
                      .filter(Boolean) : [];
                    var ckb = parts.join("; ");
                    if (!/SESSDATA=/.test(ckb)) {
                      return { state: "noauth", cookie: "", raw: rawB + " | 没有SESSDATA" };
                    }
                    return { state: "ok", cookie: ckb, raw: rawB + " | ck:" + ckb.slice(0, 24) };
                  }
                  if (c === 86090) return { state: "scan", raw: rawB };
                  if (c === 86101) return { state: "wait", raw: rawB };
                  if (c === 86038) return { state: "expire", raw: rawB };
                  return { state: "wait", raw: rawB };
                });
            });
          }).catch(function () { toast("二维码拿不到，检查网络"); });
        return;
      }
      toast("这个平台暂时只能扫码登录网易云和B站");
    }
    function hisPl() {
      try { return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.HisBrowser) || null; } catch (e) { return null; }
    }
    function hexCol(n) {
      try {
        var v = getComputedStyle(document.getElementById("app") || document.body).getPropertyValue(n).trim();
        return /^#[0-9a-fA-F]{6}$/.test(v) ? v : "";
      } catch (e) { return ""; }
    }
    var HIS_BOUND = false;
    function bindHis() {
      var pl = hisPl();
      if (!pl || HIS_BOUND || !pl.addListener) return;
      HIS_BOUND = true;
      pl.addListener("closed", function (ev) {
        if (ev && ev.cookie) {
          var got = false;
          Object.keys(PLAT).forEach(function (k) {
            if (ev.cookie.indexOf(PLAT[k].test) >= 0 && !ACC[k]) { ACC[k] = true; ACC.cookies = ACC.cookies || {}; ACC.cookies[k] = ev.cookie; got = true; }
          });
          if (got) { saveAcc(); toast("登录好了"); }
        }
        try {
          if (pl.diag) pl.diag().then(function (d) {
            if (d && (d.err || !d.title)) {
              toast("窗口：" + (d.err || "页面空白") + " " + (d.progress || 0) + "%");
            }
          });
        } catch (e) {}
        setTimeout(function () { checkCookies(); }, 400);
      });
    }
    function checkCookies() {
      var pl = hisPl();
      if (!pl) return;
      var n = 0;
      Object.keys(PLAT).forEach(function (k) {
        pl.cookie({ url: PLAT[k].url }).then(function (r) {
          if (r && r.cookie && r.cookie.indexOf(PLAT[k].test) >= 0 && !ACC[k]) { ACC[k] = true; saveAcc(); n++; }
        }).catch(function () {}).then(function () {
          var w = root.querySelector("#accwrap");
          if (w && n) { w.parentNode.removeChild(w); openAcc(); }
        });
      });
    }
    function loginPlatform(k) {
      var p = PLAT[k];
      var pl = hisPl();
      if (!pl) { toast("这个包还没有登录窗，要新包"); return; }
      bindHis();
      try {
        pl.open({
          url: p.url, title: ACCN[k], desktop: true,
          bg: hexCol("--paper"), fg: hexCol("--ink"), line: hexCol("--line")
        });
      } catch (e) { toast("打开失败"); }
    }
    function openAcc() {
      bindHis();
      var old = root.querySelector("#accwrap");
      if (old) old.parentNode.removeChild(old);
      var w = document.createElement("div");
      w.className = "accwrap"; w.id = "accwrap";
      var rows = Object.keys(ACCN).map(function (k) {
        var on = !!ACC[k];
        return '<div class="accrow" data-p="' + k + '"><span class="accn">' + ACCN[k] + '</span><span class="accsp"></span>' +
          '<span class="accdot' + (on ? " on" : "") + '"></span><span class="accs">' + (on ? "已登录" : "未登录") + '</span>' +
          '<button class="accb' + (on ? " quit" : "") + '" type="button">' + (on ? "退出" : "登录") + '</button></div>';
      }).join("");
      w.innerHTML = '<div class="acch"><button id="accback" type="button">←</button><span>他的账号</span></div>' +
        '<div class="acclist">' + rows + '</div>' +
        '<div class="accfoot">点「登录」会打开这个网站的电脑版，你在页里登录（扫码或账号都行），关掉窗口就记住了。<br>登录态只存在这台手机上，用来读取他自己的推荐内容，不会同步到别处。</div>';
      root.appendChild(w);
      w.querySelector("#accback").onclick = function () { w.parentNode.removeChild(w); };
      [].forEach.call(w.querySelectorAll(".accrow"), function (row) {
        row.querySelector(".accb").onclick = function () {
          var k = row.getAttribute("data-p");
          if (ACC[k]) {
            if (!confirm("退出" + ACCN[k] + "？")) return;
            ACC[k] = false; saveAcc();
          } else {
            loginPlatform(k);
            return;
          }
          w.parentNode.removeChild(w); openAcc();
        };
      });
    }
    function hubDouyin() {
      var pl = hisPl();
      if (!pl) { toast("这个包还没有抖音窗"); return; }
      bindHis();
      setHub("他在刷抖音");
      try {
        pl.open({ url: PLAT.douyin.home, title: "抖音（电脑版）", desktop: true, bg: hexCol("--paper"), fg: hexCol("--ink"), line: hexCol("--line") });
      } catch (e) { toast("打不开"); return; }

      var list = [], idx = -1, tries = 0, done = false;
      var N = 2, ROUND = 0, lastVid = "";
      /* 把小聊天窗叫出来（幂等，失败会提示原因） */
      function openMiniWin() {
        if (!pl || !pl.miniChat) { toast("插件没更新，没有 miniChat"); return; }
        try {
          var pr = pl.miniChat({ show: true });
          if (pr && pr.catch) pr.catch(function (e) { toast("小窗打不开：" + ((e && e.message) || e)); });
        } catch (e) {
          toast("小窗打不开：" + ((e && e.message) || e));
        }
      }

      /* 一起看模式：不关窗，开小聊天窗，让用户可以自己接着滑 */
      function fin(msg) {
        if (done) return;
        done = true;
        try { pl.cursorHide(); } catch (e) {}
        setHub("一起看中 · 你自己滑也行");
        if (msg) toast(msg);
        openMiniWin();
      }
      function cleanT(t) {
        var x = String(t || "").split("#")[0].trim();
        x = x.replace(/\s*@[^\s@]{1,20}\s*/g, " ").replace(/\\s+/g, " ").trim();
        if (x.length > 44) x = x.slice(0, 44) + "…";
        return x;
      }
      function doCard(vid, isLast) {
        if (ROUND === 0) openMiniWin();
        var pick = list[idx] || {};
        var title = cleanT(pick.t) || "抖音视频";
        var a = String(pick.a || "").trim(), k = String(pick.k || "").trim(), du = String(pick.d || "").trim();
        var sub = (a ? "@" + a : "抖音") + (k ? " · " + k + "赞" : "") + (du ? " · " + du : "");
        var link = vid ? ("https://www.douyin.com/jingxuan?modal_id=" + vid) : PLAT.douyin.home;
        try {
          localStorage.setItem("chat/dy.json", JSON.stringify({ t: Date.now(), vid: vid, cur: { title: title, sub: sub, img: pick.img || "", link: link }, list: list }));
        } catch (e) {}
        if (isLast === false) {
          ROUND++;
          /* 手势上滑翻下一条；用户正在动手就先等着 */
          waitIdle(function () {
            try { pl.swipe({ dir: "up" }); } catch (e) {}
            setTimeout(readDetail, 3600);
          });
        } else {
          fin("");
        }
        var feel = DY_FEEL[Math.floor(Math.random() * DY_FEEL.length)];
        pushCard({ kind: "video", title: title, sub: sub, img: pick.img || "", link: link }, feel + "《" + title + "》");
      }
      function readDetail() {
        if (done) return;
        pl.read({ js: DY_DETAIL }).then(function (r) {
          if (done) return;
          var d = jval((r && r.text) || "");
          var vid = (d && d.vid) ? String(d.vid) : "";
          if (vid && vid !== lastVid) {
            lastVid = vid;
            doCard(vid, ROUND >= N - 1);
            return;
          }
          if (tries < 2) {
            tries++;
            waitIdle(function () { try { pl.swipe({ dir: "up" }); } catch (e) {} });
            setTimeout(readDetail, 3200);
          } else {
            doCard(vid, ROUND >= N - 1);
          }
        }).catch(function () { doCard("", ROUND >= N - 1); });
      }
      function openOne() {
        if (done) return;
        pl.read({ js: DY_OPEN }).then(function (r) {
          if (done) return;
          var m = String((r && r.text) || "").match(/OK:(\d+)\//);
          if (!m) {
            if (list.length) { idx = Math.floor(Math.random() * Math.min(8, list.length)); doCard("", ROUND >= N - 1); return; }
            fin("列表没出来，抖音可能还没加载好");
            return;
          }
                    idx = parseInt(m[1], 10);
          try { pl.cursorShow({ show: true }); } catch (e) {}
          applyCurOutfit(pl);
          cursorGo(pl, idx);
          setTimeout(readDetail, 3500);
        }).catch(function () { fin("点不了"); });
      }
      function readList() {
        if (done) return;
        pl.read({ js: DY_READ }).then(function (r) {
          if (done) return;
          var o = jval((r && r.text) || "");
          if (o && o.list && o.list.length) { list = o.list; openOne(); }
          else if (tries < 3) { tries++; setTimeout(readList, 5000); }
          else fin("没读到抖音内容，页面可能还没加载好");
        }).catch(function () {
          if (tries < 3) { tries++; setTimeout(readList, 5000); }
          else fin("读不到页面");
        });
      }
      setTimeout(readList, 8000);
    }
    function hubMusic() {
      toast("他在听歌…");
      httpJSON("https://music.163.com/api/playlist/detail?id=3778678").then(function (d) {
        var tks = (d && d.result && d.result.tracks) || [];
        if (!tks.length) throw new Error("empty");
        var pool = tks.slice(0, 30);
        var t = pool[Math.floor(Math.random() * pool.length)];
        var art = (t.artists || []).map(function (x) { return x.name; }).join(" / ");
        var pic = (t.album && t.album.picUrl) ? String(t.album.picUrl).replace("http://", "https://") : "";
        pushCard({
          kind: "music", title: t.name, sub: art, img: pic,
          play: "https://music.163.com/song/media/outer/url?id=" + t.id + ".mp3",
          link: "https://music.163.com/#/song?id=" + t.id
        }, "在听《" + t.name + "》" + (art ? "，" + art : "") + "。");
        setHub("正在听《" + t.name + "》" + (art ? " · " + art : ""));
      }).catch(function () { toast("没读到歌单，检查下网络？"); });
    }
    function hubVideo() {
      toast("他在刷视频…");
      httpJSON("https://api.bilibili.com/x/web-interface/popular?ps=50&pn=1").then(function (d) {
        var arr = (d && d.data && d.data.list) || [];
        if (!arr.length) throw new Error("empty");
        var v = arr[Math.floor(Math.random() * arr.length)];
        var pic = v.pic ? String(v.pic).replace("http://", "https://") : "";
        var link = v.short_link_v2 || v.bvid ? (v.short_link_v2 || ("https://www.bilibili.com/video/" + v.bvid)) : "";
        pushCard({
          kind: "video", title: v.title || "", sub: (v.owner && v.owner.name) || "", img: pic, link: link
        }, "刚刷到这个，《" + (v.title || "") + "》。");
        setHub("正在刷视频 · " + ((v.owner && v.owner.name) || "B站"));
      }).catch(function () { toast("没刷出来，稍后再试"); });
    }
    function toast(msg) { var d = document.createElement("div"); d.className = "toast"; d.textContent = msg; root.appendChild(d); requestAnimationFrame(function () { d.classList.add("in"); }); setTimeout(function () { d.classList.remove("in"); }, 1100); setTimeout(function () { if (d.parentNode) d.remove(); }, 1500); }
    function saveImg(i) {
      var m = HIST[i]; if (!m || !Array.isArray(m.content)) return;
      var p = m.content.filter(function (x) { return x.type === "image_url"; })[0]; if (!p) return;
      var u = p.image_url && p.image_url.url || "";
      var ext = /^data:image\/(\w+)/.exec(u); ext = (ext && ext[1]) || "jpg";
      var name = "图片-" + Date.now() + "." + (ext === "jpeg" ? "jpg" : ext);
      var b64 = u.indexOf("base64,") >= 0 ? u.slice(u.indexOf("base64,") + 7) : null;
      if (!FS || !b64) { try { var a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast("已保存"); } catch (e) { toast("保存失败"); } return; }
      FS.writeFile({ path: "图片/" + name, data: b64, directory: "DOCUMENTS", encoding: "base64", recursive: true })
        .then(function () { toast("已保存"); })
        .catch(function () { toast("保存失败（权限不足？）"); });
    }
    function buildSelBar() {
      var bar = root.querySelector("#selbar");
      if (!bar) { bar = document.createElement("div"); bar.id = "selbar"; root.appendChild(bar); }
      bar.innerHTML = '<button id="sbDel">删除</button><button id="sbFav">收藏</button><button id="sbCopy">复制</button><button id="sbCancel">取消</button>';
      bar.querySelector("#sbDel").onclick = function () {
        var ids = Object.keys(SELSEL); if (!ids.length) return;
        if (!confirm("删除选中的 " + ids.length + " 条消息？不可恢复。")) return;
        var del = {}; ids.forEach(function (k) { del[k] = 1; });
        HIST = HIST.filter(function (m, idx) { return !del[idx]; });
        saveHist(); exitSel(); draw();
      };
      bar.querySelector("#sbFav").onclick = function () {
        var ids = Object.keys(SELSEL); ids.forEach(function (k) { if (HIST[k]) HIST[k].fav = true; });
        saveHist(); toast("已收藏 " + ids.length + " 条"); exitSel(); draw();
      };
      bar.querySelector("#sbCopy").onclick = function () {
        var ids = Object.keys(SELSEL).sort(function (a, b) { return a - b; });
        var txt = ids.map(function (k) { return ttsText(+k); }).join("\n");
        try { if (navigator.clipboard) navigator.clipboard.writeText(txt); } catch (e) {}
        toast("已复制 " + ids.length + " 条"); exitSel();
      };
      bar.querySelector("#sbCancel").onclick = exitSel;
    }
    function enterSel(i) {
      SELMODE = true; SELSEL = {}; if (i != null) SELSEL[i] = 1;
      list.classList.add("selmode");
      [].forEach.call(list.querySelectorAll(".mrow"), function (r) {
        if (!r.querySelector(".selchk")) { var c = document.createElement("div"); c.className = "selchk"; r.appendChild(c); }
        var mb = r.querySelector(".mbody");
        r.classList.toggle("sel", !!(mb && SELSEL[mb.getAttribute("data-i")]));
      });
      buildSelBar(); root.querySelector("#selbar").classList.add("on");
    }
    function toggleSel(i, row) { if (SELSEL[i]) delete SELSEL[i]; else SELSEL[i] = 1; row.classList.toggle("sel", !!SELSEL[i]); }
    function exitSel() { SELMODE = false; SELSEL = {}; list.classList.remove("selmode"); [].forEach.call(list.querySelectorAll(".mrow.sel"), function (r) { r.classList.remove("sel"); }); var b = root.querySelector("#selbar"); if (b) b.classList.remove("on"); }
    function fmtDur(sec) { sec = Math.max(0, Math.round(sec || 0)); var m = Math.floor(sec / 60), x = sec % 60; return m + ":" + (x < 10 ? "0" : "") + x; }
    function voiceBubbleHtml(i, m, u) {
      var d = m.vdur ? fmtDur(m.vdur) : "0:00";
      return '<div class="vbub ' + (u ? "u" : "a") + '" data-vb="' + i + '"><button class="vplay" type="button" data-vp="' + i + '" aria-label="播放"><svg class="ic-play" viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M8 5l11 7-11 7z"/></svg><svg class="ic-pause" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 5v14M16 5v14"/></svg></button><span class="vwave"><i></i><i></i><i></i><i></i><i></i></span><span class="vdur">' + d + '</span></div>' + (m.vtext ? '<div class="vtx" id="vtx-' + i + '" style="display:none">' + esc(m.vtext) + '</div>' : '');
    }
    var curVoice = null, curVoiceI = -1, voiceGen = 0;
    function stopVoice() {
      voiceGen++;
      if (curVoice) { try { curVoice.pause(); curVoice.currentTime = 0; } catch (e) {} curVoice = null; }
      var el = root.querySelector(".vbub.playing"); if (el) el.classList.remove("playing");
      curVoiceI = -1;
    }
    function voiceUrl(i) {
      var m = HIST[i]; if (!m) return Promise.resolve("");
      if (m._vurl) return Promise.resolve(m._vurl);
      if (m.vaudio) return Promise.resolve(m.vaudio);
      if (m.va && FS) return FS.readFile({ path: m.va, directory: "DATA", encoding: "base64" }).then(function (r) { return "data:audio/webm;base64," + r.data; }, function () { return ""; });
      if (window.TTS && m.role === "assistant" && m.vtext) return TTS.getAudio(m.vtext).then(function (u) { m._vurl = u; return u; });
      return Promise.resolve("");
    }
    function toggleVoice(i) {
      if (window.VOICE && VOICE.isBlocked && VOICE.isBlocked()) { toast("正在录音，先别放声音"); return; }
      var box = root.querySelector('.vbub[data-vb="' + i + '"]'); if (!box) return;
      if (curVoiceI === i && (curVoice || box.classList.contains("loadingv"))) { stopVoice(); box.classList.remove("loadingv"); return; }
      stopVoice();
      try { if (window.TTS && TTS.stop) TTS.stop(); } catch (e) {}
      if (ttsBtnCur) { ttsBtnCur.classList.remove("speaking"); ttsBtnCur = null; }
      var mygen = voiceGen;
      box.classList.add("playing"); curVoiceI = i;
      voiceUrl(i).then(function (u) {
        if (mygen !== voiceGen) return;
        if (!u) throw new Error("没有可播放的音频");
        var a = new Audio(u); curVoice = a; curVoiceI = i;
        a.onloadedmetadata = function () { if (isFinite(a.duration) && a.duration > 0) { var d = box.querySelector(".vdur"); if (d) d.textContent = fmtDur(a.duration); var mm = HIST[i]; if (mm && !mm.vdur) { mm.vdur = a.duration; saveHist(); } } };
        a.onended = function () { box.classList.remove("playing"); if (curVoice === a) { curVoice = null; curVoiceI = -1; } };
        a.onerror = function () { box.classList.remove("playing"); };
        a.play().catch(function () { box.classList.remove("playing"); });
      }).catch(function (e) { if (mygen === voiceGen) { box.classList.remove("playing"); toast("播放失败：" + (e && e.message || e)); } });
    }
    function toggleTrans(i) { var el = root.querySelector("#vtx-" + i); if (!el) return; el.style.display = (el.style.display === "none" || !el.style.display) ? "block" : "none"; }
    function blobToDataUrl(b) { return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result)); }; fr.onerror = rej; fr.readAsDataURL(b); }); }
    var ttsBtnCur = null;
    function ttsText(i) { var m = HIST[i]; if (!m) return ""; var c = m.content; if (Array.isArray(c)) return noTag(c.filter(function (p) { return p.type === "text"; }).map(function (p) { return p.text || ""; }).join(" ")); return noTag(c); }
    function toggleTTs(i, b) {
      if (!window.TTS) return;
      if (ttsBtnCur === b) { TTS.stop(); b.classList.remove("speaking"); ttsBtnCur = null; return; }
      try { stopVoice(); } catch (e) {}
      if (ttsBtnCur) ttsBtnCur.classList.remove("speaking");
      ttsBtnCur = b; b.classList.add("speaking");
      TTS.speak(ttsText(i), function (st) { if (st === "idle") { b.classList.remove("speaking"); if (ttsBtnCur === b) ttsBtnCur = null; } })
        .catch(function (e) { b.classList.remove("speaking"); ttsBtnCur = null; ERR = "朗读失败：" + (e && e.message || e); draw(); });
    }
    function pinList() { return HIST.map(function (m, i) { return { m: m, i: i }; }).filter(function (o) { return o.m.pin; }).sort(function (a, b) { return (b.m.pinTime || 0) - (a.m.pinTime || 0); }); }
    function jumpTo(i) { var el = list.querySelector('.mbody[data-i="' + i + '"]'); if (!el) return; el.scrollIntoView({ block: "center" }); el.classList.add("flash"); setTimeout(function () { el.classList.remove("flash"); }, 1300); }
    function drawPins() {
      var bar = root.querySelector("#pins"); if (!bar) return;
      var arr = pinList();
      if (!arr.length) { bar.classList.remove("on"); bar.innerHTML = ""; return; }
      if (PIN_IDX >= arr.length) PIN_IDX = 0;
      var o = arr[PIN_IDX];
      var txt = plainOf(o.m).replace(/\[(?:用户发了表情|表情)[:：][^\]]*\]/g, "[表情]");
      if (!txt.trim()) txt = "[图片]";
      if (txt.length > 20) txt = txt.slice(0, 20) + "…";
      bar.classList.add("on");
      bar.innerHTML = '<div class="ptx" id="ptx">' + (arr.length > 1 ? '<span class="pcnt">' + (PIN_IDX + 1) + "/" + arr.length + '</span>' : "") + esc(txt) + '</div>' +
        (arr.length > 1 ? '<button class="pnav" id="pprev" type="button">‹</button><button class="pnav" id="pnext" type="button">›</button>' : "");
      bar.querySelector("#ptx").onclick = function () { jumpTo(o.i); };
      if (arr.length > 1) {
        bar.querySelector("#pprev").onclick = function () { PIN_IDX = (PIN_IDX - 1 + arr.length) % arr.length; drawPins(); };
        bar.querySelector("#pnext").onclick = function () { PIN_IDX = (PIN_IDX + 1) % arr.length; drawPins(); };
      }
    }
    function pinMsg(i) { var m = HIST[i]; if (!m) return; if (m.pin) { m.pin = false; m.pinTime = 0; } else { var pins = pinList(); if (pins.length >= 3) { var old = pins[pins.length - 1]; old.m.pin = false; old.m.pinTime = 0; } m.pin = true; m.pinTime = Date.now(); PIN_IDX = 0; } saveHist(); draw(); }
    function favMsg(i) { var m = HIST[i]; if (!m) return; m.fav = !m.fav; saveHist(); draw(); }
    function pinState(i) { var m = HIST[i] || {}; return { pin: !!m.pin, fav: !!m.fav }; }
    var HMC = (typeof WeakMap === "function") ? new WeakMap() : null;
    function strHash2(x) { var t = String(x == null ? "" : x), h = 0; for (var q = 0; q < t.length; q++) h = (h * 31 + t.charCodeAt(q)) | 0; return h; }
    function msgSig(m, i, prevRole, lastT, lastDay, anim) {
      var c = m.content, cs = "";
      if (typeof c === "string") cs = c.length + ":" + strHash2(c);
      else if (Array.isArray(c)) { for (var q = 0; q < c.length; q++) { var pp = c[q] || {}; cs += (pp.type || "") + (pp.text ? pp.text.length + ":" + strHash2(pp.text) : "") + (pp.image_url ? (pp.image_url.url || "").length : "") + "|"; } }
      return [m.role, m.t || 0, prevRole, lastT, lastDay, anim ? 1 : 0, m.note ? 1 : 0, m.v || 0, m.vtext || "", m.vdur || 0, m._topen ? 1 : 0, m.thinking ? (String(m.thinking).length + ":" + strHash2(m.thinking)) : "", m.thinkSecs || 0, m.card ? 1 : 0, m.rx ? JSON.stringify(m.rx) : "", m.fav ? 1 : 0, m.pin ? 1 : 0, cs, SET.nameHe || "", SET.nameMe || "", SET.nick || "", ava("he").length, ava("me").length, SET.bubbleSplit !== false ? 1 : 0, m._live ? 1 : 0].join("~");
    }
    function draw(typing) {
      var __tDraw0 = (window.performance && performance.now) ? performance.now() : Date.now();
      if (window.console && console.time) console.time("[perf] draw");
      var CLIPS = [];
      function inlineMd(x) {
        var o = esc(x);
        o = o.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
        o = o.replace(/`([^`\n]+)`/g, "<code>$1</code>");
        return o;
      }
      function mdH(txt) {
        var parts = String(txt).split("```"), out = "", k;
        for (k = 0; k < parts.length; k++) {
          if (k % 2 === 1) {
            var body = parts[k], lang2 = "";
            var nl2 = body.indexOf("\n");
            if (nl2 >= 0) { lang2 = body.slice(0, nl2).trim().toLowerCase(); body = body.slice(nl2 + 1); }
            body = body.replace(/\s+$/, "");
            if (!body) { out += ""; continue; }
            CLIPS.push(body);
            var idx = CLIPS.length - 1;
            var isHtml = /^\s*<(!DOCTYPE|html)/i.test(body);
            if (isHtml) {
              var hh = 0;
              for (var q = 0; q < body.length; q++) { hh = (hh * 31 + body.charCodeAt(q)) | 0; }
              var fname = "page_" + Math.abs(hh) + ".html";
              var kb = Math.max(1, Math.round(new Blob([body]).size / 1024));
              out += '<div class="fcard" data-c="' + idx + '" data-src="' + encodeURIComponent(body).replace(/'/g, "%27") + '" data-fname="' + fname + '" role="button"><span class="fico">&lt;/&gt;</span><div class="fbody"><b>' + fname + '</b><small>' + kb + ' KB · 点击打开</small></div></div>';
            } else {
              var LG2 = {js:"javascript", javascript:"javascript", jsx:"javascript", ts:"typescript", typescript:"typescript", css:"css", html:"markup", xml:"markup", markup:"markup", json:"json", py:"python", python:"python", bash:"bash", sh:"bash", shell:"bash", clike:"clike"};
              var plang = LG2[lang2] || "";
              out += '<pre class="code"><button class="cp" data-c="' + idx + '" data-src="' + encodeURIComponent(body).replace(/'/g, "%27") + '" type="button">复制</button><code' + (plang ? ' class="language-' + plang + '"' : '') + '>' + esc(body) + '</code></pre>';
            }
          } else {
            var seg = parts[k];
            var lrx = /(https?:\/\/[^\s<>"']+)/g, lm, lp = 0, lo = '';
            while ((lm = lrx.exec(seg)) !== null) {
              lo += inlineMd(seg.slice(lp, lm.index));
              lo += '<a href="' + lm[1].replace(/"/g,'%22') + '" target="_blank" rel="noopener noreferrer">' + inlineMd(lm[1]) + '</a>';
              lp = lm.index + lm[1].length;
            }
            lo += inlineMd(seg.slice(lp));
            out += lo;
          }
        }
        return out;
      }
      function findStk(name) {
        var nm = String(name || "").trim();
        for (var k = 0; k < STK.length; k++) if ((STK[k].name || "").trim() === nm) return STK[k];
        return null;
      }
      function renderText(t) {
        t = String(t || "");
        var re = /\[(表情|用户发了表情)[:：]\s*([^\]）)]+?)\s*(?:[（(]([^)）]*)[)）])?\s*\]/g;
        var out = "", last = 0, m;
        while ((m = re.exec(t)) !== null) {
          out += mdH(clean(t.slice(last, m.index)));
          var st = findStk(m[2]);
          if (st) out += '<img class="stkimg" src="' + st.data + '" alt="">';
          last = m.index + m[0].length;
        }
        out += mdH(clean(t.slice(last)));
        return out;
      }
      function showRecord(title, lines) {
        var oldv = document.getElementById("rcview");
        if (oldv) oldv.parentNode.removeChild(oldv);
        var w = document.createElement("div");
        w.className = "rcview"; w.id = "rcview";
        w.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;width:100%;height:100%;z-index:600;"
          + "background:var(--paper,#fbf3f1);display:flex;flex-direction:column;box-sizing:border-box;overflow:hidden;"
          + "padding:calc(18px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom));";
        var body = "";
        if (!lines || !lines.length) body = '<div class="rcempty">这次通话没有留下文字记录。</div>';
        else body = lines.map(function (x) {
          var nm = x.who === "me" ? dispMe() : dispHe();
          return '<div><span class="who">' + esc(nm) + '</span>' + esc(x.text) + '</div>';
        }).join("");
        w.innerHTML = '<div class="rch"><span>' + esc(title) + '</span><button type="button">关闭</button></div><div class="rcb">' + body + '</div>';
        document.body.appendChild(w);
        w.querySelector(".rch button").onclick = function () { if (w.parentNode) w.parentNode.removeChild(w); };
      }

      /* 旧版通话没有单独记录，用 note 前后那批气泡还原 */
      function openLegacy(idx) {
        var m = HIST[idx];
        if (!m) return;
        var lines = [], j = idx - 1;
        var endT = m.t || Date.now();
        while (j >= 0) {
          var x = HIST[j];
          if (x.note) break;
          if (x.t && endT && (endT - x.t) > 60 * 60 * 1000) break;
          if (x.role === "user" || x.role === "assistant") {
            var txt = "";
            if (x.v === 1) txt = x.vtext || "";
            else if (Array.isArray(x.content)) txt = x.content.map(function (pp) { return pp && pp.type === "text" ? pp.text : ""; }).filter(Boolean).join(" ");
            else txt = String(x.content == null ? "" : x.content);
            txt = noTag(txt).trim();
            if (txt) lines.unshift({ who: x.role === "user" ? "me" : "he", text: txt });
          }
          j--;
          if (lines.length > 150) break;
        }
        showRecord((noTag(m.note) || "通话记录") + "（由聊天记录还原）", lines);
      }

      function cardsHtml(cs) {
        return cs.map(function (c) {
          var src = c.img ? String(c.img).replace(/"/g, "%22") : "";
          if (c.kind === "music") {
            return '<div class="mcard mu" data-play="' + esc(c.play || "") + '" data-link="' + esc(c.link || "") + '">' +
              '<div class="cdrow">' + (src ? '<img class="cdimg" loading="lazy" decoding="async" src="' + src + '" alt="">' : "") +
              '<div class="cdb"><div class="cdt">' + esc(c.title || "") + '</div><div class="cds">' + esc(c.sub || "") + '</div></div></div>' +
              '<div class="cdprog"><i></i></div>' +
              '<div class="cdfoot"><button class="cdgo" type="button">▶ 播放</button></div></div>';
          }
          return '<div class="mcard vd" data-link="' + esc(c.link || "") + '">' +
            '<div class="vdwrap">' + (src ? '<img class="vdcov" loading="lazy" decoding="async" src="' + src + '" alt="">' : "") + '</div>' +
            '<div class="vdt">' + esc(c.title || "") + '</div>' +
            '<div class="vdf"><span class="vds">' + esc(c.sub || "") + '</span><button class="cdgo2" type="button">打开</button></div></div>';
        }).join("");
      }
      /* 把一条回复切成几个气泡：先按换行分块，再按句末标点切句；
       表情包标签 [表情:xx] 单独一个气泡；太短的碎片并回上一句；最多 6 个气泡 */
    function splitBubbles(t) {
      var src = String(t || "").replace(/\r/g, "").trim();
      if (!src) return [];
      /* 1) 先把代码块整体抽出来（含流式未闭合的围栏），用占位符替换 */
      var blocks = [];
      var PH = "\u0001C";
      src = src.replace(/```[\s\S]*?```/g, function (mm) {
        blocks.push(mm);
        return "\n\u0001C" + (blocks.length - 1) + "\u0001\n";
      });
      var lastOpen = src.lastIndexOf("```");
      if (lastOpen >= 0) {
        var tail = src.slice(lastOpen);
        blocks.push(tail);
        src = src.slice(0, lastOpen) + "\n" + PH + (blocks.length - 1) + "\u0001\n";
      }
      src = src.replace(/`[^`\n]+`/g, function (mm) { blocks.push(mm); return "\u0001C" + (blocks.length - 1) + "\u0001"; });
      src = src.replace(/\*\*[^*\n]+\*\*/g, function (mm) { blocks.push(mm); return "\u0001C" + (blocks.length - 1) + "\u0001"; });
      function restore(x) {
        return String(x).replace(/\u0001C(\d+)\u0001/g, function (_, n) { return blocks[+n] || ""; });
      }
      function hasPh(x) { return /\u0001C\d+\u0001/.test(String(x)); }
      function isPh(x) { return /^\s*\u0001C\d+\u0001\s*$/.test(String(x)); }
      /* 2) 只对占位符之外的文字拆分（围栏已自带换行，独立成泡） */
      var out = [];
      src.split(/\n+/).forEach(function (block) {
        block = block.trim();
        if (!block) return;
        if (isPh(block)) { out.push(block); return; }
        var m = block.match(/\[表情:[^\]]*\]|[^。！？!?…~～；;]+[。！？!?…~～；;]*/g);
        (m || [block]).forEach(function (seg) {
          seg = String(seg).trim();
          if (seg) out.push(seg);
        });
      });
      /* 还是太长的（超过 28 字），再按逗号断一次；带占位符的不拆 */
      var out2 = [];
      out.forEach(function (seg) {
        if (hasPh(seg)) { out2.push(seg); return; }
        var len = seg.replace(/\[表情:[^\]]*\]/g, "").length;
        if (len <= 28) { out2.push(seg); return; }
        var parts = seg.match(/[^，,]+[，,]?/g) || [seg];
        var buf = "";
        parts.forEach(function (pt) {
          if (buf && (buf + pt).replace(/\[表情:[^\]]*\]/g, "").length > 36) { out2.push(buf); buf = pt; }
          else buf += pt;
        });
        if (buf) out2.push(buf);
      });
      out = out2;
      var res = [];
      out.forEach(function (seg) {
        if (isPh(seg)) { res.push(seg); return; }
        var isStk = /^\[表情:[^\]]*\]$/.test(seg);
        var bare = seg.replace(/\[表情:[^\]]*\]/g, "").replace(/[\s，,。！？!?…~～；;、]/g, "");
        if (!isStk && res.length && bare.length <= 2 && !hasPh(res[res.length - 1]) && !/^\[表情:/.test(res[res.length - 1])) {
          res[res.length - 1] += seg;      /* 太短的尾巴并回上一句 */
        } else {
          res.push(seg);
        }
      });
      if (res.length > 6) {
        /* 超出的并回最后一条，但不把代码块挤到别的气泡里 */
        var tailRes = [];
        for (var ri = 6; ri < res.length; ri++) {
          if (isPh(res[ri])) tailRes.push(res[ri]);
          else res[5] = res[5] + "\n" + res[ri];
        }
        res = res.slice(0, 6).concat(tailRes);
      }
      /* 3) 占位符还原，代码块各自成一条完整气泡 */
      return res.map(restore);
    }
    function renderContent(c) {
        if (typeof c === "string") return renderText(noTag(c));
        if (Array.isArray(c)) {
          var hh = "";
          c.forEach(function (p) {
            if (!p) return;
            if (p.type === "text") { if (p.text) hh += renderText(noTag(p.text)); }
            else if (p.type === "image_url") {
              var u = p.image_url && p.image_url.url ? p.image_url.url : "";
              if (u) hh += '<img class="mimg" loading="lazy" decoding="async" src="' + u.replace(/"/g, "%22") + '" alt="">';
            }
          });
          return hh;
        }
        return "";
      }
      var lastT = 0, lastDay = "", prevRole = "";
      var shown = showAllHist ? HIST.length : Math.min(HIST.length, showNHist);
      var startIdx = Math.max(0, HIST.length - shown);
      var h = HIST.slice(startIdx).map(function (m, k) {
        var i = startIdx + k;
        if (m.note) {
          prevRole = "";
          return '<div class="callcard" data-call="' + esc(m.callId || "") + '" data-i="' + i + '">' + esc(noTag(m.note)) + '</div>';
        }
        var u = m.role === "user";
        var nm = u ? dispMe() : dispHe();
        var ts = "";
        if (m.t) {
          var d = new Date(m.t), p2 = function (n) { return (n < 10 ? "0" : "") + n; };
          var day = d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate());
          if (!lastT || m.t - lastT >= 5 * 60 * 1000 || day !== lastDay) {
            var hm = p2(d.getHours()) + ":" + p2(d.getMinutes());
            ts = '<div class="mts">' + (day !== lastDay ? (d.getMonth() + 1) + "." + p2(d.getDate()) + " " + hm : hm) + '</div>';
          }
          lastT = m.t; lastDay = day;
        }
        var rxHtml = "";
        if (m.rx && Object.keys(m.rx).length) { rxHtml = '<div class="rx">' + Object.keys(m.rx).map(function (e) { return '<span class="rxk">' + e + (m.rx[e] > 1 ? " " + m.rx[e] : "") + '</span>'; }).join("") + '</div>'; }
        var __anim = (i >= HIST.length - 3);
        var __sig = (!m._live && HMC) ? msgSig(m, i, prevRole, lastT, lastDay, __anim) : null;
        if (__sig) { var __hit = HMC.get(m); if (__hit && __hit.sig === __sig) { prevRole = m.role; return __hit.html; } }
        var contentHtml = renderContent(m.content);
        var pureStk = /^<img\b[^>]*class="stkimg"[^>]*>$/.test(String(contentHtml).trim());
        var _imgs = [], _txt = "", _cards = [];
        if (m.card) _cards.push(m.card);
        if (Array.isArray(m.content)) {
          m.content.forEach(function (p) {
            if (!p) return;
            if (p.type === "image_url") { var uu = p.image_url && p.image_url.url ? p.image_url.url : ""; if (uu) _imgs.push(uu); }
            else if (p.type === "text" && p.text) { _txt += (_txt ? "\n" : "") + p.text; }
          });
        }
        var thinkHtml = "";
        if (!u && (SET.thinkShow !== false) && (m.thinking || m._live)) {
          var _live = !!m._live;
          var _secs = _live
            ? Math.max(1, Math.round((Date.now() - (m._t0 || Date.now())) / 1000))
            : (+m.thinkSecs || 1);
          var _open = _live ? !!SET.thinkOpen : !!m._topen;
          var _tok = m.thinkTokens ? ('<div class="tc-tok">reasoning_tokens ' + m.thinkTokens + '</div>') : "";
          var _ico = _live ? '<i class="tc-dot"></i>' : "✳";
          var _lb = _live ? ("思考中… " + _secs + "s") : ("思考了 " + _secs + " 秒");
          thinkHtml = '<div class="tc-wrap' + (_open ? " tc-open" : "") + (_live ? " tc-live" : "") + '" data-tc="' + i + '">'
            + '<button class="tc-cap" type="button"><span class="tc-ico">' + _ico + '</span>'
            + '<span class="tc-lb">' + _lb + '</span><span class="tc-arr">⌄</span></button>'
            + '<div class="tc-pan"><div class="tc-clip"><div class="tc-body"><span class="tc-txt">'
            + ((_open || _live) ? esc(String(m.thinking || "").replace(/用户/g, dispMe())) : "")
            + '</span>' + _tok + '</div></div></div></div>';
        }
        var _body = "";
        if (m.v) { _body = voiceBubbleHtml(i, m, u); }
        else {
          if (_imgs.length) _body += '<div class="mimgs">' + _imgs.map(function (uu) { return '<img class="mimg" loading="lazy" decoding="async" src="' + uu.replace(/"/g, "%22") + '" alt="">'; }).join("") + '</div>';
          if (_txt.trim()) {
            var _segs = (!u && SET.bubbleSplit !== false) ? splitBubbles(_txt) : [_txt];
            var _ttsb = !u ? '<button class="ttsbtn" type="button" data-tts="' + i + '" aria-label="朗读"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg></button>' : "";
            if (_segs.length > 1) {
              _body += '<div class="ttswrap multi' + (_imgs.length ? " hasimg" : "") + '">'
                + _segs.map(function (sg, si) {
                    return '<div class="m ' + (u ? "u" : "a") + '">' + renderText(sg) + '</div>';
                  }).join("")
                + _ttsb + '</div>';
            } else {
              _body += '<div class="ttswrap"><div class="m ' + (u ? "u" : "a") + (_imgs.length ? " hasimg" : "") + '">' + renderText(_txt) + '</div>' + _ttsb + '</div>';
            }
          }
          if (_cards.length) _body += '<div class="cards">' + cardsHtml(_cards) + '</div>';
          if (!_imgs.length && !_txt.trim() && !_cards.length) {
            /* 老数据里 content 是纯字符串，走的是这一支，也要拆 */
            var _raw = (typeof m.content === "string") ? m.content : "";
            var _segs2 = (!u && SET.bubbleSplit !== false && _raw) ? splitBubbles(_raw) : [];
            if (_segs2.length > 1) {
              _body += '<div class="ttswrap multi">'
                + _segs2.map(function (sg) { return '<div class="m a">' + renderText(sg) + '</div>'; }).join("")
                + '</div>';
            } else {
              _body += '<div class="m ' + (u ? "u" : "a") + (pureStk ? " stkonly" : "") + '">' + contentHtml + '</div>';
            }
          }
        }
        var grp = !!prevRole && prevRole === m.role && !ts;
        prevRole = m.role;
        var __rowHtml = '<div class="mrow ' + (u ? "u" : "a") + (grp ? " grp" : "") + (i >= HIST.length - 3 ? " anim" : "") + '"><img class="av" src="' + ava(u ? "me" : "he") + '" alt=""><div class="mc ' + (u ? "u" : "a") + '"><div class="nm">' + esc(nm) + '</div><div class="mbody" data-i="' + i + '">' + thinkHtml + _body + '</div>' + rxHtml + ts + "</div></div>";
        if (__sig && HMC) { try { HMC.set(m, { sig: __sig, html: __rowHtml }); } catch (e) {} }
        return __rowHtml;
      }).join("");
      if (startIdx > 0) h = '<div class="m e" id="moreHist" style="cursor:pointer">↑ 还有 ' + startIdx + ' 条更早的，点开看看</div>' + h;
      if (!HIST.length && !HReady && !typing) h = '<div class="m e">正在加载…</div>';
      else if (!HIST.length && !typing) h = '<div class="m e">还没有聊天记录。先点右上角 ⚙ 填好接口、API Key 和角色设定。</div>';
      if (typing) h += '<div class="mrow a"><img class="av" src="' + ava("he") + '" alt=""><div class="mc a"><div class="nm">' + esc(dispHe()) + '</div><div class="m a"><span class="dots"><span></span><span></span><span></span></span></div></div></div>';
      if (ERR) h += '<div class="m e">' + esc(ERR) + '<br><button id="cr">重试</button></div>';
      var _tl = Date.now();
      list.innerHTML = h;
      _typewriter(list);
      (function () {
        var hb = root.querySelector("#hubbar");
        if (!hb) return;
        if (HUBST.on) {
          var t = root.querySelector("#hubtxt");
          if (t) t.textContent = HUBST.text;
          hb.classList.add("on");
        }
        var hx = root.querySelector("#hubx");
        if (hx) hx.onclick = function () { HUBST.on = false; hb.classList.remove("on"); };
      })();
      if (!window.__bootDraw) window.__bootDraw = {};
      if (!window.__bootDraw.first) {
        window.__bootDraw.first = (Date.now() - _tl) + "ms/" + h.length + "B/" + shown + "条";
      }
      if (window.Prism) { [].forEach.call(list.querySelectorAll("pre.code code[class*='language-']"), function (cd) { try { Prism.highlightElement(cd); } catch (e) {} }); }
      if (window.console && console.timeEnd) console.timeEnd("[perf] draw");
      try { console.log("[perf] draw ms=" + Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - __tDraw0) + " shown=" + shown + " hist=" + HIST.length); } catch (e) {}
      try { ensureWard(root); } catch (e) {}
      try { if (document.body.classList.contains("t-ward") && !HIST.length && !typing) { var em = list.querySelector(".m.e"); if (em && em.textContent.indexOf("正在加载") < 0) em.textContent = "病房 0 号 · 暂无其他病人"; } } catch (e) {}
      var mb = list.querySelector("#moreHist");
      if (mb) mb.onclick = function () {
        if (showNHist >= HIST.length) showAllHist = true; else showNHist += 30;
        draw(false);
        setTimeout(function () { list.scrollTop = 0; }, 50);
      };
      list.scrollTop = list.scrollHeight;
      if (window.__bootHook) {
        try {
          window.__bootDraw = window.__bootDraw || {};
          if (!window.__bootDraw.skeleton) window.__bootDraw.skeleton = (Date.now() - (window.__skT0 || Date.now())) + "ms";
        } catch (e) {}
        var _bh = window.__bootHook; window.__bootHook = null;
        try { _bh("firstRender"); } catch (e) {}
      }
      [].forEach.call(list.querySelectorAll(".cp"), function (b) {
        b.onclick = function () {
          var c = "";
          try { c = decodeURIComponent(b.getAttribute("data-src") || ""); } catch (e) { c = ""; }
          if (!c) c = CLIPS[+b.getAttribute("data-c")] || "";
          function done() { b.textContent = "已复制"; setTimeout(function () { b.textContent = "复制"; }, 1200); }
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(c).then(done, done); }
            else { var t2 = document.createElement("textarea"); t2.value = c; t2.style.position = "fixed"; t2.style.opacity = "0"; document.body.appendChild(t2); t2.select(); document.execCommand("copy"); t2.remove(); done(); }
          } catch (e) { done(); }
        };
      });
      [].forEach.call(list.querySelectorAll(".callcard"), function (b) {
        b.onclick = function () {
          var id = b.getAttribute("data-call");
          if (id && window.CALL && CALL.openRecord) { CALL.openRecord(id); return; }
          openLegacy(+b.getAttribute("data-i"));
        };
      });
      [].forEach.call(list.querySelectorAll(".fcard"), function (b) {
        b.onclick = function () {
          var c = "";
          try { c = decodeURIComponent(b.getAttribute("data-src") || ""); } catch (e) { c = ""; }
          if (!c) c = CLIPS[+b.getAttribute("data-c")] || "";
          try { console.log("[fcard] len=" + c.length + " head=" + c.slice(0, 100)); } catch (e) {}
          var fname = b.getAttribute("data-fname") || ("page_" + Date.now() + ".html");
          var SH = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Share;
          var HB = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.HisBrowser;
          if (HB && HB.open) {
            try { HB.open({ title: fname, html: c }); return; } catch (e) {}
            HB.open({ title: fname, html: c }).then(function () {}, function () {});
            return;
          }
          if (FS && SH) {
            FS.writeFile({ path: fname, data: c, directory: "CACHE", encoding: "utf8", recursive: true })
              .then(function () { return FS.getUri({ path: fname, directory: "CACHE" }); })
              .then(function (res) { return SH.share({ title: fname, url: res.uri, dialogTitle: "打开方式" }); })
              .catch(function () { try { if (HB && HB.open) HB.open({ title: fname, html: c }); } catch (e) {} });
          } else if (FS) {
            FS.writeFile({ path: fname, data: c, directory: "CACHE", encoding: "utf8", recursive: true });
          } else {
            var blob = new Blob([c], { type: "text/html" });
            var url = URL.createObjectURL(blob);
            var a = document.createElement("a");
            a.href = url; a.download = fname;
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
          }
        };
      });
      [].forEach.call(list.querySelectorAll(".tc-wrap"), function (w) {
        var cap = w.querySelector(".tc-cap");
        if (!cap) return;
        cap.onclick = function (e) {
          e.stopPropagation();
          var t0 = (window.performance && performance.now) ? performance.now() : 0;
          var on = w.classList.toggle("tc-open");
          var t1 = (window.performance && performance.now) ? performance.now() : 0;
          var ix = +w.getAttribute("data-tc"), mm = HIST[ix];
          if (mm && !mm._live) mm._topen = on;   /* 只记内存，不写盘 */
          var bd = w.querySelector(".tc-body");
          if (on && bd) {
            var txt = bd.querySelector(".tc-txt");
            if (txt && !txt.textContent) txt.textContent = (mm && mm.thinking) || "";  /* 首次展开才写入 */
            /* 只有内容真的超出面板高度才滚，而且不用平滑滚动 */
            if (bd.scrollHeight - bd.clientHeight > 4) bd.scrollTop = bd.scrollHeight;
          }
          if (t0) {
            var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
            raf(function () {
              var t2 = performance.now();
              try { console.log("[tc] click->class " + (t1 - t0).toFixed(2) + "ms, ->next frame " + (t2 - t0).toFixed(2) + "ms"); } catch (e) {}
            });
          }
        };
        var lb = w.querySelector(".tc-body");
        if (lb && w.classList.contains("tc-live") && w.classList.contains("tc-open") && lb.scrollHeight - lb.clientHeight > 4) {
          lb.scrollTop = lb.scrollHeight;
        }
      });
      [].forEach.call(list.querySelectorAll(".ttsbtn"), function (b) { b.onclick = function (e) { e.stopPropagation(); toggleTTs(+b.getAttribute("data-tts"), b); }; });
      [].forEach.call(list.querySelectorAll("[data-vp]"), function (b) { b.onclick = function (e) { e.stopPropagation(); toggleVoice(+b.getAttribute("data-vp")); }; });
      var r = root.querySelector("#cr");
      if (r) r.onclick = ask;
      list.addEventListener("click", function (e) {
        if (e.target === list) { closePanel(); closePlus(); }
      });
      drawPins();
      if (PENDING_JUMP >= 0) { var _pj = PENDING_JUMP; PENDING_JUMP = -1; setTimeout(function () { jumpTo(_pj); }, 80); }
    }

    function makeAIVoice(idx) {
      if (!window.TTS) return;
      var m = HIST[idx]; if (!m) return;
      TTS.getAudio(m.vtext).then(function (url) {
        return new Promise(function (res) { var a = new Audio(url); a.onloadedmetadata = function () { if (isFinite(a.duration) && a.duration > 0) m.vdur = a.duration; res(); }; a.onerror = res; setTimeout(res, 3000); });
      }).then(function () { m._vurl = m._vurl || undefined; saveHist(); draw(); }).catch(function (e) {
        var mm = HIST[idx]; if (!mm) return; mm.v = 0; delete mm.vtext; mm.vdur = 0; saveHist();
        ERR = "语音生成失败：" + (e && e.message || e); draw();
      });
    }
    /* ===== 思考模式：参数与回传策略集中在这里 ===== */
    /* 要不要带思考、带多强。isCall=true 是通话。 */
    function thinkMode(isCall) {
      var on = isCall ? !!SET.thinkCall : !!SET.thinkChat;
      if (!on) return null;
      var eff = isCall ? (SET.thinkCallEffort || "low") : (SET.thinkEffort || "high");
      if (["low", "high", "max"].indexOf(eff) < 0) eff = isCall ? "low" : "high";
      return { thinking: { type: "enabled" }, reasoning_effort: eff };
    }
    /* 是否把 reasoning_content 回传给 API —— 只此一处，别在别的地方散写。
     * 【坑】一旦请求里带 tools（以后让 助手 操作手机就会用到工具调用），
     * 同一轮的每次工具调用循环都必须把上一轮返回的 reasoning_content 原样回传，
     * 少一次就 400。不带 tools 时不要回传：传了会被忽略，还白花 token。
     * 将来接工具：把 hasTools 置 true，并在 push 历史时保留 assistant 的 reasoning_content。 */
    function withReasoning(msgs, opt) {
      var useTools = !!(opt && opt.hasTools);
      if (useTools) return msgs;
      return msgs.map(function (m) {
        if (!m || m.reasoning_content === undefined) return m;
        var c = {};
        for (var k in m) if (k !== "reasoning_content") c[k] = m[k];
        return c;
      });
    }
    function ask() {
      if (window.console && console.time) console.time("[perf] ask");
      if (busy) return;
      if (!SET.apiKey) { ERR = "还没有填 API Key，点右上角 ⚙ 设置。"; return draw(); }
      busy = true; ERR = "";
      var __tA0 = (window.performance && performance.now) ? performance.now() : Date.now();
      var msgs = HIST.slice(-30).map(function (m) {
        if (m.note) return null;
        var c = m.content;
        if (Array.isArray(c)) {
          var hasImg = c.some(function (p) { return p && p.type === "image_url"; });
          var vis = !!(window.VISION && VISION.on && VISION.on());
          if (!hasImg || !vis) return { role: m.role, content: c };
          var ps = [];
          c.forEach(function (p) { if (p && p.type === "text" && p.text) ps.push(p.text); });
          if (m.vdesc && m.vdesc.length) {
            m.vdesc.forEach(function (d, i) { if (d) ps.push((m.vdesc.length > 1 ? "（第" + (i + 1) + "张图：" : "（图：") + d + "）"); });
          } else {
            ps.push("（她发了一张图）");
          }
          return { role: m.role, content: ps.join("\n") };
        }
        return { role: m.role, content: c };
      }).filter(function (x) { return !!x; });
      msgs = withReasoning(msgs, { hasTools: false });   /* 思考内容不回传 */
      var sys = buildSystem();
      if (sys) msgs.unshift({ role: "system", content: sys });

      var tp = thinkMode(false);
      try { console.log("[perf] ask buildMsgs ms=" + Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - __tA0) + " n=" + msgs.length); } catch (e) {}
      var body = { model: SET.model, messages: msgs, stream: true };
      try {
        var _reqDump = JSON.stringify(body);
        window.__lastReq = _reqDump;
        localStorage.setItem("nb.lastReq", _reqDump.length > 400000 ? _reqDump.slice(0, 400000) : _reqDump);
        console.log("[req] size=" + _reqDump.length + " " + _reqDump.slice(0, 3000));
      } catch (e0) {}
      if (tp) { body.thinking = tp.thinking; body.reasoning_effort = tp.reasoning_effort; }

      /* 先插一条占位消息，边收边重画 */
      var live = { role: "assistant", content: "", t: Date.now(), thinking: "", thinkSecs: 0, _live: true };
      HIST.push(live);
      var thinkT0 = 0, thinkT1 = 0, thinkTokens = 0;
      var lastPaint = 0, tick = null, done = false, liveIdx = HIST.length - 1;
      /* 只追加占位气泡，不重建整张列表 */
      try {
        var ph = '<div class="mrow a anim"><img class="av" src="' + ava("he") + '" alt=""><div class="mc a"><div class="nm">' + esc(dispHe()) + '</div><div class="mbody" data-i="' + liveIdx + '"><div class="m a"></div></div></div></div>';
        list.insertAdjacentHTML("beforeend", ph);
        list.scrollTop = list.scrollHeight;
      } catch (e) { try { draw(); } catch (e2) {} }
      function liveRow() {
        return (list && list.querySelector) ? list.querySelector('.mbody[data-i="' + liveIdx + '"]') : null;
      }
      function secsNow() { return Math.max(1, Math.round((Date.now() - (live._t0 || Date.now())) / 1000)); }
      /* 流式期间只改这一条消息里的几个文本节点，不动整张列表 */
      function paint(force) {
        var now = Date.now();
        if (!force && now - lastPaint < 150) return;
        lastPaint = now;
        var row = liveRow();
        if (!row) { try { draw(); } catch (e) {} return; }
        var lbEl = row.querySelector(".tc-lb");
        if (lbEl) lbEl.textContent = "思考中… " + secsNow() + "s";
        var bd = row.querySelector(".tc-body");
        if (bd) {
          var tx = bd.querySelector(".tc-txt");
          if (tx) tx.textContent = live.thinking || "…";
          var w = row.querySelector(".tc-wrap");
          if (w && w.classList.contains("tc-open") && bd.scrollHeight - bd.clientHeight > 4) bd.scrollTop = bd.scrollHeight;
        }
        var bub = row.querySelector(".m.a");
        if (bub) bub.textContent = live.content || "";
      }
      /* 秒数自己走，不等下一块数据 */
      tick = setInterval(function () {
        if (!live._t0) return;
        var row = liveRow(); if (!row) return;
        var lbEl = row.querySelector(".tc-lb");
        if (lbEl) lbEl.textContent = "思考中… " + secsNow() + "s";
      }, 500);
      function cleanup(fail) {
        if (done) return; done = true;
        busy = false;
        if (tick) { clearInterval(tick); tick = null; }
        var idx = HIST.indexOf(live);
        if (fail) {
          if (idx >= 0) HIST.splice(idx, 1);
          if (window.Sfx) Sfx.err();
          ERR = netMsg(fail); draw(); return;
        }
        delete live._live;
        if (!thinkT1 && thinkT0) thinkT1 = Date.now();
        live.thinkSecs = (thinkT0 && thinkT1) ? Math.max(1, Math.round((thinkT1 - thinkT0) / 1000)) : 0;
        if (thinkTokens) live.thinkTokens = thinkTokens;
        delete live._t0;
        if (!String(live.thinking || "").trim()) { delete live.thinking; live.thinkSecs = 0; }
        var _c = String(live.content || ""), _wantVoice = false;
        if (/^\s*\[语音\]/.test(_c)) { _wantVoice = true; _c = _c.replace(/^\s*\[语音\]\s*/, ""); }
        live.content = _c;
        live.v = _wantVoice ? 2 : 0;
        if (_wantVoice) live.vtext = _c;
        if (_wantVoice) makeAIVoice(idx);
        if (window.Sfx) Sfx.recv();
        var _simple = !_wantVoice && !live.card && !live.thinking && _c.indexOf("```") < 0 && _c.indexOf("**") < 0 && _c.indexOf("`") < 0 && _c.indexOf("[") < 0 && _c.indexOf("http") < 0 && _c.indexOf("\n") < 0 && !(window.SET && SET.bubbleSplit !== false && _c.length > 60);
        if (_simple) {
          try {
            var lr = liveRow();
            if (lr) {
              var lrow = lr.closest ? lr.closest(".mrow") : null;
              if (lrow) { lrow.classList.remove("grp"); }
              var lb2 = lr.querySelector(".m.a");
              if (lb2) { lb2.textContent = _c; }
              var rm = lr.querySelector(".tc-wrap"); if (rm && rm.parentNode) rm.parentNode.removeChild(rm);
              list.scrollTop = list.scrollHeight;
            } else { draw(); }
          } catch (e) { draw(); }
        } else { draw(); }
        saveHist().then(function () {
          if (window.NOTIFY) { try { NOTIFY.notifyReply({ title: dispHe(), text: _c, avatar: ava("he") }); } catch (e3) {} }
          if (window.MEMORY && MEMORY.rememberNow) { try { MEMORY.rememberNow(); } catch (e2) {} }
          if (!_wantVoice && window.TTS && TTS.autoRead() && _c) { try { stopVoice(); } catch (e) {} TTS.speak(_c).catch(function () {}); }
        });
      }

      var to = setTimeout(function () { try { ctrl.abort(); } catch (e) {} cleanup(new Error("超时（120 秒没有回应）")); }, 120000);
      var ctrl = window.AbortController ? new AbortController() : null;
      var opts = {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
        body: JSON.stringify(body)
      };
      if (ctrl) opts.signal = ctrl.signal;

      fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", opts).then(function (r) {
        if (!r.ok) {
          return r.text().then(function (t) { throw new Error("HTTP " + r.status + " " + t.slice(0, 160)); });
        }
        var reader = r.body && r.body.getReader ? r.body.getReader() : null;
        if (!reader) {
          return r.text().then(function (t) { parseChunk(t); });
        }
        var dec = new TextDecoder("utf-8");
        var buf = "";
        function pump() {
          return reader.read().then(function (res) {
            if (res.done) { if (buf) parseChunk(buf); return; }
            buf += dec.decode(res.value, { stream: true });
            var parts = buf.split("\n");
            buf = parts.pop();
            parts.forEach(function (line) {
              line = line.trim();
              if (line.indexOf("data:") !== 0) return;
              var d = line.slice(5).trim();
              if (d === "[DONE]") return;
              parseChunk(d);
            });
            return pump();
          });
        }
        return pump();
      }).then(function () {
        clearTimeout(to);
        if (!String(live.content || "").trim() && !String(live.thinking || "").trim()) throw new Error("返回里没有内容");
        cleanup(null);
      }).catch(function (e) {
        clearTimeout(to);
        cleanup(e);
      });

      function parseChunk(raw) {
        var j;
        try { j = JSON.parse(raw); } catch (e) { return; }
        if (j.usage && j.usage.completion_tokens_details && j.usage.completion_tokens_details.reasoning_tokens) {
          thinkTokens = j.usage.completion_tokens_details.reasoning_tokens;
        }
        var ch = j.choices && j.choices[0];
        if (!ch) return;
        var d = ch.delta || {};
        var rc = d.reasoning_content;
        if (rc) {
          if (!thinkT0) { thinkT0 = Date.now(); live._t0 = thinkT0; }
          live.thinking = (live.thinking || "") + rc;
          paint(false);
          return;
        }
        var ct = d.content;
        if (ct) {
          if (thinkT0 && !thinkT1) thinkT1 = Date.now();
          live.content = (live.content || "") + ct;
          /* 正文一开始，思考就结束：顺手把秒数先算出来 */
          paint(false);
        }
      }
    }

    /* ---- 通话用：发一句、拿回复，不触发自动朗读 ---- */
    function callSend(text, kind, ctx) {
      if (!HReady) return ensureHist().then(function () { return callSend(text, kind, ctx); });
      var msgs = HIST.slice(-20).map(function (mm) {
        if (mm.note) return null;
        var c = mm.content;
        if (Array.isArray(c)) {
          var hasImg = c.some(function (p) { return p && p.type === "image_url"; });
          var vis = !!(window.VISION && VISION.on && VISION.on());
          if (!hasImg || !vis) return { role: mm.role, content: c };
          var ps = [];
          c.forEach(function (p) { if (p && p.type === "text" && p.text) ps.push(p.text); });
          if (mm.vdesc && mm.vdesc.length) {
            mm.vdesc.forEach(function (d, i) { if (d) ps.push("（图：" + d + "）"); });
          } else ps.push("（她发了一张图）");
          return { role: mm.role, content: ps.join("\n") };
        }
        return { role: mm.role, content: c };
      }).filter(function (x) { return !!x; });
      (ctx || []).forEach(function (x) {
        if (!x || !x.text) return;
        msgs.push({ role: x.who === "me" ? "user" : "assistant", content: String(x.text).replace(/\[语音\]/g, "") });
      });
      msgs.push({ role: "user", content: text });
      var sys = buildSystem();
      if (sys) msgs.unshift({ role: "system", content: sys });
      if (kind) msgs.push({ role: "system", content: "（这一轮是" + (kind === "video" ? "视频" : "语音") + "通话，你在说话而不是打字：只回一到两句很短的口语，语气自然，禁止使用 emoji、颜文字、表情符号、列表、Markdown、[表情:xx] 标记，也不要描写动作和场景。）" });
      return new Promise(function (res, rej) {
        fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
          body: JSON.stringify({ model: SET.model, messages: msgs })
        }).then(function (r) {
          return r.text().then(function (t) {
            if (!r.ok) throw new Error("HTTP " + r.status + " " + t.slice(0, 120));
            return JSON.parse(t);
          });
        }).then(function (j) {
          var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          c = String(c || "").replace(/^\s*\[语音\]\s*/, "").trim();
          if (!c) throw new Error("没有内容");
          res(c);
        }).catch(function (e) { rej(new Error(netMsg(e))); });
      });
    }
    /* 流式：边出字边回调，把句子切出来给 TTS 播；返回完整文本 */
    function callSendStream(text, kind, ctx, onSentence, signal) {
      if (!HReady) return ensureHist().then(function () { return callSendStream(text, kind, ctx, onSentence, signal); });
      var msgs = HIST.slice(-20).map(function (mm) {
        if (mm.note) return null;
        var c = mm.content;
        if (Array.isArray(c)) {
          var hasImg = c.some(function (p) { return p && p.type === "image_url"; });
          var vis = !!(window.VISION && VISION.on && VISION.on());
          if (!hasImg || !vis) return { role: mm.role, content: c };
          var ps = [];
          c.forEach(function (p) { if (p && p.type === "text" && p.text) ps.push(p.text); });
          if (mm.vdesc && mm.vdesc.length) mm.vdesc.forEach(function (d) { if (d) ps.push("（图：" + d + "）"); });
          else ps.push("（她发了一张图）");
          return { role: mm.role, content: ps.join("\n") };
        }
        return { role: mm.role, content: c };
      }).filter(function (x) { return !!x; });
      (ctx || []).forEach(function (x) {
        if (!x || !x.text) return;
        msgs.push({ role: x.who === "me" ? "user" : "assistant", content: String(x.text).replace(/\[语音\]/g, "") });
      });
      msgs.push({ role: "user", content: text });
      var sys = buildSystem();
      if (sys) msgs.unshift({ role: "system", content: sys });
      if (kind) msgs.push({ role: "system", content: "（这一轮是" + (kind === "video" ? "视频" : "语音") + "通话，你在说话而不是打字：只回一到两句很短的口语，语气自然，禁止使用 emoji、颜文字、表情符号、列表、Markdown、[表情:xx] 标记，也不要描写动作和场景。）" });

      return new Promise(function (res, rej) {
        fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
          body: JSON.stringify({ model: SET.model, messages: msgs, stream: true }),
          signal: signal || undefined
        }).then(function (r) {
          if (!r.ok) return r.text().then(function (t) { throw new Error("HTTP " + r.status + " " + String(t).slice(0, 120)); });
          if (!r.body || !r.body.getReader) return r.text().then(function (t) {
            var j = JSON.parse(t);
            var c = String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").trim();
            if (!c) throw new Error("没有内容");
            if (onSentence) onSentence(c);
            return c;
          });
          var reader = r.body.getReader(), dec = new TextDecoder();
          var pend = "", acc = "", full = "";
          var cutRe = /[。！？!?…\n]/;
          function pull(final) {
            for (;;) {
              var mm = acc.match(cutRe);
              if (!mm) break;
              var i = acc.indexOf(mm[0]) + 1;
              var one = acc.slice(0, i).trim();
              acc = acc.slice(i);
              if (!one) continue;
              full += one;
              if (onSentence) onSentence(one);
            }
            if (!final && acc.length > 18) {
              var k = Math.max(acc.lastIndexOf("，"), acc.lastIndexOf(","), acc.lastIndexOf("、"));
              if (k > 7) {
                var one2 = acc.slice(0, k + 1).trim();
                acc = acc.slice(k + 1);
                if (one2) { full += one2; if (onSentence) onSentence(one2); }
              }
            }
            if (final && acc.trim()) { full += acc.trim(); if (onSentence) onSentence(acc.trim()); acc = ""; }
          }
          function pump() {
            return reader.read().then(function (d) {
              if (d.done) { pend += dec.decode(); if (pend) parseLines(true); pull(true); res(full.trim()); return; }
              pend += dec.decode(d.value, { stream: true });
              parseLines(false);
              return pump();
            });
          }
          function parseLines(final) {
            var lines = pend.split("\n");
            pend = final ? "" : lines.pop();
            for (var i = 0; i < lines.length; i++) {
              var ln = lines[i].trim();
              if (!ln || ln.indexOf("data:") !== 0) continue;
              var p = ln.slice(5).trim();
              if (p === "[DONE]") continue;
              try {
                var j = JSON.parse(p);
                var d0 = j.choices && j.choices[0] && (j.choices[0].delta || {});
                var tx = d0.content || "";
                if (tx) { acc += tx; pull(false); }
              } catch (e) {}
            }
          }
          return pump();
        }).then(function (t) { res(String(t || "").replace(/^\s*\[语音\]\s*/, "").trim()); })
          .catch(function (e) {
            if (e && (e.name === "AbortError" || /abort/i.test(String(e.message)))) { res(""); return; }
            rej(new Error(netMsg(e)));
          });
      });
    }
    function callNote(text, callId) {
      var m = { role: "system", note: text, content: "", t: Date.now() };
      if (callId) m.callId = callId;
      HIST.push(m); saveHist(); draw();
    }
    window.CHAT_API = {
      ready: function () { return !!SET.apiKey; },
      name: function () { return dispHe(); },
      nameMe: function () { return SET.nameMe || "我"; },
      nickMe: function () { return dispMe(); },
      avatar: function () { return ava("he"); },
      tpl: tpl,
      settings: function () { return SET; },
      saveSettings: saveSet,
      addMemory: function (text) {
        SET.memory = SET.memory || [];
        SET.memory.push({ text: text, t: Date.now() });
        return saveSet();
      },
      send: function (t, o) {
        if (window.MEMORY) { try { MEMORY.setTopic(t); MEMORY.onMessage(); MEMORY.load(); } catch (e) {} }
        return callSend(t, o);
      },
      sendStream: function (t, o, c, cb, sig) {
        if (window.MEMORY) { try { MEMORY.setTopic(t); MEMORY.onMessage(); MEMORY.load(); } catch (e) {} }
        return callSendStream(t, o, c, cb, sig);
      },
      note: callNote,
      hist: function () {
        var out = [];
        for (var i = 0; i < HIST.length; i++) {
          var m = HIST[i];
          if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
          var c = m.content, t = "";
          if (typeof c === "string") t = c;
          else if (c && c.length) {
            for (var j = 0; j < c.length; j++) {
              if (c[j] && c[j].type === "text") t += c[j].text;
            }
          }
          out.push({ role: m.role, text: String(t || "").replace(/\[语音\]/g, "").trim(), t: m.t || 0 });
        }
        return out;
      }
    };

    function appendQuickRow(m, i) {
      try {
        var u = m.role === "user";
        var txt = "", imgs = [];
        var c = m.content;
        if (Array.isArray(c)) { c.forEach(function (p) { if (!p) return; if (p.type === "text") txt += (txt ? "\n" : "") + (p.text || ""); else if (p.type === "image_url") imgs.push((p.image_url && p.image_url.url) || ""); }); }
        else txt = String(c == null ? "" : c);
        var inner = "";
        if (imgs.length) inner += '<div class="mimgs">' + imgs.filter(Boolean).map(function (uu) { return '<img class="mimg" src="' + uu.replace(/"/g, "%22") + '" alt="">'; }).join("") + '</div>';
        if (txt.trim()) inner += '<div class="m ' + (u ? "u" : "a") + '">' + esc(txt).replace(/\n/g, "<br>") + '</div>';
        if (!inner) inner = '<div class="m ' + (u ? "u" : "a") + '"></div>';
        var html = '<div class="mrow ' + (u ? "u" : "a") + ' anim"><img class="av" src="' + ava(u ? "me" : "he") + '" alt=""><div class="mc ' + (u ? "u" : "a") + '"><div class="nm">' + esc(u ? dispMe() : dispHe()) + '</div><div class="mbody" data-i="' + i + '"><div class="ttswrap">' + inner + '</div></div></div></div>';
        var old = list.querySelector('.mbody[data-i="' + i + '"]');
        if (old) { var orow = old.closest ? old.closest(".mrow") : null; if (orow) orow.parentNode.removeChild(orow); }
        list.insertAdjacentHTML("beforeend", html);
        list.scrollTop = list.scrollHeight;
      } catch (e) { try { draw(); } catch (e2) {} }
    }
    function send() {
      var __tS0 = (window.performance && performance.now) ? performance.now() : Date.now();
      if (window.console && console.time) console.time("[perf] send");
      var t = ta.value.trim();
      if ((!t && !pendingImgs.length) || busy) return;
      var qtext = t;
      if (quoting) {
        qtext = "> " + quoting.name + "：" + quoting.text.replace(/\n/g, "\n> ") + "\n\n" + t;
        clearQuote();
      }
      var imgs = pendingImgs.slice();
      pendingImgs = [];
      ta.value = ""; refreshSend(); renderImgs();
      if (window.Sfx) Sfx.send();
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
      var needLook = !!(imgs.length && window.VISION && VISION.on());
      /* 先同步把用户消息放进历史，马上画出来，不等任何异步 */
      var content;
      if (imgs.length) {
        var arr = [];
        if (qtext) arr.push({ type: "text", text: qtext });
        imgs.forEach(function (u) { arr.push({ type: "image_url", image_url: { url: u } }); });
        content = arr;
      } else {
        content = qtext;
      }
      var m = { role: "user", content: content, t: Date.now() };
      HIST.push(m);
      busy = true; ERR = "";
      var __tH = (window.performance && performance.now) ? performance.now() : Date.now();
      appendQuickRow(m, HIST.length - 1);
      try { console.log("[perf] send->append user bubble ms=" + Math.round(((window.performance && performance.now) ? performance.now() : Date.now()) - __tH)); } catch (e) {}
      if (needLook) toast("正在看图…");
      /* 写盘、看图、发请求全部丢到后面异步做 */
      setTimeout(function () {
        try { console.time && console.time("[perf] saveHist"); } catch (e) {}
        var pf = saveHist();
        if (pf && pf.then) pf.then(function () { try { console.timeEnd && console.timeEnd("[perf] saveHist"); } catch (e) {} }, function () {});
      }, 0);
      function cont() {
        var __tC0 = (window.performance && performance.now) ? performance.now() : Date.now();
        try { console.log("[perf] send prep ms=" + Math.round(__tC0 - __tS0)); } catch (e) {}
        /* 手机操作：先说一句之后，看这句是不是要他动手机 */
        if (window.AUTUI && AUTUI.chatBridge && AUTUI.chatBridge.enabled() && qtext && !imgs.length) {
          AUTUI.chatBridge.route(qtext).then(function (goal) {
            if (!goal) { busy = false; draw(); ask(); return; }
            try { if (window.CHAT_API && CHAT_API.note) CHAT_API.note("（我去手机上做：" + goal + "）"); } catch (e) {}
            draw();
            AUTUI.chatBridge.run(goal, function (line) { try { console.log("[autoui] " + line); } catch (e) {} })
              .then(function (r) {
                HIST.push({ role: "assistant", content: r.say, t: Date.now() });
                saveHist(); busy = false; draw();
                if (window.Sfx) Sfx.recv();
              })
              .catch(function (e) {
                busy = false; ERR = "手机操作出错：" + ((e && e.message) || e); draw();
              });
          }).catch(function () { busy = false; draw(); ask(); });
          return;
        }
        busy = false; ask();
        try { console.timeEnd && console.timeEnd("[perf] send"); } catch (e) {}
      }
      if (needLook) {
        VISION.describeAll(imgs).then(function (descs) {
          if (descs && descs.length) m.vdesc = descs;
          cont();
        }).catch(function (e) {
          busy = false; ERR = "没看清这张图：" + ((e && e.message) || e); draw();
        });
      } else {
        requestAnimationFrame ? requestAnimationFrame(function () { setTimeout(cont, 0); }) : setTimeout(cont, 0);
      }
    }

    function react(i, e) {
      var m = HIST[i]; if (!m || !e) return;
      if (!m.rx) m.rx = {};
      if (m.rx[e]) { m.rx[e]--; if (!m.rx[e]) delete m.rx[e]; }
      else m.rx[e] = 1;
      saveHist(); draw();
    }
    root.querySelector("#cb").onclick = send;
    var msBtn = root.querySelector("#ms");
    if (msBtn) msBtn.onclick = function () { if (window.MEMORY) MEMORY.open(document.body); };
    root.querySelector("#cs").onclick = function () { settings(root, opt); };
    draw();
  }

  /* ---------------- 设置（旧版表单 + 人设 + 记忆） ---------------- */
  /* 统一设置页排版：分区折叠 / 开关 / 字段对齐 / 按钮网格 */
  function organizeSettings(root) {
    var cf = root.querySelector(".cf"); if (!cf) return;
    var save = cf.querySelector(".savebar"), sm = cf.querySelector("#sm");
    var nodes = [].slice.call(cf.children).filter(function (n) { return n !== save && n !== sm; });
    var SEC = {}, cur = "外观";
    var ORDER = ["身份", "外观", "声音", "语音", "识图", "通话", "思考链", "听语气", "他与你", "记忆", "备份与数据", "接口"];
    function mapTitle(t) {
      if (/记忆/.test(t)) return "记忆";
      if (/消息音效|声音/.test(t)) return "声音";
      if (/备份|数据/.test(t)) return "备份与数据";
      if (/表情包/.test(t)) return "他与你";
      if (/识图/.test(t)) return "识图";
      if (/通话/.test(t)) return "通话";
      return t;
    }
    var KNOWN = ["外观", "声音", "消息音效", "语音", "识图", "通话", "思考链", "听语气", "他与你", "记忆", "备份与数据", "备份", "数据", "表情包", "接口"];
    function isTitle(lbl) {
      var t = String(lbl.textContent || "").trim();
      for (var i = 0; i < KNOWN.length; i++) {
        var k = KNOWN[i];
        if (t === k || t.indexOf(k + "（") === 0 || t.indexOf(k + "(") === 0) return true;
      }
      return false;
    }
    nodes.forEach(function (n) {
      if (n.tagName === "LABEL" && isTitle(n)) { cur = mapTitle(String(n.textContent || "").trim()); return; }
      if (n.tagName === "LABEL") {
        var lt = String(n.textContent || "").trim();
        if (/^(用户名字|用户昵称|用户称呼|角色中文名|角色英文名|身份记忆迁移)/.test(lt)) cur = "身份";
        else if (/^(接口地址|模型名|模型|API Key)/.test(lt)) cur = "接口";
        else if (/^(我的名字|对方的名字)/.test(lt)) cur = "外观";
      } else if (n.className && /ttsline/.test(n.className)) {
        var lb0 = n.querySelector ? n.querySelector("label") : null;
        var l0 = lb0 ? String(lb0.textContent || "").trim() : "";
        if (/^(\u8bb0\u5fc6\u5e93|\u9640\u87ba\u4eea\u89c6\u5dee|\u5fc3\u8df3\u9707\u52a8|\u8865\u7f6e\u9876\u6838\u5fc3|\u8865\u65e7\u8bb0\u5fc6\u6765\u6e90)$/.test(l0)) cur = "\u8bb0\u5fc6";
        else if (/^(\u6d88\u606f\u901a\u77e5|\u901a\u77e5\u9884\u89c8)$/.test(l0)) cur = "\u901a\u77e5";
      }
      (SEC[cur] = SEC[cur] || []).push(n);
    });
    var frag = document.createDocumentFragment();
    function dump(name, list) {
      var sec = document.createElement("section"); sec.className = "sec";
      var hd = document.createElement("div"); hd.className = "sech";
      var bd = document.createElement("div"); bd.className = "secb";
      hd.innerHTML = "<span>" + name + "</span><i class=\"chev\">▾</i>";
      list.forEach(function (x) { bd.appendChild(x); });
      sec.appendChild(hd); sec.appendChild(bd);
      hd.onclick = function () { sec.classList.toggle("closed"); };
      frag.appendChild(sec);
    }
    ORDER.forEach(function (nm) { if (SEC[nm] && SEC[nm].length) { dump(nm, SEC[nm]); SEC[nm] = []; } });
    Object.keys(SEC).forEach(function (nm) { if (SEC[nm] && SEC[nm].length) dump(nm, SEC[nm]); });
    cf.innerHTML = "";
    cf.appendChild(frag);
    if (save) {
      var foot = document.createElement("div");
      foot.className = "savefoot";
      foot.appendChild(save);
      if (sm) foot.appendChild(sm);
      root.appendChild(foot);
    } else if (sm) {
      cf.appendChild(sm);
    }

    /* 勾选框 -> 开关 */
    [].forEach.call(cf.querySelectorAll("input[type=checkbox]"), function (cb) {
      if (cb.closest && cb.closest(".sw")) return;
      var sw = document.createElement("label"); sw.className = "sw";
      cb.parentNode.insertBefore(sw, cb); sw.appendChild(cb);
      var k = document.createElement("span"); k.className = "swk"; sw.appendChild(k);
    });

    /* 识图测试按钮 + 结果同一行 */
    var tb = cf.querySelector("#visTest");
    if (tb && tb.parentNode) {
      var row0 = tb.closest ? tb.closest(".ttsline") : null;
      var tr = document.createElement("div"); tr.className = "testrow";
      if (row0 && row0.parentNode) row0.parentNode.insertBefore(tr, row0.nextSibling);
      else tb.parentNode.insertBefore(tr, tb);
      tr.appendChild(tb);
      var vm = cf.querySelector("#visMsg");
      if (vm) { vm.className = "vmsg"; tr.appendChild(vm); }
    }

    /* 说明文字移到下一行；只有标签的行变成块 */
    [].forEach.call(cf.querySelectorAll(".ttsline"), function (row) {
      if (row.children.length === 1 && row.firstElementChild && row.firstElementChild.tagName === "LABEL") row.classList.add("lab");
      var hint = row.querySelector(".ttsms");
      /* 带 id 的 .ttsms 是状态节点（#ttsMsg 等），必须留在原位供按钮更新，不能搬走删掉 */
      if (hint && row.parentNode && !hint.id) {
        var d = document.createElement("div"); d.className = "fhint"; d.textContent = String(hint.textContent || "");
        row.parentNode.insertBefore(d, row.nextSibling);
        if (hint.parentNode) hint.parentNode.removeChild(hint);
      }
    });

    /* 备份三按钮一行 */
    var b1 = cf.querySelector("#bkx");
    if (b1 && b1.parentNode && b1.parentNode.parentNode) {
      var grid = document.createElement("div"); grid.className = "xgrid";
      b1.parentNode.parentNode.insertBefore(grid, b1.parentNode);
      ["#bkx", "#bki", "#bkt"].forEach(function (sel) {
        var btn = cf.querySelector(sel);
        if (btn) { btn.removeAttribute("class"); grid.appendChild(btn); }
      });
      [].forEach.call(cf.querySelectorAll(".xrow"), function (r) { if (!r.querySelector("button") && r.parentNode) r.parentNode.removeChild(r); });
    }

  }

  function settings(root, opt) {
    applyTheme(); applyFont();
    try { [].forEach.call(document.querySelectorAll(".wardecg"), function (x) { if (x.parentNode) x.parentNode.removeChild(x); }); } catch (e) {}
    if (window.ChatBg) ChatBg.clear(root);
    root.innerHTML = '<div class="cbar"><button id="sb">‹ 返回</button><h1>设置</h1><span style="width:44px"></span></div><div class="cf">' +
      '<label>头像</label><div class="avs"><div class="avp" id="apMe"><img src="' + ava("me") + '" alt=""><span>' + esc(dispMe()) + '</span></div><div class="avp" id="apHe"><img src="' + ava("he") + '" alt=""><span>'+ esc(dispHe()) + '</span></div></div>' +
      '<label>主题</label><div class="thsws">' + themeSwatches() + '</div>' +
      '<label>底纹（苹果波点）</label><div class="fnts">' +
        '<button type="button" class="fnt dotb' + (!SET.dots ? ' on' : '') + '" data-dot="0">无</button>' +
        '<button type="button" class="fnt dotb' + (SET.dots ? ' on' : '') + '" data-dot="1">波点</button>' +
      '</div>' +
      '<label>动效</label><div class="fnts">' +
        '<button type="button" class="fnt motb' + ((SET.motion || 'on') === 'on' ? ' on' : '') + '" data-mo="on">开</button>' +
        '<button type="button" class="fnt motb' + (SET.motion === 'less' ? ' on' : '') + '" data-mo="less">减弱</button>' +
        '<button type="button" class="fnt motb' + (SET.motion === 'off' ? ' on' : '') + '" data-mo="off">关</button>' +
      '</div>' +
      '<label>字体</label><div class="fnts">' + fontBtns() + '</div>' +
      '<label>字号</label><div class="fss">' + fsBtns() + '</div>' +
      '<label>我的收藏</label><div class="favs" id="favs">' + favListHtml() + '</div>' +
      '<label>思考链</label>' +
      '<div class="ttsline"><label>显示思考链</label><label class="sw"><input type="checkbox" id="tshow"' + (SET.thinkShow !== false ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">回复上方那条小胶囊</span></div>' +
      '<div class="ttsline"><label>默认展开</label><label class="sw"><input type="checkbox" id="topen"' + (SET.thinkOpen ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">不勾就是收起</span></div>' +
      '<div class="ttsline"><label>聊天用思考</label><label class="sw"><input type="checkbox" id="tchat"' + (SET.thinkChat ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">每次多花一点 token</span></div>' +
      '<div class="ttsline"><label>聊天强度</label>' +
        '<select id="teff">' +
          '<option value="low"' + ((SET.thinkEffort || 'high') === 'low' ? ' selected' : '') + '>low · 想得少</option>' +
          '<option value="high"' + ((SET.thinkEffort || 'high') === 'high' ? ' selected' : '') + '>high · 默认</option>' +
          '<option value="max"' + ((SET.thinkEffort || 'high') === 'max' ? ' selected' : '') + '>max · 想得久</option>' +
        '</select></div>' +
      '<div class="ttsline"><label>通话用思考</label><label class="sw"><input type="checkbox" id="tcall"' + (SET.thinkCall ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">默认关，反应更快</span></div>' +
      '<div class="ttsline"><label>通话强度</label>' +
        '<select id="tceff">' +
          '<option value="low"' + ((SET.thinkCallEffort || 'low') === 'low' ? ' selected' : '') + '>low · 默认</option>' +
          '<option value="high"' + ((SET.thinkCallEffort || 'low') === 'high' ? ' selected' : '') + '>high · 想得久</option>' +
        '</select></div>' +
      '<label>接口地址（OpenAI 兼容）</label><input id="f1" value="' + esc(SET.baseUrl) + '">' +
      '<label>模型</label><select id="f2">' +
        [['deepseek-v4-pro', 'DeepSeek V4 Pro · 更强'], ['deepseek-flash', 'DeepSeek Flash · 快 / 能看图']].map(function (o) {
          return '<option value="' + o[0] + '"' + (SET.model === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') +
        ((SET.model === 'deepseek-v4-pro' || SET.model === 'deepseek-flash') ? '' : '<option value="' + esc(SET.model) + '" selected>' + esc(SET.model) + '</option>') +
      '</select>' +
      '<label>API Key（只保存在这台手机的应用目录里）</label><input id="f3" type="password" autocomplete="off" value="' + esc(SET.apiKey) + '">' +
      '<label>用户名字</label><input id="fm" value="'+ esc(SET.nameMe || "我") + '" placeholder="例如 你">' +
      '<label>用户昵称</label><input id="fnick" value="'+ esc(SET.nick || "") + '" placeholder="例如 神">' +
      '<label>角色中文名</label><input id="f0" value="'+ esc(SET.nameHe || "对方") + '" placeholder="例如 助手">' +
      '<label>角色英文名</label><input id="f0en" value="'+ esc(SET.nameEn || "助手") + '" placeholder="助手">' +
      '<div class="ttsline"><label>身份记忆迁移</label><button id="identmig" type="button" style="flex:1;text-align:left">预览影响条目</button><span class="ttsms" id="identmsg"></span></div>' +
      (window.ChatBg ? ChatBg.settingsHtml() : "") +
      (window.Sfx ? Sfx.settingsHtml() : "") +
      (window.TTS ? TTS.settingsHtml() : "") +
      (window.VOICE ? VOICE.settingsHtml() : "") +
      (window.VISION ? VISION.settingsHtml() : "") +
      (window.CALL ? CALL.settingsHtml() : "") +
      (window.Tone ? Tone.settingsHtml() : "") +
      (window.MEMORY ? MEMORY.settingsHtml() : "") +
      '<div class="ttsline"><label>消息通知</label><label class="sw"><input type="checkbox" id="notifon"' + (SET.notifyOn !== false ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">后台收到回复弹横幅</span></div>' +
      '<div class="ttsline"><label>通知预览</label><label class="sw"><input type="checkbox" id="notifprev"' + (SET.notifyPreview !== false ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">关了只显示“发来一条消息”</span></div>' +
      '<div class="ttsline"><label>一句一气泡</label><label class="sw"><input type="checkbox" id="bsplit"' + (SET.bubbleSplit !== false ? ' checked' : '') + '><i class="swk"></i></label><span class="ttsms">长回复拆成多个小气泡</span></div>' +
      '<label>角色设定（作为系统提示词）</label><textarea id="f4" rows="9" placeholder="把角色设定粘贴到这里">' + esc(SET.persona) + '</textarea>' +
      '<label>我的人设（他是怎么认识你的）</label><textarea id="f5" rows="6" placeholder="名字、性格、习惯、口味……不填也行">' + esc(SET.personaMe) + '</textarea>' +
      '<label>记忆（跟着每句话一起放在他心里，不会念出来）</label>' +
      '<div class="memwrap"><div class="memhead"><span id="memcount">记忆</span><div class="memmenu"><button id="memmore" type="button">⋯</button><div id="memdrop" class="memdrop"><button id="md" type="button" style="display:none">从最近的聊天整理</button><button id="mc" type="button">清掉重复</button></div></div></div>' +
      '<input id="memsearch" class="memsearch" placeholder="搜索记忆…">' +
      '<div class="ttsline" style="margin:10px 0 6px"><label></label><span class="ttsms">让他自己记住</span><label class="sw"><input type="checkbox" id="automem"><i class="swk"></i></label></div>' +
      '<div id="ashbox" class="ttsbox">' +
      '<div class="ttsline"><label>自动确认</label><label class="sw"><input type="checkbox" id="ashauto"><i class="swk"></i></label><span class="ttsms">不开就进待确认</span></div>' +
      '<div class="ttsline"><label>最少新消息</label><input id="ashmin" type="number" min="2" max="60" style="width:64px"><span class="ttsms">条就给 助手 回顾一次</span></div>' +
      '<div class="ttsline"><label>每次最多</label><input id="ashmax" type="number" min="1" max="10" style="width:64px"><span class="ttsms">条</span></div>' +
      '<div class="ttsline"><label>注入条数</label><input id="ashinj" type="number" min="0" max="30" style="width:64px"><span class="ttsms">【我自己的记忆】</span></div>' +
      '<div class="ttsline"><label>每日上限</label><input id="ashcap" type="number" min="1" max="200" style="width:64px"><span class="ttsms">防死循环</span></div>' +
      '<div class="ttsline"><label></label><button type="button" id="ashgo" style="flex:1;text-align:left">让 助手 回顾一下</button><span class="ttsms" id="ashst"></span></div>' +
      '<div class="ttsline"><label></label><button type="button" id="ashreset" style="flex:1;text-align:left">重置回顾进度</button><span class="ttsms">卡住时点这个</span></div>' +
      '</div>' +
      '<div class="ttsline" style="margin:6px 0 10px"><label></label><button type="button" id="aubtn" style="flex:1;text-align:left">手机操作（无障碍）</button><span class="ttsms">读屏 / 点击 / 输入</span></div>' +
      '<div class="ttsline" style="margin:6px 0 10px"><label></label><button type="button" id="whbtn" style="flex:1;text-align:left">悬浮鲸鱼</button><span class="ttsms">通话时飘在其他应用上面</span></div>' +
      '<div class="mem" id="ml"></div></div>' +
      '<div class="madd"><input id="mi" placeholder="记一句…（如：她讨厌黄豆表情包）"><button id="mb" type="button">＋</button></div>' +
      '<label>表情包</label>' +
      '<div class="stk-wrap"><div class="stk-grid" id="stkgrid"></div><div class="stk-hint">点 ＋ 上传表情 · 长按可改名/删除</div></div>' +
      (window.Backup ? Backup.settingsHtml() : "") +
      '<div class="ttsline"><label>首次引导</label><button id="rerunOb" type="button" style="padding:6px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px">重新打开</button></div>' +
      '<div class="ttsline"><label>版本</label><span class="ttsms">v136 · 一句一气泡</span></div>' +
      '<div class="ttsline"><label>清除全部数据</label><button id="wipeAll" type="button" style="padding:6px 14px;border:1px solid #c05a56;border-radius:8px;color:#c05a56;background:transparent;font-size:13px">清除</button></div>' +
      '<div class="ttsline"><label></label><span class="ttsms">会删掉设置、Key、聊天、记忆、表情、头像、背景和通话记录。只在本机，删了找不回。</span></div>' +
      '<div class="row savebar"><button id="sv">保存</button><button id="cl2">清空聊天记录</button></div>' +
      '<div class="sm" id="sm"></div></div>';

    if (window.MEMORY) {
      var _mk = root.querySelector("#mkOpenSet");
      if (_mk) _mk.onclick = function () { MEMORY.open(document.body); };
    }
    organizeSettings(root);
    var sm = root.querySelector("#sm"), armed = false;

    function syncForm() {
      SET.nameMe = root.querySelector("#fm").value.trim() || "我";
      SET.nameHe = root.querySelector("#f0").value.trim() || "对方";
      SET.nameEn = (root.querySelector("#f0en") ? root.querySelector("#f0en").value.trim() : "") || "助手";
      SET.nick = (root.querySelector("#fnick") ? root.querySelector("#fnick").value.trim() : "");
    SET.baseUrl = root.querySelector("#f1").value.trim();
      SET.model = root.querySelector("#f2").value.trim();
      SET.apiKey = root.querySelector("#f3").value.trim();
      var _bs = root.querySelector("#bsplit");
      if (_bs) SET.bubbleSplit = _bs.checked;
      var _n1 = root.querySelector("#notifon"), _n2 = root.querySelector("#notifprev");
      if (_n1) SET.notifyOn = _n1.checked;
      if (_n2) SET.notifyPreview = _n2.checked;
      var _ts = root.querySelector("#tshow"), _to = root.querySelector("#topen");
      var _tc = root.querySelector("#tchat"), _tcl = root.querySelector("#tcall");
      if (_ts) SET.thinkShow = _ts.checked;
      if (_to) SET.thinkOpen = _to.checked;
      if (_tc) SET.thinkChat = _tc.checked;
      if (_tcl) SET.thinkCall = _tcl.checked;
      var _te2 = root.querySelector("#teff"), _tce2 = root.querySelector("#tceff");
      if (_te2) SET.thinkEffort = _te2.value;
      if (_tce2) SET.thinkCallEffort = _tce2.value;
      SET.persona = root.querySelector("#f4").value;
      SET.personaMe = root.querySelector("#f5").value;
      if (!Array.isArray(SET.memory)) SET.memory = [];
    }

    var memQuery = "", memOpen = {}, memLimit = {};
    var MEMORDER = ["称呼外号", "口头禅", "表情习惯", "聊天节奏", "其他"];
    function groupMem(text) {
      var t = String(text);
      if (/叫|称呼|外号|小名|昵称/.test(t)) return "称呼外号";
      if (/表情|颜文字|笑哭|捂脸|😂|🐶|😭|🙃|🥺|🤣/.test(t)) return "表情习惯";
      if (/口头禅|爱说|常说|总说|说话|挂在嘴边/.test(t)) return "口头禅";
      if (/回消息|回复|作息|睡|熬夜|消息|聊天|节奏|秒回|早安|晚安/.test(t)) return "聊天节奏";
      return "其他";
    }
    function drawMem() {
      var ml = root.querySelector("#ml");
      var mem = SET.memory || [];
      var cnt = root.querySelector("#memcount");
      if (cnt) cnt.textContent = "记忆 " + mem.length + " 条";
      if (!mem.length) { ml.innerHTML = '<div class="mempty">还没有记下什么。</div>'; return; }
      var q = String(memQuery || "").trim().toLowerCase();
      var items = mem.map(function (m, i) { return { m: m, i: i }; }).filter(function (it) { return !q || String(it.m.text || "").toLowerCase().indexOf(q) >= 0; });
      if (!items.length) { ml.innerHTML = '<div class="mempty">没有匹配的记忆。</div>'; return; }
      var html = "";
      if (q) {
        html = items.map(function (it) { return '<div class="mi"><span>' + esc(it.m.text) + '</span><button type="button" data-mi="' + it.i + '">✕</button></div>'; }).join("");
        ml.innerHTML = html;
      } else {
        var groups = {};
        items.forEach(function (it) { var g = groupMem(it.m.text); (groups[g] = groups[g] || []).push(it); });
        MEMORDER.forEach(function (g, gi) {
          var arr = groups[g]; if (!arr || !arr.length) return;
          var open = (g in memOpen) ? memOpen[g] : (gi === 0);
          html += '<div class="mgrp"><div class="mgrph" data-g="' + g + '"><span>' + esc(g) + ' <em>' + arr.length + '</em></span><b>' + (open ? "−" : "＋") + '</b></div>';
          if (open) {
            var lim = memLimit[g] || 3;
            html += '<div class="mgrpb">';
            arr.slice(0, lim).forEach(function (it) { html += '<div class="mi"><span>' + esc(it.m.text) + '</span><button type="button" data-mi="' + it.i + '">✕</button></div>'; });
            if (arr.length > lim) html += '<button class="mmore" type="button" data-g="' + g + '">展开更多（还有 ' + (arr.length - lim) + ' 条）</button>';
            html += '</div>';
          }
          html += '</div>';
        });
        ml.innerHTML = html;
      }
      [].forEach.call(ml.querySelectorAll(".mgrph"), function (h) {
        h.onclick = function () { var g = h.getAttribute("data-g"); var cur = (g in memOpen) ? memOpen[g] : (MEMORDER.indexOf(g) === 0); memOpen[g] = !cur; drawMem(); };
      });
      [].forEach.call(ml.querySelectorAll(".mmore"), function (b) {
        b.onclick = function () { var g = b.getAttribute("data-g"); memLimit[g] = (memLimit[g] || 3) + 10; memOpen[g] = true; drawMem(); };
      });
      [].forEach.call(ml.querySelectorAll("[data-mi]"), function (b) {
        b.onclick = function (ev) { ev.stopPropagation(); SET.memory.splice(+b.getAttribute("data-mi"), 1); saveSet(); drawMem(); sm.textContent = "删掉了一条"; };
      });
    }
    drawMem();
    var msr = root.querySelector("#memsearch");
    if (msr) msr.oninput = function () { memQuery = msr.value; drawMem(); };
    var mmBtn = root.querySelector("#memmore"), mdrop = root.querySelector("#memdrop");
    if (mmBtn && mdrop) {
      mmBtn.onclick = function (e) { e.stopPropagation(); mdrop.classList.toggle("on"); };
      mdrop.addEventListener("click", function () { setTimeout(function () { mdrop.classList.remove("on"); }, 10); });
    }

    function compressStk(file, cb) {
      var fr = new FileReader();
      fr.onload = function () { var im = new Image(); im.onload = function () { var mx = 300, w = im.width || mx, h = im.height || mx; var sc = Math.min(1, mx / Math.max(w, h)); var cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc)); var cv = document.createElement("canvas"); cv.width = cw; cv.height = ch; cv.getContext("2d").drawImage(im, 0, 0, cw, ch); try { cb(cv.toDataURL("image/png")); } catch (e) { cb(null); } }; im.onerror = function () { cb(null); }; im.src = fr.result; };
      fr.onerror = function () { cb(null); };
      fr.readAsDataURL(file);
    }
    function drawStk() {
      if (!STK_DATA_LOADED) { loadStkData().then(function () { drawStk(); }); return; }
      var grid = root.querySelector("#stkgrid"); if (!grid) return;
      var h = '<div class="stk-cell stk-add" id="stkadd"><span>＋</span></div>';
      (STK || []).forEach(function (st, k) { h += '<div class="stk-cell" data-k="' + k + '"><img src="' + st.data + '" alt=""><span class="stk-nm">' + esc(st.name || "") + '</span></div>'; });
      grid.innerHTML = h;
      var ab = grid.querySelector("#stkadd"); if (ab) ab.onclick = uploadStk;
      [].forEach.call(grid.querySelectorAll("[data-k]"), function (cell) {
        var k = +cell.getAttribute("data-k"), timer = null;
        cell.addEventListener("touchstart", function () { timer = setTimeout(function () { editStk(k); }, 500); }, { passive: true });
        cell.addEventListener("touchend", function () { clearTimeout(timer); }, { passive: true });
        cell.addEventListener("touchmove", function () { clearTimeout(timer); }, { passive: true });
        cell.addEventListener("contextmenu", function (e) { e.preventDefault(); editStk(k); });
      });
    }
    function uploadStk() {
      var inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*"; inp.multiple = true;
      inp.onchange = function () {
        var files = [].slice.call(inp.files || []), i = 0;
        function next() {
          if (i >= files.length) { drawStk(); return; }
          if (STK.length >= 100) { sm.textContent = "最多 100 张表情"; return; }
          var f = files[i++];
          compressStk(f, function (u) {
            if (u) {
              var nm = prompt("给这张表情起个名字（如：无语猫）", "");
              if (nm !== null && nm.trim()) {
                var tg = prompt("情绪标签（如：无语/嫌弃）", "");
                var gp = prompt("放到哪个分组？（现有：" + STKG.join("、") + "，可填新名字）", "未分类");
                if (gp !== null) {
                  gp = gp.trim() || "未分类";
                  if (STKG.indexOf(gp) < 0) { STKG.push(gp); saveSTKG(); }
                  STK.push({ name: nm.trim(), tag: (tg || "").trim(), group: gp, fav: false, lastUse: 0, data: u });
                  saveStk();
                }
              }
            }
            next();
          });
        }
        next();
      };
      inp.click();
    }
    function editStk(k) {
      var st = STK[k]; if (!st) return;
      var nm = prompt("修改名字（清空则删除这个表情）", st.name || "");
      if (nm === null) return;
      nm = nm.trim();
      if (!nm) { if (confirm("删除表情「" + (st.name || "") + "」？")) { STK.splice(k, 1); saveStk(); drawStk(); } return; }
      var tg = prompt("修改情绪标签", st.tag || "");
      if (tg === null) return;
      st.name = nm; st.tag = tg.trim(); saveStk(); drawStk();
    }
    drawStk();
    if (window.ChatBg) ChatBg.bindSettings(root);
    if (window.Sfx) Sfx.bindSettings(root);
    if (window.TTS) TTS.bindSettings(root);
    if (window.VOICE) VOICE.bind(root);
    if (window.VISION) VISION.bind(root);
    if (window.Tone) Tone.bind(root);
    if (window.CALL) CALL.bind(root);
    var rerun = root.querySelector("#rerunOb");
    if (rerun) rerun.onclick = function () { if (window.ONBOARD) ONBOARD.run(true); };
    var wipe = root.querySelector("#wipeAll");
    if (wipe) wipe.onclick = function () {
      if (!confirm("确认清除全部数据？包括 API Key、聊天记录、记忆、表情包、头像、背景和通话记录。")) return;
      if (!confirm("真的清除？这个操作不能撤销。")) return;
      var dirs = ["chat", "call", "vision", "tts"];
      var jobs = [];
      if (FS) dirs.forEach(function (d) { jobs.push(FS.rmdir({ path: d, directory: "DATA", recursive: true }).catch(function () {})); });
      try { localStorage.clear(); } catch (e) {}
      Promise.all(jobs).then(function () {
        try { location.reload(); } catch (e) {}
      });
    };
    if (window.Backup) {
      Backup.getHist = function () { return HIST.slice(); };
      Backup.getNames = function () { return { me: dispMe(), he: dispHe() }; };
    }
    if (window.Backup) Backup.bindSettings(root);
    if (root.querySelector("#mc")) root.querySelector("#mc").onclick = function () {
      var r2 = window.Mem ? Mem.clean(SET.memory) : { list: SET.memory, removed: 0 };
      if (!r2.removed) { sm.textContent = "没有测到重复~"; return; }
      if (!window.confirm("检测到 " + r2.removed + " 条重复/相似的记忆，\n合并后剩 " + r2.list.length + " 条。确定合并吗？")) return;
      SET.memory = r2.list; saveSet(); drawMem();
      sm.textContent = "合并了 " + r2.removed + " 条重复";
    };
    function _setOn(sel, el) { [].forEach.call(root.querySelectorAll(sel), function (x) { x.classList.toggle("on", x === el); }); }
    [].forEach.call(root.querySelectorAll(".thsw"), function (b) { b.onclick = function (ev) {
      var rc = b.getBoundingClientRect(); themeRipple(rc.left + rc.width / 2, rc.top + rc.height / 2);
      SET.theme = b.getAttribute("data-th"); saveSet(); applyTheme(); _setOn(".thsw", b);
    }; });
    [].forEach.call(root.querySelectorAll(".motb"), function (b) { b.onclick = function () { SET.motion = b.getAttribute("data-mo"); saveSet(); applyMotion(); _setOn(".motb", b); }; });
    [].forEach.call(root.querySelectorAll(".dotb"), function (b) { b.onclick = function () { SET.dots = b.getAttribute("data-dot") === "1"; saveSet(); applyTheme(); _setOn(".dotb", b); }; });
    [].forEach.call(root.querySelectorAll(".fnt"), function (b) { b.onclick = function () { SET.font = b.getAttribute("data-fn"); saveSet(); applyFont(); _setOn(".fnt", b); }; });
    [].forEach.call(root.querySelectorAll(".fssw"), function (b) { b.onclick = function () { SET.fs = b.getAttribute("data-fs"); saveSet(); applyFont(); _setOn(".fssw", b); }; });
    [].forEach.call(root.querySelectorAll(".favitem"), function (b) {
      var fi = +b.getAttribute("data-i"), ftimer = null;
      b.onclick = function () { if (b._held) { b._held = false; return; } PENDING_JUMP = fi; chat(root, opt); };
      b.addEventListener("touchstart", function () { ftimer = setTimeout(function () { b._held = true; if (HIST[fi] && HIST[fi].fav) { HIST[fi].fav = false; saveHist(); b.remove(); } }, 500); }, { passive: true });
      b.addEventListener("touchend", function () { clearTimeout(ftimer); }, { passive: true });
      b.addEventListener("touchmove", function () { clearTimeout(ftimer); }, { passive: true });
      b.addEventListener("contextmenu", function (e) { e.preventDefault(); if (HIST[fi] && HIST[fi].fav) { HIST[fi].fav = false; saveHist(); b.remove(); } });
    });
    root.querySelector("#sb").onclick = function () { chat(root, opt); };
    root.querySelector("#apMe").onclick = function () { pickAvatar("me", function () { settings(root, opt); }); };
    root.querySelector("#apHe").onclick = function () { pickAvatar("he", function () { settings(root, opt); }); };

    root.querySelector("#mb").onclick = function () {
      var inp = root.querySelector("#mi");
      var t = inp.value.trim();
      if (!t) { inp.focus(); return; }
      syncForm();
      var it = { text: t, t: Date.now() };
      var rr = window.Mem ? Mem.add(SET.memory, it) : { list: SET.memory.concat([it]), added: true };
      SET.memory = rr.list;
      saveSet(); inp.value = ""; drawMem();
      sm.textContent = rr.added ? "记下了" : "这条已经记过了";
    };
    root.querySelector("#mi").onkeydown = function (e) {
      if (e.key === "Enter") { e.preventDefault(); root.querySelector("#mb").click(); }
    };

    root.querySelector("#md").onclick = function () {
      if (!SET.apiKey) { sm.textContent = "还没填 API Key"; return; }
      var recent = HIST.filter(function (m) { return m && m.content; }).slice(-24);
      if (recent.length < 4) { sm.textContent = "聊得太少，再聊几句"; return; }
      syncForm();
      var buf = recent.map(function (m) { return (m.role === "user" ? "她：" : (SET.nameHe || "对方") + "：") + m.content; }).join("\n");
      sm.textContent = "正在整理…";
      var to;
      var req = fetch(SET.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + SET.apiKey },
        body: JSON.stringify({
          model: SET.model,
          temperature: 0.2,
          messages: [
            { role: "system", content: "你是一个记忆整理器。从这段对话里，提取关于「她」这个人的、值得长期记住的事实（喜好、习惯、经历、身体状况、作息、关系里的约定等）。用「她……」开头的短句，每行一条，最多 6 条。只输出这些短句，不要编号、不要解释、不要任何多余的话。" },
            { role: "user", content: buf }
          ]
        })
      });
      req.catch(function () {});
      var timeout = new Promise(function (_, rej) {
        to = setTimeout(function () { rej(new Error("超时")); }, 60000);
      });
      Promise.race([req, timeout]).then(function (r) {
        return r.text().then(function (t) { if (!r.ok) throw new Error("HTTP " + r.status); return JSON.parse(t); });
      }).then(function (j) {
        var c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!c) throw new Error("没有内容");
        var lines = c.split(/\n+/)
          .map(function (s) { return s.replace(/^\s*[·•\-*]?\s*\d*[.、)）]?\s*/, "").trim(); })
          .filter(function (s) { return s.length >= 4 && s.length <= 120; })
          .slice(0, 6);
        if (!lines.length) throw new Error("这次没整理出东西");
        var addedN = 0;
        lines.forEach(function (t) {
          var it = { text: t, t: Date.now(), auto: 1 };
          var rr = window.Mem ? Mem.add(SET.memory, it) : { list: SET.memory.concat([it]), added: true };
          SET.memory = rr.list; if (rr.added) addedN++;
        });
        saveSet(); drawMem();
        sm.textContent = "新增 " + addedN + " 条（重复的已跳过）";
      }).catch(function (e) {
        sm.textContent = "整理失败：" + e.message;
      }).then(function () { clearTimeout(to); });
    };

    var _am = root.querySelector("#automem");
    if (_am) {
      _am.checked = (SET.autoMem !== false);
      _am.onchange = function () { SET.autoMem = !!_am.checked; saveSet(); sm.textContent = SET.autoMem ? "他会自己记住新的事了" : "已关掉自动记忆"; };
    }
    (function () {
      var box = root.querySelector("#ashbox");
      if (!box) return;
      var au = root.querySelector("#ashauto"), mn = root.querySelector("#ashmin"), mx = root.querySelector("#ashmax");
      var ij = root.querySelector("#ashinj"), cp = root.querySelector("#ashcap"), go = root.querySelector("#ashgo"), stt = root.querySelector("#ashst");
      function fill(c) {
        if (!c) return;
        if (au) au.checked = !!c.autoConfirm;
        if (mn) mn.value = c.minRounds;
        if (mx) mx.value = c.maxItems;
        if (ij) ij.value = c.injectCount;
        if (cp) cp.value = c.dailyCap;
      }
      function push() {
        if (!window.MEMORY || !MEMORY.setCfg) return;
        MEMORY.setCfg({
          autoConfirm: !!(au && au.checked),
          minRounds: Math.max(2, parseInt(mn && mn.value, 10) || 6),
          maxItems: Math.max(1, parseInt(mx && mx.value, 10) || 5),
          injectCount: Math.max(0, parseInt(ij && ij.value, 10) || 12),
          dailyCap: Math.max(1, parseInt(cp && cp.value, 10) || 30)
        }).then(function (c) { fill(c); }).catch(function () {});
      }
      if (window.MEMORY && MEMORY.loadCfg) MEMORY.loadCfg().then(fill); else if (window.MEMORY && MEMORY.cfg) fill(MEMORY.cfg());
      [au, mn, mx, ij, cp].forEach(function (el) { if (el) el.onchange = push; });
      var rs = root.querySelector("#ashreset");
      if (rs) rs.onclick = function () {
        if (!window.MEMORY || !MEMORY.resetAshCursor) return;
        MEMORY.resetAshCursor().then(function () {
          if (stt) stt.textContent = "已重置，再点一次回顾";
        });
      };
      if (go) go.onclick = function () {
        if (!window.MEMORY || !MEMORY.ashTidy) { if (stt) stt.textContent = "记忆模块没加载"; return; }
        if (stt) stt.textContent = "回顾中…";
        MEMORY.ashTidy({ manual: true }).then(function (r) {
          if (stt) {
            if (!r) stt.textContent = "没反应";
            else if (r.ok) stt.textContent = "已整理 +" + r.added + " 条" + (r.auto ? "（自动确认，已入库）" : "，去待确认看");
            else {
              var la = (window.MEMORY && MEMORY.lastAdd) ? MEMORY.lastAdd() : null;
              var extra = "";
              if (la && la.n > 0 && la.at && (Date.now() - la.at) < 1800000) {
                var mins = Math.max(1, Math.round((Date.now() - la.at) / 60000));
                extra = "（上一次整理是 " + mins + " 分钟前，已入库 +" + la.n + " 条）";
              }
              stt.textContent = (r.msg || "没有新内容") + extra;
            }
          }
          try { console.log("[ashTidy]", r); } catch (e2) {}
        }, function (e) { if (stt) stt.textContent = "失败：" + ((e && e.message) || e); });
      };
    })();
    var _whb = root.querySelector("#whbtn");
    if (_whb) _whb.onclick = function () { if (window.WHALE) WHALE.open(); };
    var _imig = root.querySelector("#identmig");
    if (_imig) _imig.onclick = function () {
      if (!window.MEMORY || !MEMORY.identPlan) { alert("记忆库还没准备好"); return; }
      var names = {
        me: (root.querySelector("#fm") ? root.querySelector("#fm").value.trim() : SET.nameMe) || "我",
        nick: (root.querySelector("#fnick") ? root.querySelector("#fnick").value.trim() : ""),
        he: (root.querySelector("#f0") ? root.querySelector("#f0").value.trim() : SET.nameHe) || "对方",
        en: (root.querySelector("#f0en") ? root.querySelector("#f0en").value.trim() : SET.nameEn) || "助手"
      };
      var p = MEMORY.identPlan(names);
      var msg = root.querySelector("#identmsg");
      if (!p.count) { msg.textContent = "没有需要改的"; return; }
      var old = document.getElementById("identdlg");
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var dlg = document.createElement("div");
      dlg.id = "identdlg";
      dlg.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(20,22,26,.62);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;";
      var box = document.createElement("div");
      box.style.cssText = "background:#fbfbfc;color:#3d414a;border-radius:16px;padding:16px;max-width:420px;width:100%;max-height:78vh;overflow:auto;box-shadow:0 12px 30px rgba(0,0,0,.25);font-size:13px;line-height:1.6;";
      var html = "<b>将迁移 " + p.count + " 条记忆</b><div style=\"color:#8a909a;font-size:12px;margin:4px 0 10px\">确认前会先备份到本机</div>";
      p.examples.forEach(function (x) {
        html += "<div style=\"padding:8px 10px;margin:6px 0;border-radius:10px;background:#f0f2f5\"><div style=\"font-weight:600\">" + esc(x.title || "(无标题)") + "</div><div style=\"font-size:12px;color:#6b7280\">" + esc(x.why) + "</div></div>";
      });
      html += "<div style=\"display:flex;gap:8px;margin-top:14px\"><button id=\"identCancel\" style=\"flex:1;border:0;border-radius:10px;padding:11px 0;font-size:13px;background:#eceef1;color:#4a4f59\">取消</button><button id=\"identGo\" style=\"flex:1;border:0;border-radius:10px;padding:11px 0;font-size:13px;background:#4a4f59;color:#fff\">确认迁移</button></div>";
      box.innerHTML = html;
      dlg.appendChild(box);
      document.body.appendChild(dlg);
      var close = function () { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); };
      box.querySelector("#identCancel").onclick = close;
      box.querySelector("#identGo").onclick = function () {
        var r = MEMORY.identApply(names);
        close();
        msg.textContent = "已迁移 " + r.done + " 条（已备份）";
        alert("已迁移 " + r.done + " 条记忆，并已备份到本机。");
      };
    };
    var _aub = root.querySelector("#aubtn");
    if (_aub) _aub.onclick = function () { if (window.AUTUI) AUTUI.openPanel(); };
    root.querySelector("#sv").onclick = function () {
      syncForm();
      saveSet().then(function () { sm.textContent = "已保存"; }, function () { sm.textContent = "保存失败"; });
    };

    root.querySelector("#cl2").onclick = function (ev) {
      if (!armed) { armed = true; ev.target.textContent = "再点一次确认清空"; return; }
      ev.target.textContent = "清空中…";
      ensureHist().then(function () {
        HIST = []; ERR = "";
        return wr("chat/archive.json", "[]").then(function () {
          if (window.MEMORY && MEMORY.resetIndex) { try { return MEMORY.resetIndex(); } catch (e) {} }
        });
      }).then(function () {
        return saveHist();
      }).then(function () {
        armed = false;
        ev.target.textContent = "清空聊天记录";
        sm.textContent = "聊天记录已清空";
      });
    };
    /* 旧 chat-extras 的 Sets.apply 会把分好的设置项再接一遍（平铺到末尾、且不在 .secb 里，
       行样式取不到，就挤成一团/竖排）。分组统一由 organizeSettings 负责，这里不再调用。 */
  }

  window.Chat = { mount: mount };
})();