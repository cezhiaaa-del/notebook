/* Lunelay 播放页 v2 —— 戒指 / 心电进度 / 歌词 / 设置 */
(function () {
  if (window.__MU) return;
  window.__MU = 1;

  var AU = new Audio();
  AU.preload = 'metadata';

  var PL = [];                // {name,artist,url}
  var PI = 0;
  var playing = false;
  var built = false, raf = 0, lastT = 0;
  var ecgLen = 0;
  var hasSong = false;
  var LRC = [], lrcIdx = -1;
  var timerLeft = 0, timerTick = 0;

  /* ---------- 持久化 ---------- */
  var KEY = 'mu_v1';
  var AVK = { A: 'mu_av_A', B: 'mu_av_B' };
  var EXTST = { on: false, pos: 0, dur: 0, playing: false, at: 0, title: '', artist: '' };
  var ST = { avA: '', avB: '', mode: 'order', anim: true, timer: 0, lrc: {}, calA: { x: 0, y: 0, s: 1, r: 0 }, calB: { x: 0, y: 0, s: 1, r: 0 }, ncmUrl: '', ncmCookie: '', extOn: false };
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  try {
    var so = JSON.parse(lsGet(KEY) || '{}');
    if (so.mode) ST.mode = so.mode;
    if (so.anim !== undefined) ST.anim = so.anim;
    if (so.timer !== undefined) ST.timer = so.timer;
    if (so.lrc) ST.lrc = so.lrc;
    if (so.calA) ST.calA = so.calA;
    if (so.calB) ST.calB = so.calB;
    if (so.ncmUrl) ST.ncmUrl = so.ncmUrl;
    if (so.ncmCookie) ST.ncmCookie = so.ncmCookie;
    if (so.extOn) ST.extOn = true;
    ST.avA = lsGet(AVK.A);
    ST.avB = lsGet(AVK.B);
    if (so.avA && !ST.avA) { ST.avA = so.avA; lsSet(AVK.A, so.avA); }
    if (so.avB && !ST.avB) { ST.avB = so.avB; lsSet(AVK.B, so.avB); }
    if (so.avA || so.avB) saveST();
  } catch (e0) {}
  function saveST() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode: ST.mode, anim: ST.anim, timer: ST.timer, lrc: ST.lrc, calA: ST.calA, calB: ST.calB, ncmUrl: ST.ncmUrl, ncmCookie: ST.ncmCookie, extOn: EXTST.on || ST.extOn }));
      return true;
    } catch (e) { return false; }
  }
  function syncSettingAvatar(side, data) {
    try {
      var c = S();
      if (side === 'A') c.avatarMe = data; else c.avatarHe = data;
      if (window.CHAT_API && CHAT_API.saveSettings) CHAT_API.saveSettings();
    } catch (e) {}
  }
  function saveAv(side, data) {
    var key = side === 'A' ? AVK.A : AVK.B;
    var ok = lsSet(key, data);
    if (!ok) { try { localStorage.removeItem(key); ok = lsSet(key, data); } catch (e) { ok = false; } }
    return ok;
  }
  /* ---------- 数据 ---------- */
  function S() {
    try { return (window.CHAT_API && CHAT_API.settings && CHAT_API.settings()) || {}; } catch (e) { return {}; }
  }
  function avMe() {
    try { var c = S(); if (c.avatarMe) return c.avatarMe; } catch (e) {}
    if (ST.avA) return ST.avA;
    try { return (S().avatarMe) || CHAT_API.avatar(); } catch (e) { return ''; }
  }
  function avHe() {
    try { var c = S(); if (c.avatarHe) return c.avatarHe; } catch (e) {}
    if (ST.avB) return ST.avB;
    try { return (S().avatarHe) || CHAT_API.avatar(); } catch (e) { return ''; }
  }
  function fmt(t) {
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + (s < 10 ? '0' + s : s);
  }
  function EXT() { return EXTST; }
  function dur() {
    if (EXTST.on) return EXTST.dur > 0 ? EXTST.dur / 1000 : 0;
    if (hasSong && isFinite(AU.duration) && AU.duration > 0) return AU.duration;
    return 0;
  }
  function cur() {
    if (EXTST.on) {
      var p = EXTST.pos + (EXTST.playing ? (Date.now() - EXTST.at) : 0);
      if (p < 0) p = 0;
      return p / 1000;
    }
    if (hasSong && isFinite(AU.currentTime)) return AU.currentTime;
    return 0;
  }
  function songKey() {
    var it = PL[PI];
    return it ? (it.name + '|' + (it.artist || '')) : '';
  }

  /* ---------- CSS ---------- */
  var CSS = [
    '#mup{position:fixed;inset:0;height:var(--app-h);z-index:9900;display:none;overflow:hidden;',
    'background:radial-gradient(120% 90% at 50% 0%,#fdfdfe 0%,#f0f1f4 38%,#e2e4e9 72%,#d6d8de 100%);',
    'font-family:-apple-system,"PingFang SC","Noto Sans SC",system-ui,sans-serif;color:#4a4d55;}',
    '#mup.on{display:block;}',
    '#mup .fog{position:absolute;inset:0;pointer-events:none;opacity:.7;',
    'background:radial-gradient(60% 40% at 15% 20%,rgba(255,255,255,.85),transparent 60%),',
    'radial-gradient(55% 45% at 85% 78%,rgba(255,255,255,.7),transparent 62%);}',
    '#mup .inner{position:relative;height:100%;display:flex;flex-direction:column;',
    'padding:calc(env(safe-area-inset-top,0px) + 12px) 20px calc(env(safe-area-inset-bottom,0px) + 14px);box-sizing:border-box;}',
    '#mup .topbar{position:relative;height:40px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;}',
    '#mup .topbar button{position:absolute;top:50%;transform:translateY(-50%);width:34px;height:34px;border:0;border-radius:50%;',
    'background:rgba(255,255,255,.72);color:#6b6f79;display:flex;align-items:center;justify-content:center;',
    'box-shadow:0 2px 8px rgba(120,125,135,.18);padding:0;}',
    '#mup .xbtn{left:0;font-size:20px;line-height:1;}',
    '#mup .sbtn{right:0;}',
    '#mup .head{font-size:11px;letter-spacing:.34em;color:#a0a6b0;text-indent:.34em;}',
    '#mup .stage{flex:1 1 auto;display:flex;flex-direction:column;justify-content:space-evenly;align-items:center;min-height:0;}',
    '#mup .ringwrap{position:relative;width:100%;max-width:355px;aspect-ratio:1.6;flex:0 0 auto;perspective:900px;}',
    '#mup .rtilt{position:absolute;inset:0;transform-style:preserve-3d;transform-origin:50% 55%;}',
    '#mup .rtilt.anim{animation:muWob 4.4s ease-in-out infinite;}',
    '@keyframes muWob{0%,100%{transform:rotateY(-8deg) translateY(0)}50%{transform:rotateY(8deg) translateY(-7px)}}',
    '#mup .facepad{position:absolute;overflow:hidden;background:#fbfbfd;border-radius:50%;}',
    '#mup .fpA{left:36.3%;top:56.2%;width:34.5%;height:auto;aspect-ratio:1/1;transform:translate(-50%,-50%);z-index:1;}',
    '#mup .fpBwrap{position:absolute;inset:0;z-index:1;clip-path:polygon(47.6% 28.2%, 81.9% 26.0%, 83.9% 81.1%, 49.1% 83.1%);pointer-events:none;}',
    '#mup .fpBwrap .fpB{left:66.1%;top:56%;width:38%;height:auto;aspect-ratio:1/1;border-radius:0;transform:translate(-50%,-50%) rotate(-2deg);z-index:1;}',
    '#mup .facepad .fv{position:absolute;inset:-4%;}',
    '#mup .facepad img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;}',
    '#mup .cal{position:absolute;inset:0;z-index:26;display:none;flex-direction:column;background:rgba(26,28,32,.97);}',
    '#mup .cal.on{display:flex;}',
    '#mup .calhd{color:#e8eaee;font-size:14px;letter-spacing:.12em;text-align:center;padding:calc(env(safe-area-inset-top,0px) + 16px) 0 4px;}',
    '#mup .calnote{color:#8f959f;font-size:11px;text-align:center;padding-bottom:6px;letter-spacing:.04em;}',
    '#mup .calbox{flex:1 1 auto;display:flex;align-items:center;justify-content:center;min-height:0;padding:0 8px;}',
    '#mup .calwrap{position:relative;width:100%;max-width:540px;aspect-ratio:1.6;touch-action:none;}',
    '#mup .calwrap .facepad{pointer-events:none;}',
    '#mup .calwrap .ref{position:absolute;border:1.5px dashed rgba(255,74,74,.95);box-sizing:border-box;pointer-events:none;opacity:0;transition:opacity .16s;}',
    '#mup .calwrap .ref.on{opacity:1;}',
    '#mup .calwrap .refA{left:36.3%;top:56.2%;width:34.5%;height:auto;aspect-ratio:1/1;transform:translate(-50%,-50%);border-radius:50%;}',
    '#mup .calwrap .refB{left:66.1%;top:56%;width:38%;height:auto;aspect-ratio:1/1;transform:translate(-50%,-50%) rotate(-2deg);border-radius:0;}',
    '#mup .caltabs{display:flex;gap:8px;justify-content:center;padding:8px 0 2px;}',
    '#mup .caltabs button{border:0;border-radius:999px;padding:8px 15px;font-size:12px;background:rgba(255,255,255,.1);color:#c6cbd3;}',
    '#mup .caltabs button.on{background:#eef0f4;color:#3d414a;}',
    '#mup .calsl{display:flex;align-items:center;gap:10px;padding:4px 22px 0;color:#a6acb6;font-size:11.5px;}',
    '#mup .calsl input{flex:1 1 auto;min-width:0;accent-color:#cfd3da;}',
    '#mup .calfoot{display:flex;gap:9px;padding:12px 18px calc(env(safe-area-inset-bottom,0px) + 16px);}',
    '#mup .calfoot button{flex:1 1 0;border:0;border-radius:12px;padding:13px 0;font-size:13px;background:rgba(255,255,255,.11);color:#dfe2e7;}',
    '#mup .calfoot button.pri{background:#4d525d;color:#fff;}',
    '#mup .ringimg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;}',
    '#mup .bubzone{position:relative;width:100%;max-width:355px;height:110px;flex:0 0 auto;overflow:hidden;}',
    '#mup .bub{position:absolute;max-width:calc(50% - 28px);padding:9px 12px;border-radius:12px;font-size:12.5px;line-height:1.5;',
    'color:#565b64;background:rgba(255,255,255,.62);-webkit-backdrop-filter:blur(9px);backdrop-filter:blur(9px);',
    'border:1px solid rgba(154,160,170,.55);box-shadow:0 3px 10px rgba(120,126,138,.14);',
    'display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;',
    'opacity:0;transition:opacity .45s ease;word-break:break-word;}',
    '#mup .bub.on{opacity:1;animation:muBubIn .3s ease-out both;}',
    '#mup .bub.full{-webkit-line-clamp:unset;-webkit-box-orient:initial;display:block;overflow:visible;max-height:none;z-index:6;}',
    '#mup .bubA{left:24px;top:0;}',
    '#mup .bubB{right:24px;top:30px;}',
    '#mup .bub:before{content:"";position:absolute;top:-6px;width:10px;height:10px;',
    'background:rgba(252,252,254,.82);border-left:1px solid rgba(154,160,170,.55);',
    'border-top:1px solid rgba(154,160,170,.55);transform:rotate(45deg);}',
    '#mup .bubA:before{left:16px;}',
    '#mup .bubB:before{right:16px;}',
    '#mup .fpA.pop{animation:muPop .5s ease-out;}',
    '#mup .fpB.pop{animation:muPopB .5s ease-out;}',
    '@keyframes muPopB{0%{transform:translate(-50%,-50%) rotate(-2deg) scale(1)}45%{transform:translate(-50%,-50%) rotate(-2deg) scale(1.09)}100%{transform:translate(-50%,-50%) rotate(-2deg) scale(1)}}',
    '@keyframes muBubIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}',
    '.bubcard-bg{position:fixed;inset:0;z-index:100000;background:rgba(20,22,28,.34);display:flex;align-items:center;justify-content:center;padding:26px;box-sizing:border-box;}',
    '.bubcard{max-width:320px;width:100%;max-height:62vh;overflow-y:auto;-webkit-overflow-scrolling:touch;background:rgba(250,250,252,.86);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid rgba(154,160,170,.45);border-radius:16px;padding:14px 16px;font-size:13.5px;line-height:1.6;color:#41454e;box-shadow:0 14px 36px rgba(60,66,78,.28);white-space:pre-wrap;word-break:break-word;}',
    '.bubcard .vbub{display:inline;}',
    '@keyframes muPop{0%{transform:translate(-50%,-50%) scale(1)}45%{transform:translate(-50%,-50%) scale(1.09)}100%{transform:translate(-50%,-50%) scale(1)}}',
    '#mup .ecg{position:relative;width:100%;max-width:355px;flex:0 0 auto;}',
    '#mup .ecg svg{width:100%;height:58px;display:block;overflow:visible;touch-action:none;}',
    '#mup .bgline{fill:none;stroke:#cfd3da;stroke-width:1.6;stroke-dasharray:3 4;stroke-linejoin:round;}',
    '#mup .hiline{fill:none;stroke:#5f646e;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;',
    'filter:drop-shadow(0 1px 2px rgba(120,128,142,.45));}',
    '#mup .flat{fill:none;stroke:#cfd3da;stroke-width:1.6;stroke-dasharray:3 4;}',
    '#mup .dot{position:absolute;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:50%;',
    'background:radial-gradient(circle at 35% 32%,#fff,#7e848e);box-shadow:0 0 7px rgba(110,118,132,.7);pointer-events:none;}',
    '#mup .tl{display:flex;justify-content:space-between;width:100%;max-width:355px;',
    'font-size:11px;color:#9ba1ab;letter-spacing:.06em;}',
    '#mup .meta{text-align:center;width:100%;max-width:355px;}',
    '#mup .song{font-size:17px;font-weight:600;color:#474b54;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '#mup .art{font-size:11.5px;color:#98a0ab;margin-top:6px;letter-spacing:.12em;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    '#mup .stage{overflow:clip;}',
    '#mup .ringwrap{max-width:min(355px,42vh) !important;}',
    '#mup .bubB{top:30px !important;}',
    '#mup .saybar{margin:4px 0 0 !important;}',

    '#mup.kb .pickrow{display:none !important;}',
    '#mup.kb .bubzone{display:none !important;}',
    '#mup.kb .lyrbox{height:56px !important;}',
    '#mup.kb .ringwrap{max-width:150px;}',
    '#mup .lyrbox{position:relative;width:100%;max-width:355px;height:104px;overflow:hidden;flex:0 0 auto;',
    '-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 22%,#000 78%,transparent 100%);}',
    '#mup .lyrlist{position:absolute;left:0;right:0;top:0;transition:transform .42s cubic-bezier(.3,.9,.3,1);}',
    '#mup .lyrline{height:26.4px;line-height:26.4px;text-align:center;font-size:12.5px;color:#b3b8c0;',
    'transition:color .3s,font-size .3s,opacity .3s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 6px;}',
    '#mup .lyrline.cur{color:#4a4f59;font-size:15px;font-weight:600;}',
    '#mup .lyrline.near{color:#8e95a0;}',
    '#mup .lyrempty{height:132px;display:flex;align-items:center;justify-content:center;',
    'font-size:12.5px;color:#b3b8c0;letter-spacing:.1em;}',
    '#mup .ask{position:absolute;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(30,32,36,.55);}',
    '#mup .ask.on{display:flex;}',
    '#mup .askbox{width:86%;max-width:300px;background:#fbfbfc;border-radius:16px;padding:16px;box-shadow:0 12px 30px rgba(0,0,0,.22);}',
    '#mup .askt{font-size:13px;color:#4e535c;margin-bottom:10px;}',
    '#mup .askbox input{width:100%;box-sizing:border-box;border:1px solid #d6dae0;border-radius:10px;padding:10px 12px;font-size:14px;color:#3d414a;outline:none;background:#fff;}',
    '#mup .askb{display:flex;gap:8px;margin-top:12px;}',
    '#mup .askb button{flex:1 1 0;border:0;border-radius:10px;padding:10px 0;font-size:13px;background:#eceef1;color:#4a4f59;}',
    '#mup .askb button#muaskok{background:#4a4f59;color:#fff;}',
    '#mup .ncm{position:absolute;inset:0;z-index:28;display:none;flex-direction:column;background:rgba(248,249,251,.98);}',
    '#mup .ncm.on{display:flex;}',
    '#mup .ncmh{display:flex;align-items:center;justify-content:space-between;padding:calc(env(safe-area-inset-top,0px) + 14px) 16px 10px;}',
    '#mup .ncmh b{font-size:14px;color:#464b54;letter-spacing:.08em;}',
    '#mup .ncmh button{border:0;background:rgba(255,255,255,.92);border-radius:50%;width:30px;height:30px;font-size:15px;color:#6b6f79;line-height:1;}',
    '#mup .ncms{padding:0 16px 10px;display:flex;gap:8px;}',
    '#mup .ncms input{flex:1 1 auto;min-width:0;border:1px solid #d8dce2;border-radius:999px;padding:9px 14px;font-size:13px;outline:none;background:#fff;}',
    '#mup .ncms button{border:0;border-radius:999px;padding:9px 14px;font-size:13px;background:#4a4f59;color:#fff;}',
    '#mup .ncml{flex:1 1 auto;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 8px calc(env(safe-area-inset-bottom,0px) + 14px);}',
    '#mup .ncmi{padding:10px;border-radius:10px;display:flex;justify-content:space-between;gap:10px;align-items:center;}',
    '#mup .ncmi:active{background:#eef0f4;}',
    '#mup .ncmn{font-size:13.5px;color:#3f444d;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '#mup .ncma{font-size:11.5px;color:#9aa1ab;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '#mup .ncmadd{font-size:11.5px;color:#9aa1ab;flex:0 0 auto;}',
    '#mup .ntip{color:#9aa1ab;font-size:12.5px;text-align:center;padding:26px 0;}',
    '#mup .saybar{display:flex;gap:8px;width:100%;max-width:355px;flex:0 0 auto;margin:6px 0 2px;}',
    '#mup .saybar input{flex:1 1 auto;min-width:0;border:1px solid rgba(154,160,170,.5);',
    'background:rgba(255,255,255,.72);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);',
    'border-radius:999px;padding:9px 14px;font-size:12.5px;color:#4c515a;outline:none;-webkit-appearance:none;}',
    '#mup .saybar input::placeholder{color:#a8aeb8;}',
    '#mup .saybar button{flex:0 0 auto;border:0;border-radius:999px;padding:9px 15px;font-size:12.5px;',
    'background:#4a4f59;color:#fff;letter-spacing:.04em;}',
    '#mup .saybar button:active{opacity:.8;}',
    '#mup .pickrow{display:flex;justify-content:center;gap:10px;width:100%;flex:0 0 auto;}',
    '#mup .pick{display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(150,157,170,.35);',
    'background:rgba(255,255,255,.78);color:#61666f;font-size:12.5px;letter-spacing:.06em;',
    'padding:9px 17px;border-radius:20px;box-shadow:0 3px 10px rgba(120,126,138,.13);}',
    '#mup .pick svg{width:14px;height:14px;}',
    '#mup .ctl{display:flex;align-items:center;justify-content:center;gap:34px;width:100%;flex:0 0 auto;}',
    '#mup .ctl button{border:0;background:none;padding:6px;color:#7b8089;display:flex;align-items:center;',
    'justify-content:center;transition:opacity .2s,transform .18s;}',
    '#mup .ctl button:active{transform:scale(.93);}',
    '#mup .ctl .big{width:60px;height:60px;border-radius:50%;color:#565b65;',
    'background:linear-gradient(155deg,#fdfefe,#e4e7eb 48%,#c7cbd2 100%);',
    'box-shadow:0 8px 20px rgba(110,116,128,.24),inset 0 1px 2px #fff;}',
    '#mup .ctl .dis{opacity:.32;}',
    '#mup .mask{position:absolute;inset:0;background:rgba(60,64,72,.28);opacity:0;pointer-events:none;',
    'transition:opacity .26s;z-index:8;}',
    '#mup .mask.on{opacity:1;pointer-events:auto;}',
    '#mup .sheet{position:absolute;left:0;right:0;bottom:0;max-height:78%;z-index:9;',
    'background:linear-gradient(180deg,#fbfbfc,#eceef2);border-radius:20px 20px 0 0;',
    'box-shadow:0 -8px 30px rgba(90,96,110,.22);transform:translateY(102%);',
    'transition:transform .3s cubic-bezier(.3,.9,.3,1);display:flex;flex-direction:column;overflow:hidden;}',
    '#mup .sheet.on{transform:translateY(0);}',
    '#mup .sh{display:flex;align-items:center;justify-content:space-between;padding:15px 20px 11px;flex:0 0 auto;}',
    '#mup .sh b{font-size:14px;letter-spacing:.1em;color:#4a4f59;font-weight:600;}',
    '#mup .sh button{border:0;background:none;color:#8b919b;font-size:13px;padding:4px 6px;}',
    '#mup .sbody{padding:0 16px 22px;overflow-y:auto;}',
    '#mup .grp{background:rgba(255,255,255,.72);border-radius:14px;margin-bottom:11px;overflow:hidden;}',
    '#mup .row{display:flex;align-items:center;justify-content:space-between;padding:13px 15px;',
    'font-size:13px;color:#53585f;border-bottom:1px solid rgba(150,157,170,.14);}',
    '#mup .row:last-child{border-bottom:0;}',
    '#mup .row .v{font-size:12px;color:#9aa0aa;}',
    '#mup .av{width:34px;height:34px;border-radius:50%;object-fit:cover;background:#eef0f3;',
    'box-shadow:0 1px 4px rgba(120,126,138,.2);}',
    '#mup .av.sq{border-radius:7px;}',
    '#mup .pills{display:flex;gap:7px;}',
    '#mup .pill{border:1px solid rgba(150,157,170,.35);background:rgba(255,255,255,.6);color:#71767f;',
    'font-size:12px;padding:6px 12px;border-radius:14px;}',
    '#mup .pill.on{background:#5f646e;color:#fff;border-color:#5f646e;}',
    '#mup .sw{width:44px;height:25px;border-radius:13px;background:#d3d6dc;position:relative;transition:background .22s;}',
    '#mup .sw.on{background:#6c717b;}',
    '#mup .sw i{position:absolute;top:2.5px;left:2.5px;width:20px;height:20px;border-radius:50%;',
    'background:#fff;transition:transform .22s;box-shadow:0 1px 3px rgba(90,96,110,.3);}',
    '#mup .sw.on i{transform:translateX(19px);}',
    '#mup .plist{max-height:150px;overflow-y:auto;}',
    '#mup .pitem{display:flex;align-items:center;gap:9px;padding:10px 15px;font-size:12.5px;',
    'color:#61666f;border-bottom:1px solid rgba(150,157,170,.12);}',
    '#mup .pitem.on{color:#3d424a;font-weight:600;}',
    '#mup .pitem em{font-style:normal;color:#a8aeb7;font-size:11px;}',
    '#mup .empty{font-size:12px;color:#a8aeb7;padding:12px 15px;}',
    '#mup .crop{position:absolute;inset:0;z-index:20;display:none;background:rgba(38,41,47,.86);',
    'flex-direction:column;align-items:center;justify-content:center;gap:16px;}',
    '#mup .crop.on{display:flex;}',
    '#mup .cv{position:relative;width:280px;height:280px;overflow:hidden;background:#000;touch-action:none;}',
    '#mup .cv.round{border-radius:50%;box-shadow:0 0 0 2px rgba(255,255,255,.35);}',
    '#mup .cv img{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;max-width:none;}',
    '#mup .crop .hint2{color:#c9cdd4;font-size:12px;letter-spacing:.08em;}',
    '#mup .crop .cbtn{display:flex;gap:12px;}',
    '#mup .crop .cbtn button{border:0;border-radius:16px;padding:9px 22px;font-size:13px;}',
    '#mup .crop .cbtn .ok{background:#f2f3f5;color:#40454d;}',
    '#mup .crop .cbtn .no{background:rgba(255,255,255,.16);color:#dfe2e7;}',
    '#mup .zoombar{width:240px;}',
    '#mup .zoombar input{width:100%;}',
    '#mup .avpick{position:absolute;inset:0;z-index:22;display:none;background:rgba(38,41,47,.9);',
    'flex-direction:column;padding:22px 18px;box-sizing:border-box;}',
    '#mup .avpick.on{display:flex;}',
    '#mup .avpick h4{color:#e8eaee;font-size:14px;margin:2px 0 16px;font-weight:600;letter-spacing:.08em;text-align:center;}',
    '#mup .avslots{display:flex;gap:12px;margin-bottom:16px;}',
    '#mup .avslots button{flex:1;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);',
    'color:#e6e8ec;font-size:13px;padding:13px;border-radius:12px;}',
    '#mup .avgrid{flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(4,1fr);gap:10px;align-content:start;}',
    '#mup .avcell{position:relative;aspect-ratio:1/1;border-radius:12px;overflow:hidden;background:rgba(255,255,255,.08);}',
    '#mup .avcell img{width:100%;height:100%;object-fit:cover;display:block;}',
    '#mup .avcell b{position:absolute;top:2px;right:2px;width:20px;height:20px;border-radius:50%;',
    'background:rgba(0,0,0,.6);color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;font-weight:400;}',
    '#mup .avempty{color:#9ba1ab;font-size:12.5px;grid-column:span 4;text-align:center;padding:26px 0;}',
    '#mup .avclose{position:absolute;top:14px;right:16px;border:0;background:none;color:#cfd3d9;font-size:20px;}'
  ].join('');

  /* ---------- 心电图 ---------- */
  function ecgD(W, H) {
    var base = H * 0.70, p = W / 5.5, x = 0, d = 'M0 ' + base.toFixed(1);
    while (x < W) {
      var sg = Math.min(p, W - x);
      var X = function (k) { return (x + sg * k).toFixed(1); };
      d += ' L' + X(0.10) + ' ' + base.toFixed(1);
      d += ' Q' + X(0.16) + ' ' + (base - 4.5).toFixed(1) + ' ' + X(0.23) + ' ' + base.toFixed(1);
      d += ' L' + X(0.34) + ' ' + base.toFixed(1);
      d += ' L' + X(0.38) + ' ' + (base + 5).toFixed(1);
      d += ' L' + X(0.45) + ' ' + (base - H * 0.54).toFixed(1);
      d += ' L' + X(0.52) + ' ' + (base + 7).toFixed(1);
      d += ' L' + X(0.56) + ' ' + base.toFixed(1);
      d += ' Q' + X(0.67) + ' ' + (base - 6).toFixed(1) + ' ' + X(0.79) + ' ' + base.toFixed(1);
      d += ' L' + X(1) + ' ' + base.toFixed(1);
      x += p;
    }
    return d;
  }
  function svgWrap() {
    return '<svg viewBox="0 0 330 58" preserveAspectRatio="none">' +
      '<path class="flat" id="muflat" d="M0 40.6 L330 40.6"/>' +
      '<path class="bgline" id="mubg" d=""/>' +
      '<path class="hiline" id="muhi" d=""/></svg>';
  }

  /* ---------- HTML ---------- */
  function mkHTML() {
    var h = '';
    h += '<div class="fog"></div><div class="inner">';
    h += '<div class="topbar">';
    h += '<button class="xbtn" id="mux" aria-label="关闭">&#215;</button>';
    h += '<div class="head">NOW PLAYING</div>';
    h += '<button class="sbtn" id="muset" aria-label="设置">';
    h += '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">';
    h += '<circle cx="12" cy="12" r="3.2"/>';
    h += '<path d="M12 3.2v2M12 18.8v2M4.6 12h-2M21.4 12h-2M6.8 6.8 5.4 5.4M18.6 18.6l-1.4-1.4M17.2 6.8l1.4-1.4M5.4 18.6l1.4-1.4"/>';
    h += '</svg></button></div>';
    h += '<div class="stage">';
    h += '<div class="ringwrap"><div class="rtilt" id="murt">';
    h += '<div class="facepad fpA"><div class="fv" id="mufvA"><img id="muam" alt=""></div></div>';
    h += '<div class="fpBwrap"><div class="facepad fpB"><div class="fv" id="mufvB"><img id="muah" alt=""></div></div></div>';
    h += '<img class="ringimg" src="assets/ring.png" alt="">';
    h += '</div></div>';
    h += '<div class="bubzone" id="mubz"><div class="bub bubA" id="mubA"></div><div class="bub bubB" id="mubB"></div></div>';
    h += '<div class="ecg" id="muecg">' + svgWrap() + '<div class="dot" id="mudot" style="opacity:0"></div></div>';
    h += '<div class="tl"><span id="mutc">0:00</span><span id="mutd">0:00</span></div>';
    h += '<div class="meta"><div class="song" id="musong">未选择音乐</div>';
    h += '<div class="art" id="muart">轻点下方「选择音乐」导入本地音频</div></div>';
    h += '<div class="lyrbox" id="mulbox"><div class="lyrempty" id="mulyt">暂无歌词</div>';
    h += '<div class="lyrlist" id="mulyl"></div></div>';
    h += '<div class="pickrow"><button class="pick" id="mupick">';
    h += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">';
    h += '<path d="M12 5v14M5 12h14"/></svg>选择音乐</button>';
    h += '<button class="pick" id="muncos">';
    h += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">';
    h += '<circle cx="11" cy="11" r="6.4"/><path d="M16 16l4 4"/></svg>在线搜歌</button></div>';
    h += '<div class="ctl">';
    h += '<button id="muprev" aria-label="上一首"><svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor">';
    h += '<path d="M7 5h2v14H7zM19 5v14l-9-7z"/></svg></button>';
    h += '<button class="big" id="muplay" aria-label="播放"><svg id="muicon" viewBox="0 0 24 24" width="25" height="25" fill="currentColor">';
    h += '<path d="M8 5v14l11-7z"/></svg></button>';
    h += '<button id="munext" aria-label="下一首"><svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor">';
    h += '<path d="M15 5h2v14h-2zM5 5l9 7-9 7z"/></svg></button>';
    h += '</div>';
    h += '<div class="saybar"><input id="musay" type="text" placeholder="说点什么…" autocomplete="off">';
    h += '<button id="musaygo">发送</button></div>';
    h += '</div></div>';
    h += '<div class="mask" id="mumask"></div>';
    h += '<div class="sheet" id="musheet">';
    h += '<div class="sh"><b>设置</b><button id="mushut">完成</button></div>';
    h += '<div class="sbody">';
    h += '<div class="grp">';
    h += '<div class="row" data-av="A"><span>我的头像</span><span style="display:flex;align-items:center;gap:9px">';
    h += '<img class="av" id="pavA" alt=""><span class="v">更换</span></span></div>';
    h += '<div class="row" data-av="B"><span>对方头像</span><span style="display:flex;align-items:center;gap:9px">';
    h += '<img class="av sq" id="pavB" alt=""><span class="v">更换</span></span></div>';
    h += '<div class="row" id="mucalrow"><span>头像校准</span><span class="v">拖动对位</span></div>';
    h += '<div class="row" id="mulrcrow"><span>导入歌词 .lrc</span><span class="v" id="mulrcv">未导入</span></div>';
    h += '</div>';
    h += '<div class="grp"><div class="row"><span>播放模式</span><span class="pills" id="mumode">';
    h += '<span class="pill" data-m="order">顺序</span><span class="pill" data-m="single">单曲</span>';
    h += '<span class="pill" data-m="shuffle">随机</span></span></div>';
    h += '<div class="row"><span>戒指动画</span><span class="sw" id="musw"><i></i></span></div>';
    h += '<div class="row"><span>定时关闭（分）</span><span class="pills" id="mutimer">';
    h += '<span class="pill" data-t="0">关</span><span class="pill" data-t="15">15</span>';
    h += '<span class="pill" data-t="30">30</span><span class="pill" data-t="60">60</span></span></div>';
    h += '</div>';
    h += '<div class="grp">';
    h += '<div class="row" id="mncurlrow"><span>网易云服务地址</span><span class="v" id="mncurl">未设置</span></div>';
    h += '<div class="row" id="mncloginrow"><span>网易云登录</span><span class="v" id="mncst">未登录</span></div>';
    h += '<div class="row" id="mncsearchrow"><span>搜索并播放</span><span class="v">打开</span></div>';
    h += '<div class="row" id="mfollrow"><span>跟随网易云 App</span><span class="v" id="mfoll">关</span></div>';
    h += '<div class="row" id="mopenrow"><span>打开网易云音乐</span><span class="v">前往</span></div>';

    h += '</div>';
    h += '<div class="grp"><div class="row" style="padding-bottom:8px"><span>播放列表</span>';
    h += '<span class="v" id="muplc"></span></div><div class="plist" id="mupl"></div></div>';
    h += '</div></div>';
    h += '<div class="ncm" id="muncm">';
    h += '<div class="ncmh"><b>网易云</b><button id="muncmx">&#215;</button></div>';
    h += '<div class="ncms"><input id="munckw" placeholder="搜歌名 / 歌手" autocomplete="off"><button id="muncgo">搜索</button></div>';
    h += '<div class="ncml" id="muncml"><div class="ntip">在上面输入关键词</div></div></div>';
    h += '<div class="ask" id="muask"><div class="askbox"><div class="askt" id="muaskt"></div>';
    h += '<input id="muaski" type="text" autocomplete="off">';
    h += '<div class="askb"><button id="muaskno">取消</button><button id="muaskok">确定</button></div></div></div>';
    h += '<div class="cal" id="mucal">';
    h += '<div class="calhd">头像校准</div>';
    h += '<div class="calnote">拖动头像对位 · 双指缩放 · 下拉滑块微调</div>';
    h += '<div class="calbox"><div class="calwrap" id="mucalw">';
    h += '<div class="facepad fpA"><div class="fv" id="mucfvA"><img id="mucam" alt=""></div></div>';
    h += '<div class="facepad fpB"><div class="fv" id="mucfvB"><img id="mucah" alt=""></div></div>';
    h += '<img class="ringimg" src="assets/ring.png" alt="">';
    h += '<div class="ref refA" id="murefA"></div><div class="ref refB" id="murefB"></div>';
    h += '</div></div>';
    h += '<div class="caltabs"><button data-s="A">左边·我</button><button data-s="B">右边·对方</button><button id="mureft">参考线</button></div>';
    h += '<div class="calsl"><span>大小</span><input type="range" id="mucals" min="60" max="200" value="100"></div>';
    h += '<div class="calsl"><span>旋转</span><input type="range" id="mucalr" min="-30" max="30" value="0"></div>';
    h += '<div class="calfoot"><button id="mucalno">取消</button><button id="mucalrs">复位</button><button class="pri" id="mucalok">保存</button></div>';
    h += '</div>';
    h += '<div class="crop" id="mucrop">';
    h += '<div class="cv" id="mucv"><img id="mucimg" alt=""></div>';
    h += '<div class="hint2">拖动调整位置 · 滑块缩放</div>';
    h += '<div class="zoombar"><input type="range" id="muzoom" min="100" max="320" value="100"></div>';
    h += '<div class="cbtn"><button class="no" id="mucno">取消</button>';
    h += '<button class="ok" id="mucok">确定</button></div></div>';
    h += '<div class="avpick" id="muavpick">';
    h += '<button class="avclose" id="muvpkx">&#215;</button>';
    h += '<h4 id="muvpkt">我的头像</h4>';
    h += '<div class="avslots"><button id="muvpknative">从相册选</button>';
    h += '<button id="muvpklib">头像库</button></div>';
    h += '<div class="avgrid" id="muvpkgrid"></div></div>';
    return h;
  }

  function build() {
    if (built) return;
    built = true;
    var st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    var d = document.createElement('div');
    d.id = 'mup';
    d.innerHTML = mkHTML();
    document.body.appendChild(d);
    wire();
  }

  function wire() {
    document.getElementById('mux').onclick = close;
    document.getElementById('muplay').onclick = toggle;
    document.getElementById('muprev').onclick = function () { jump(-1, false); };
    document.getElementById('munext').onclick = function () { jump(1, false); };
    document.getElementById('mupick').onclick = pick;

    var ec = document.getElementById('muecg');
    ec.addEventListener('pointerdown', seekStart);
    ec.addEventListener('pointermove', seekMove);
    ec.addEventListener('pointerup', seekEnd);
    ec.addEventListener('pointercancel', seekEnd);

    AU.addEventListener('timeupdate', function () { paintBar(); tickLRC(false); });
    AU.addEventListener('loadedmetadata', paintBar);
    AU.addEventListener('durationchange', paintBar);
    AU.addEventListener('ended', onEnded);
    AU.addEventListener('play', function () { playing = true; setIcon(); });
    AU.addEventListener('pause', function () { playing = false; setIcon(); });

    var bg = document.getElementById('mubg'), hi = document.getElementById('muhi');
    var dd = ecgD(330, 58);
    bg.setAttribute('d', dd);
    hi.setAttribute('d', dd);
    ecgLen = hi.getTotalLength ? hi.getTotalLength() : 0;
    if (ecgLen) { hi.style.strokeDasharray = ecgLen + ' ' + ecgLen; hi.style.strokeDashoffset = ecgLen; }

    document.getElementById('muset').onclick = openSheet;
    document.getElementById('mushut').onclick = closeSheet;
    document.getElementById('mumask').onclick = closeSheet;
    document.getElementById('mulrcrow').onclick = importLRC;

    var rg = document.querySelectorAll('#mup .row[data-av]');
    for (var i = 0; i < rg.length; i++) {
      (function (r) { r.onclick = function () { if (AVN) openPicker(r.getAttribute('data-av')); else startCrop(r.getAttribute('data-av')); }; })(rg[i]);
    }
    var pl = document.querySelectorAll('#mumode .pill');
    for (var j = 0; j < pl.length; j++) {
      (function (p) {
        p.onclick = function () { ST.mode = p.getAttribute('data-m'); saveST(); syncSheet(); };
      })(pl[j]);
    }
    var pt = document.querySelectorAll('#mutimer .pill');
    for (var m = 0; m < pt.length; m++) {
      (function (p) {
        p.onclick = function () {
          ST.timer = +p.getAttribute('data-t'); saveST(); syncSheet();
          timerLeft = ST.timer * 60; timerTick = 0;
        };
      })(pt[m]);
    }
    document.getElementById('musw').onclick = function () {
      ST.anim = !ST.anim; saveST(); syncSheet(); applyAnim();
    };

    bindAvatarUI();
    bindCal();
    bindBub();
    bindNcm();
    bindExt();
    initCrop();
    applyAnim();
    paintBar();
    renderList();
  }

  function applyAnim() {
    var t = document.getElementById('murt');
    if (!t) return;
    if (ST.anim) t.classList.add('anim'); else t.classList.remove('anim');
  }

  function paintBar() {
    var hi = document.getElementById('muhi'), bg = document.getElementById('mubg'),
      flat = document.getElementById('muflat'), dot = document.getElementById('mudot');
    if (!hi) return;
    var dd = dur(), tt = Math.min(cur(), dd), p = dd > 0 ? tt / dd : 0;

    if (!hasSong) {
      flat.style.display = ''; hi.style.display = 'none'; bg.style.display = 'none';
      if (dot) dot.style.opacity = '0';
      document.getElementById('mutc').textContent = '0:00';
      document.getElementById('mutd').textContent = '0:00';
      return;
    }
    flat.style.display = 'none'; hi.style.display = ''; bg.style.display = '';
    if (ecgLen) hi.style.strokeDashoffset = (ecgLen * (1 - p)).toFixed(1);
    document.getElementById('mutc').textContent = fmt(tt);
    document.getElementById('mutd').textContent = fmt(dd);
    if (ecgLen && hi.getPointAtLength && dot) {
      var q = hi.getPointAtLength(ecgLen * p);
      var box = document.getElementById('muecg').getBoundingClientRect();
      var sv = hi.ownerSVGElement.getBoundingClientRect();
      dot.style.left = (q.x / 330 * sv.width) + 'px';
      dot.style.top = (q.y + (sv.top - box.top)) + 'px';
    }
    if (dot) dot.style.opacity = playing ? '1' : '0';
  }

  function setIcon() {
    var ic = document.getElementById('muicon'), pb = document.getElementById('muplay');
    if (!ic) return;
    var pl2 = EXTST.on ? EXTST.playing : playing;
    ic.innerHTML = pl2 ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
    if (pb) { if (hasSong) pb.classList.remove('dis'); else pb.classList.add('dis'); }
    paintBar();
  }

  function toggle() {
    if (EXTST.on) {
      var np = ncmNative();
      if (np) np.mediaCtrl({ action: 'toggle' }).then(function () { setTimeout(tickExt, 350); }).catch(function () {});
      return;
    }
    if (!hasSong) { pick(); return; }
    if (AU.paused) AU.play().catch(function (e) { alert('播放失败：' + (e && e.message ? e.message : e)); });
    else AU.pause();
  }

  function onEnded() {
    if (ST.mode === 'single') { try { AU.currentTime = 0; AU.play(); } catch (e) {} return; }
    if (!PL.length) return;
    jump(1, true);
  }

  function jump(dir, auto) {
    if (EXTST.on) {
      var npj = ncmNative();
      if (npj) npj.mediaCtrl({ action: dir > 0 ? 'next' : 'prev' }).then(function () { setTimeout(tickExt, 700); }).catch(function () {});
      return;
    }
    if (!PL.length) { if (!auto) pick(); return; }
    if (PL.length === 1) { load(PL[0], true); return; }
    var n = PI;
    if (ST.mode === 'shuffle') {
      while (n === PI) n = Math.floor(Math.random() * PL.length);
    } else {
      n = (PI + dir + PL.length) % PL.length;
    }
    PI = n;
    load(PL[PI], true);
  }

  function load(it, autoplay) {
    if (!it) return;
    var idx = PL.indexOf(it);
    if (idx >= 0) PI = idx;
    hasSong = true;
    AU.src = it.url;
    document.getElementById('musong').textContent = it.name || '未知曲目';
    document.getElementById('muart').textContent = it.artist || '未知歌手';
    setIcon();
    if (autoplay !== false) AU.play().catch(function () { setIcon(); });
    loadLRCFor(it);
    renderList();
  }

  var CC10 = String.fromCharCode(10), CC13 = String.fromCharCode(13), CC0 = String.fromCharCode(0);

  function stripExt(nm) {
    var k = nm.lastIndexOf('.');
    if (k > 0 && (nm.length - k) <= 6) return nm.slice(0, k);
    return nm;
  }
  function splitName(nm) {
    var seps = [' - ', ' – ', ' — ', '-', '_'];
    for (var i = 0; i < seps.length; i++) {
      var k = nm.indexOf(seps[i]);
      if (k > 0 && k < nm.length - 2) {
        return [nm.slice(0, k).trim(), nm.slice(k + seps[i].length).trim()];
      }
    }
    return ['', nm];
  }

  function pick() {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'audio/*';
    inp.multiple = true;
    inp.onchange = function () {
      var fs = [].slice.call(inp.files || []);
      if (!fs.length) return;
      var first = PL.length;
      for (var i = 0; i < fs.length; i++) {
        (function (f) {
          var nm = stripExt(f.name || '未知曲目');
          var sp = splitName(nm);
          var item = { name: sp[1] || nm, artist: sp[0], url: URL.createObjectURL(f) };
          PL.push(item);
          id3(f, function (tag) {
            if (!tag) return;
            if (tag.artist) item.artist = tag.artist;
            if (tag.title) item.name = tag.title;
            if (PL[PI] === item) {
              document.getElementById('musong').textContent = item.name;
              document.getElementById('muart').textContent = item.artist || '未知歌手';
            }
            renderList();
          });
        })(fs[i]);
      }
      PI = first;
      load(PL[PI], true);
    };
    inp.click();
  }

  function id3(file, cb) {
    try {
      var fr = file.slice(0, 400 * 1024);
      fr.arrayBuffer().then(function (buf) {
        try {
          var b = new Uint8Array(buf);
          if (b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) { cb(null); return; }
          var size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9];
          var p = 10, res = {};
          while (p < 10 + size && p + 10 < b.length) {
            var id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
            var sz = (b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7];
            if (sz <= 0 || p + 10 + sz > b.length) break;
            if (id.charAt(0) === 'T') {
              var enc = b[p + 10];
              var data = b.subarray(p + 11, p + 10 + sz);
              var s = '';
              try {
                if (enc === 1 || enc === 2) s = new TextDecoder('utf-16').decode(data);
                else if (enc === 3) s = new TextDecoder('utf-8').decode(data);
                else s = new TextDecoder('windows-1252').decode(data);
              } catch (e2) {}
              res[id] = s.split(CC0).join('').trim();
            }
            p += 10 + sz;
          }
          cb({ title: res['TIT2'] || '', artist: res['TPE1'] || '' });
        } catch (e3) { cb(null); }
      }).catch(function () { cb(null); });
    } catch (e4) { cb(null); }
  }

  function parseLRC(txt) {
    var out = [];
    var lines = String(txt).split(CC13).join('').split(CC10);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i] || '';
      var times = [];
      while (line.charAt(0) === '[') {
        var e = line.indexOf(']');
        if (e < 0) break;
        var tag = line.slice(1, e);
        var c = tag.indexOf(':');
        if (c > 0) {
          var mm = parseFloat(tag.slice(0, c));
          var ss = parseFloat(tag.slice(c + 1));
          if (isFinite(mm) && isFinite(ss)) times.push(mm * 60 + ss);
        }
        line = line.slice(e + 1);
      }
      var text = line.trim();
      if (text && times.length) {
        for (var k = 0; k < times.length; k++) out.push({ t: times[k], s: text });
      }
    }
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function loadLRCFor(it) {
    LRC = [];
    lrcIdx = -1;
    var txt = ST.lrc[it.name + '|' + (it.artist || '')];
    if (txt) LRC = parseLRC(txt);
    renderLRC();
    var v = document.getElementById('mulrcv');
    if (v) v.textContent = txt ? '已导入' : '未导入';
  }

  function renderLRC() {
    var list = document.getElementById('mulyl'), empty = document.getElementById('mulyt');
    if (!list) return;
    if (!LRC.length) {
      list.innerHTML = '';
      list.style.transform = 'translateY(0px)';
      if (empty) empty.style.display = '';
      return;
    }
    if (empty) empty.style.display = 'none';
    var h = '';
    for (var i = 0; i < LRC.length; i++) h += '<div class="lyrline" data-i="' + i + '">' + esc(LRC[i].s) + '</div>';
    list.innerHTML = h;
    lrcIdx = -1;
    tickLRC(true);
  }

  function tickLRC(force) {
    if (!LRC.length) return;
    var t = cur(), i = -1;
    for (var k = 0; k < LRC.length; k++) { if (LRC[k].t <= t + 0.15) i = k; else break; }
    if (i === lrcIdx && !force) return;
    lrcIdx = i;
    var list = document.getElementById('mulyl');
    if (!list) return;
    var rows = list.children;
    for (var j = 0; j < rows.length; j++) {
      var df = j - i;
      var cls = 'lyrline';
      if (df === 0) cls += ' cur';
      else if (Math.abs(df) <= 2) cls += ' near';
      rows[j].className = cls;
      rows[j].style.opacity = df === 0 ? '1' : (Math.abs(df) === 1 ? '.66' : (Math.abs(df) === 2 ? '.36' : '0'));
      rows[j].style.visibility = Math.abs(df) > 3 ? 'hidden' : '';
    }
    var lh = 26.4;
    var y = (i - 2) * lh;
    list.style.transform = 'translateY(' + (-(y < 0 ? 0 : y)).toFixed(1) + 'px)';
  }

  function esc(s) {
    return String(s).replace(/[&<>]/g, function (c) {
      if (c === '&') return '&amp;';
      if (c === '<') return '&lt;';
      return '&gt;';
    });
  }

  function importLRC() {
    if (!PL[PI]) { alert('先选择一首音乐'); return; }
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.lrc,text/plain';
    inp.onchange = function () {
      var f = (inp.files || [])[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var txt = String(r.result || '');
        ST.lrc[PL[PI].name + '|' + (PL[PI].artist || '')] = txt;
        saveST();
        LRC = parseLRC(txt);
        renderLRC();
        var v = document.getElementById('mulrcv');
        if (v) v.textContent = '已导入';
      };
      r.readAsText(f, 'utf-8');
    };
    inp.click();
  }

  /* ---------- 拖动进度 ---------- */
  var seeking = false;
  function seekAt(e) {
    if (!hasSong) return;
    var bw = document.getElementById('muecg').getBoundingClientRect();
    var x = Math.max(0, Math.min(1, (e.clientX - bw.left) / bw.width));
    if (EXTST.on) {
      if (EXTST.dur > 0) {
        EXTST.pos = x * EXTST.dur;
        EXTST.at = Date.now();
        var nps = ncmNative();
        if (nps) nps.mediaCtrl({ action: 'seek', ms: Math.round(EXTST.pos) }).catch(function () {});
      }
    } else if (isFinite(AU.duration) && AU.duration > 0) AU.currentTime = x * AU.duration;
    paintBar(); tickLRC(true);
  }
  function seekStart(e) { seeking = true; seekAt(e); }
  function seekMove(e) { if (seeking) seekAt(e); }
  function seekEnd() { seeking = false; }

  /* ---------- 设置 ---------- */
  function openSheet() {
    syncSheet();
    document.getElementById('mumask').classList.add('on');
    document.getElementById('musheet').classList.add('on');
  }
  function closeSheet() {
    var m = document.getElementById('mumask'), s = document.getElementById('musheet');
    if (m) m.classList.remove('on');
    if (s) s.classList.remove('on');
  }
  function syncSheet() {
    var a = document.getElementById('pavA'), b = document.getElementById('pavB');
    if (a) a.src = avMe();
    if (b) b.src = avHe();
    var pills = document.querySelectorAll('#mumode .pill');
    for (var i = 0; i < pills.length; i++) {
      pills[i].className = 'pill' + (pills[i].getAttribute('data-m') === ST.mode ? ' on' : '');
    }
    var tp = document.querySelectorAll('#mutimer .pill');
    for (var j = 0; j < tp.length; j++) {
      tp[j].className = 'pill' + (+tp[j].getAttribute('data-t') === +ST.timer ? ' on' : '');
    }
    var sw = document.getElementById('musw');
    if (sw) sw.className = 'sw' + (ST.anim ? ' on' : '');
    var v = document.getElementById('mulrcv');
    if (v) v.textContent = (PL[PI] && ST.lrc[songKey()]) ? '已导入' : '未导入';
  }

  function renderList() {
    var box = document.getElementById('mupl');
    if (!box) return;
    if (!PL.length) {
      box.innerHTML = '<div class="empty">还没有选择音乐</div>';
    } else {
      var h = '';
      for (var i = 0; i < PL.length; i++) {
        h += '<div class="pitem' + (i === PI ? ' on' : '') + '" data-i="' + i + '">';
        h += '<span>' + esc(PL[i].name) + '</span><em>' + esc(PL[i].artist || '') + '</em></div>';
      }
      box.innerHTML = h;
      var its = box.querySelectorAll('.pitem');
      for (var k = 0; k < its.length; k++) {
        (function (el) {
          el.onclick = function () { load(PL[+el.getAttribute('data-i')], true); };
        })(its[k]);
      }
    }
    var c = document.getElementById('muplc');
    if (c) c.textContent = PL.length ? PL.length + ' 首' : '';
  }

  /* ---------- 头像裁切 ---------- */
  var CR = { side: 'A', img: null, nw: 0, nh: 0, base: 1, zoom: 1, tx: 0, ty: 0, S: 280, drag: false, sx: 0, sy: 0 };

  function loadImage(f, cb, err) {
    var done = false;
    function ok(img, url) { if (done) return; done = true; cb(img, url); }
    function fail() { if (done) return; done = true; err(); }

    function viaBitmap() {
      if (!window.createImageBitmap) { fail(); return; }
      try {
        createImageBitmap(f).then(function (bm) {
          var mx = Math.max(bm.width, bm.height);
          var sc = mx > 600 ? 600 / mx : 1;
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(bm.width * sc));
          c.height = Math.max(1, Math.round(bm.height * sc));
          c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
          var du = '';
          try { du = c.toDataURL('image/jpeg', 0.8); } catch (e) {}
          ok(bm, du);
        }).catch(function () { fail(); });
      } catch (e) { fail(); }
    }

    function viaObjectURL() {
      try {
        var u = URL.createObjectURL(f);
        var im = new Image();
        im.onload = function () { ok(im, u); };
        im.onerror = function () { viaBitmap(); };
        im.src = u;
      } catch (e) { viaBitmap(); }
    }

    try {
      var r = new FileReader();
      r.onload = function () {
        var du = String(r.result || '');
        if (!du) { viaObjectURL(); return; }
        var im = new Image();
        im.onload = function () { ok(im, du); };
        im.onerror = function () { viaObjectURL(); };
        im.src = du;
      };
      r.onerror = function () { viaObjectURL(); };
      r.readAsDataURL(f);
    } catch (e) { viaObjectURL(); }
  }

  function prepImage(im, cb) {
    var w = im.naturalWidth || im.width,
      h = im.naturalHeight || im.height;
    var MAXD = 1200;
    if (Math.max(w, h) <= MAXD) { cb(im, w, h); return; }
    var sc = MAXD / Math.max(w, h);
    var cw = Math.max(1, Math.round(w * sc)),
      ch = Math.max(1, Math.round(h * sc));
    var c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    c.getContext('2d').drawImage(im, 0, 0, cw, ch);
    cb(c, cw, ch);
  }

  function startCrop(side) {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = function () {
      var f = (inp.files || [])[0];
      if (!f) return;
      if (!f.size) { alert('这个文件是空的，换一张试试'); return; }
      loadImage(f, function (img, srcUrl) {
        prepImage(img, function (src, w, h) {
          CR.side = side;
          CR.img = src;
          CR.nw = w;
          CR.nh = h;
          CR.zoom = 1;
          CR.tx = 0;
          CR.ty = 0;
          CR.base = Math.max(CR.S / CR.nw, CR.S / CR.nh);
          var cv = document.getElementById('mucv');
          cv.className = 'cv' + (side === 'A' ? ' round' : '');
          var el = document.getElementById('mucimg');
          if (srcUrl) el.src = srcUrl;
          document.getElementById('muzoom').value = 100;
          document.getElementById('mucrop').classList.add('on');
          cropPaint();
        });
      }, function () {
        alert('这张图读不出来。可能是 HEIC 格式或太大：先在相册里截个图，或转成 JPG 再选。');
      });
    };
    inp.click();
  }

  function cropPaint() {
    var el = document.getElementById('mucimg');
    if (!el || !CR.img) return;
    var sc = CR.base * CR.zoom;
    var w = CR.nw * sc, h = CR.nh * sc;
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    var x = CR.S / 2 - w / 2 + CR.tx;
    var y = CR.S / 2 - h / 2 + CR.ty;
    el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }

  function initCrop() {
    var cv = document.getElementById('mucv');
    cv.addEventListener('pointerdown', function (e) {
      CR.drag = true;
      CR.sx = e.clientX - CR.tx;
      CR.sy = e.clientY - CR.ty;
      if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', function (e) {
      if (!CR.drag) return;
      CR.tx = e.clientX - CR.sx;
      CR.ty = e.clientY - CR.sy;
      cropPaint();
    });
    cv.addEventListener('pointerup', function () { CR.drag = false; });
    cv.addEventListener('pointercancel', function () { CR.drag = false; });
    document.getElementById('muzoom').oninput = function () {
      CR.zoom = (+this.value) / 100;
      cropPaint();
    };
    document.getElementById('mucno').onclick = function () {
      document.getElementById('mucrop').classList.remove('on');
    };
    document.getElementById('mucok').onclick = function () {
      if (!CR.img) return;
      var sc = CR.base * CR.zoom;
      var w = CR.nw * sc, h = CR.nh * sc;
      var left = CR.S / 2 - w / 2 + CR.tx;
      var top = CR.S / 2 - h / 2 + CR.ty;
      var sx = (0 - left) / sc;
      var sy = (0 - top) / sc;
      var sw = CR.S / sc, sh = CR.S / sc;
      var OUT = 384;
      var c = document.createElement('canvas');
      c.width = OUT; c.height = OUT;
      var g = c.getContext('2d');
      g.fillStyle = '#fdfdfe';
      g.fillRect(0, 0, OUT, OUT);
      if (CR.side === 'A') {
        g.beginPath();
        g.arc(OUT / 2, OUT / 2, OUT / 2, 0, Math.PI * 2);
        g.clip();
      }
      try { g.drawImage(CR.img, sx, sy, sw, sh, 0, 0, OUT, OUT); } catch (e) {}
      var qs = [0.88, 0.72, 0.58, 0.45, 0.34];
      var data = '', ok = false;
      for (var qi = 0; qi < qs.length; qi++) {
        try { data = c.toDataURL('image/jpeg', qs[qi]); } catch (e2) { data = ''; }
        if (!data) continue;
        if (saveAv(CR.side, data)) { syncSettingAvatar(CR.side, data); ok = true; break; }
      }
      if (ok) {
        if (CR.side === 'A') {
          ST.avA = data;
          var ia = document.getElementById('muam');
          if (ia) ia.src = data;
        } else {
          ST.avB = data;
          var ib = document.getElementById('muah');
          if (ib) ib.src = data;
        }
        syncSheet();
      } else {
        alert('头像存不下来：本地存储空间不够了。先清一下浏览器数据，或换一张小一点的图。');
      }
      document.getElementById('mucrop').classList.remove('on');
    };
  }

  /* ---------- 头像（原生选图 + 头像库） ---------- */
  var AVN = null;
  try {
    if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.AvatarIo) {
      AVN = window.Capacitor.Plugins.AvatarIo;
    }
  } catch (eA) {}
  var AVS = 'A';
  var NL = String.fromCharCode(10);

  function avFail(e) {
    var m = (e && e.message) ? String(e.message) : String(e);
    if (m === 'cancelled') return;
    var step = 'unknown', lg = '', a = m.indexOf('STEP='), c = m.indexOf('LOG=');
    if (a >= 0) {
      var b = m.indexOf(' | ', a);
      step = m.slice(a + 5, b < 0 ? m.length : b);
    }
    if (c >= 0) lg = m.slice(c + 4);
    alert('换头像失败' + NL + '步骤：' + step + NL + '错误：' + m.split(NL).join(' ') + NL + '日志：' + (lg || '(无)'));
  }

  function openPicker(side) {
    AVS = side;
    var t = document.getElementById('muvpkt');
    if (t) t.textContent = side === 'A' ? '我的头像' : '对方头像';
    var el = document.getElementById('muavpick');
    if (el) el.classList.add('on');
    loadLib();
  }
  function closeAv() {
    var el = document.getElementById('muavpick');
    if (el) el.classList.remove('on');
  }
  function loadLib() {
    var g = document.getElementById('muvpkgrid');
    if (!g) return;
    if (!AVN) { g.innerHTML = '<div class="avempty">原生模块不可用（网页预览模式）</div>'; return; }
    g.innerHTML = '<div class="avempty">读取中…</div>';
    AVN.list().then(function (r) {
      var items = (r && r.items) || [];
      if (!items.length) { g.innerHTML = '<div class="avempty">库里还没有头像</div>'; return; }
      var h = '';
      for (var i = 0; i < items.length; i++) {
        h += '<div class="avcell" data-f="' + items[i].file + '">';
        h += '<img src="' + items[i].dataUrl + '" alt="">';
        h += '<b data-del="' + items[i].file + '">&#215;</b></div>';
      }
      g.innerHTML = h;
      var cells = g.querySelectorAll('.avcell');
      for (var k = 0; k < cells.length; k++) {
        (function (el) {
          el.onclick = function (ev) {
            var tg = ev.target;
            if (tg && tg.getAttribute && tg.getAttribute('data-del')) {
              var f = tg.getAttribute('data-del');
              AVN.remove({ file: f }).then(function () { loadLib(); }).catch(avFail);
              return;
            }
            var file = el.getAttribute('data-f');
            AVN.read({ file: file }).then(function (r2) {
              applyAvatar(AVS, r2.dataUrl, file, r2.log);
              closeAv();
            }).catch(avFail);
          };
        })(cells[k]);
      }
    }).catch(avFail);
  }
  function applyAvatar(side, dataUrl, file, lg) {
    if (!dataUrl) return;
    ST['av' + side] = dataUrl;
    syncSettingAvatar(side, dataUrl);
    var ok = saveAv(side, dataUrl);
    var img = document.getElementById(side === 'A' ? 'muam' : 'muah');
    if (img) img.src = dataUrl;
    syncSheet();
    if (!ok) alert('头像已应用，但写不进本地存储（空间不足），重启后会丢。' + NL + '日志：' + (lg || '(无)'));
  }
  function pickNative() {
    if (!AVN) { alert('原生模块不可用（网页预览模式）'); return; }
    AVN.pick().then(function (r) {
      applyAvatar(AVS, r.dataUrl, r.file, r.log);
      closeAv();
    }).catch(avFail);
  }
  function bindAvatarUI() {
    var x = document.getElementById('muvpkx');
    if (x) x.onclick = closeAv;
    var n = document.getElementById('muvpknative');
    if (n) n.onclick = pickNative;
    var l = document.getElementById('muvpklib');
    if (l) l.onclick = loadLib;
  }

  /* ---------- 跟随外部播放器 ---------- */
  var extTimer = 0;
  function extSyncUI() {
    var v = document.getElementById('mfoll');
    if (v) v.textContent = EXTST.on ? '开' : '关';
    var t = document.getElementById('mfollrow');
    if (t) t.style.opacity = ncmNative() ? '1' : '.45';
  }
  function fetchLrcFor(t, a, key) {
    var np = ncmNative();
    if (!np) return;
    np.lrclib({ title: t, artist: a }).then(function (x) {
      var sl = '';
      if (x && x.ok) {
        try { var d = JSON.parse(x.json || '{}'); sl = d.syncedLyrics || ''; } catch (e0) { sl = ''; }
      }
      if (sl) return sl;
      return np.search({ keywords: t + ' ' + a }).then(function (r) {
        var d2 = {};
        try { d2 = JSON.parse(r.json || '{}'); } catch (e1) { d2 = {}; }
        var list = (d2.result && d2.result.songs) || [];
        if (!list.length) return '';
        return np.lyric({ id: String(list[0].id) }).then(function (lr) {
          var d3 = {};
          try { d3 = JSON.parse(lr.json || '{}'); } catch (e2) { d3 = {}; }
          return (d3.lrc && d3.lrc.lyric) || '';
        });
      });
    }).then(function (txt) {
      if (!txt) return;
      ST.lrc[key] = txt;
      trimLRC();
      saveST();
      if (EXTST.title === t) {
        LRC = parseLRC(txt);
        renderLRC();
        tickLRC(true);
      }
      var lv = document.getElementById('mulrcv');
      if (lv) lv.textContent = '已导入';
    }).catch(function () {});
  }
  function tickExt() {
    var np = ncmNative();
    if (!np || !EXTST.on) return;
    np.mediaNow().then(function (r) {
      if (!r || !r.found) return;
      EXTST.dur = +r.duration || 0;
      EXTST.pos = +r.position || 0;
      EXTST.at = Date.now();
      EXTST.playing = !!r.playing;
      var t = r.title || '', a = r.artist || '';
      if (t && (t !== EXTST.title || a !== EXTST.artist)) {
        EXTST.title = t;
        EXTST.artist = a;
        hasSong = true;
        var se = document.getElementById('musong'), ae = document.getElementById('muart');
        if (se) se.textContent = t;
        if (ae) ae.textContent = a || '网易云音乐';
        var key = t + '|' + a;
        if (ST.lrc[key]) {
          LRC = parseLRC(ST.lrc[key]);
          renderLRC();
        } else {
          LRC = [];
          renderLRC();
          fetchLrcFor(t, a, key);
        }
        var lv = document.getElementById('mulrcv');
        if (lv) lv.textContent = ST.lrc[key] ? '已导入' : '未导入';
      }
      setIcon();
      paintBar();
      tickLRC(false);
    }).catch(function () {});
  }
  function extStart() {
    if (extTimer) return;
    tickExt();
    extTimer = setInterval(tickExt, 1500);
  }
  function extStop() {
    if (extTimer) { clearInterval(extTimer); extTimer = 0; }
  }
  function bindExt() {
    var r1 = document.getElementById('mfollrow');
    if (r1) r1.onclick = function () {
      var np = ncmNative();
      if (!np) { alert('原生模块不可用'); return; }
      if (EXTST.on) {
        EXTST.on = false;
        ST.extOn = false;
        saveST();
        extStop();
        extSyncUI();
        alert('已切回本地播放模式');
        return;
      }
      np.mediaNow().then(function (r) {
        if (!r || !r.permitted) {
          alert('需要先给 Lunelay 开「通知使用权」，才能读取网易云正在播放的歌。\n点确定后去设置里勾选「Lunelay 媒体读取」。');
          np.openNotifSettings().catch(function () {});
          return;
        }
        EXTST.on = true;
        ST.extOn = true;
        saveST();
        extSyncUI();
        extStart();
        alert('已开启：现在播的是网易云 App 里的歌。');
      }).catch(function (e) { alert('读取失败：' + (e && e.message ? e.message : e)); });
    };
    var r2 = document.getElementById('mopenrow');
    if (r2) r2.onclick = function () {
      var np = ncmNative();
      if (!np) return;
      np.openNetease().then(function (r) {
        if (!r || !r.ok) alert('打不开：' + ((r && r.error) || '未知原因'));
      }).catch(function () {});
    };
    extSyncUI();
  }
  /* ---------- 网易云 ---------- */
  var ASKQ = null, NCMB = [];
  function askInput(title, val, pwd) {
    return new Promise(function (res) {
      ASKQ = res;
      var t = document.getElementById('muaskt');
      if (t) t.textContent = title;
      var i = document.getElementById('muaski');
      if (i) { i.value = val || ''; i.type = pwd ? 'password' : 'text'; }
      var el = document.getElementById('muask');
      if (el) el.classList.add('on');
      setTimeout(function () { try { if (i) i.focus(); } catch (e) {} }, 150);
    });
  }
  function askDone(ok) {
    var el = document.getElementById('muask');
    if (el) el.classList.remove('on');
    var i = document.getElementById('muaski');
    var v = ok ? String((i && i.value) || '').trim() : null;
    var f = ASKQ; ASKQ = null;
    if (f) f(v);
  }
  function ncBase() { return String(ST.ncmUrl || '').replace(/\/+$/, ''); }
  function ncmNative() {
    try {
      if (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.NcmIo) return Capacitor.Plugins.NcmIo;
    } catch (e) {}
    return null;
  }
  function ncGet(path, q) {
    var base = ncBase();
    if (!base) return Promise.reject(new Error('还没填服务地址'));
    var ps = [];
    var o = q || {};
    Object.keys(o).forEach(function (k) {
      if (o[k] === undefined || o[k] === null || o[k] === '') return;
      ps.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k]));
    });
    if (ST.ncmCookie) ps.push('cookie=' + encodeURIComponent(ST.ncmCookie));
    var url = base + path + (ps.length ? ('?' + ps.join('&')) : '');
    return fetch(url, { method: 'GET' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function trimLRC() {
    var ks = Object.keys(ST.lrc || {});
    if (ks.length <= 12) return;
    for (var i = 0; i < ks.length - 12; i++) delete ST.lrc[ks[i]];
  }
  function syncNcm() {
    var a = document.getElementById('mncurl');
    if (a) a.textContent = ncmNative() ? '内置直连' : (ncBase() ? ncBase().replace(/^https?:\/\//, '').slice(0, 24) : '未设置');
    var b = document.getElementById('mncst');
    if (b) b.textContent = ST.ncmCookie ? '已登录' : '未登录';
  }
  function ncmTip(t) {
    var l = document.getElementById('muncml');
    if (l) l.innerHTML = '<div class="ntip">' + esc(t) + '</div>';
  }
  function openNcm() {
    if (!ncmNative() && !ncBase()) { alert('原生模块不可用，也没填服务地址'); return; }
    var el = document.getElementById('muncm');
    if (el) el.classList.add('on');
  }
  function esc2(v) { return esc(v == null ? '' : v); }
  function renderNcm(list) {
    var l = document.getElementById('muncml');
    if (!l) return;
    if (!list.length) { l.innerHTML = '<div class="ntip">没搜到</div>'; return; }
    NCMB = list;
    var h = '';
    for (var k = 0; k < list.length; k++) {
      var s2 = list[k];
      var ar = (s2.ar && s2.ar.length) ? s2.ar.map(function (x) { return x.name; }).join(' / ') : ((s2.artists || []).map(function (x) { return x.name; }).join(' / '));
      var fee = s2.fee;
      h += '<div class="ncmi" data-i="' + k + '"><div style="min-width:0"><div class="ncmn">' + esc2(s2.name) + '</div><div class="ncma">' + esc2(ar || '未知歌手') + (fee === 1 ? ' · 会员' : '') + '</div></div><span class="ncmadd">播放</span></div>';
    }
    l.innerHTML = h;
    var rows = l.querySelectorAll('.ncmi');
    for (var m = 0; m < rows.length; m++) {
      (function (r) { r.onclick = function () { playNcm(NCMB[+r.getAttribute('data-i')]); }; })(rows[m]);
    }
  }
  function ncmSearch() {
    var i = document.getElementById('munckw');
    var kw = i ? String(i.value || '').trim() : '';
    if (!kw) return;
    ncmTip('搜索中…');
    var np = ncmNative();
    var p;
    if (np) {
      p = np.search({ keywords: kw }).then(function (r) {
        var d = {};
        try { d = JSON.parse(r.json || '{}'); } catch (e0) { d = {}; }
        return d;
      });
    } else {
      p = ncGet('/search', { keywords: kw, limit: 30, type: 1 });
    }
    p.then(function (d) {
      renderNcm((d.result && d.result.songs) || []);
    }).catch(function (e) { ncmTip('搜索失败：' + (e && e.message ? e.message : e)); });
  }
  function playNcm(s) {
    if (!s) return;
    ncmTip('正在取播放地址…');
    var np = ncmNative();
    var ar = (s.ar && s.ar.length) ? s.ar.map(function (x) { return x.name; }).join(' / ') : ((s.artists || []).map(function (x) { return x.name; }).join(' / '));
    var pUrl;
    if (np) {
      pUrl = np.playUrl({ id: String(s.id) }).then(function (r) { return { url: r.url || '' }; });
    } else {
      pUrl = ncGet('/song/url/v1', { id: s.id, level: 'exhigh' }).then(function (d) {
        return { url: (d.data && d.data[0] && d.data[0].url) || '' };
      });
    }
    pUrl.then(function (o) {
      var u = o.url ? String(o.url).split('+').join('%2B') : '';
      if (!u || u.indexOf('/404') >= 0) throw new Error('这首没有免费音频（会员专属 / 无版权），换一首试试');
      var it = { name: s.name, artist: ar, url: u, nid: s.id };
      PL.push(it);
      var el = document.getElementById('muncm');
      if (el) el.classList.remove('on');
      var pLy;
      if (np) {
        pLy = np.lyric({ id: String(s.id) }).then(function (r) {
          var d = {};
          try { d = JSON.parse(r.json || '{}'); } catch (e0) { d = {}; }
          return d;
        });
      } else {
        pLy = ncGet('/lyric', { id: s.id });
      }
      pLy.then(function (l) {
        var t = (l && l.lrc && l.lrc.lyric) || '';
        if (t) { ST.lrc[it.name + '|' + it.artist] = t; trimLRC(); saveST(); }
        load(it, true);
      }).catch(function () { load(it, true); });
    }).catch(function (e) { ncmTip('播放失败：' + (e && e.message ? e.message : e)); });
  }
  function ncLogin() {
    askInput('网易云手机号').then(function (ph) {
      if (!ph) return;
      askInput('密码', '', true).then(function (pw) {
        if (!pw) return;
        ncGet('/login/cellphone', { phone: ph, password: pw }).then(function (d) {
          var ck = d.cookie || '';
          if (!ck) throw new Error((d && (d.message || d.msg)) || '登录失败');
          ST.ncmCookie = ck;
          saveST();
          syncNcm();
          alert('登录成功');
        }).catch(function (e) { alert('登录失败：' + (e && e.message ? e.message : e)); });
      });
    });
  }
  function bindNcm() {
    var x = document.getElementById('muncmx');
    if (x) x.onclick = function () { var e2 = document.getElementById('muncm'); if (e2) e2.classList.remove('on'); };
    var g = document.getElementById('muncgo');
    if (g) g.onclick = ncmSearch;
    var kw = document.getElementById('munckw');
    if (kw) kw.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); ncmSearch(); } });
    var os = document.getElementById('muncos');
    if (os) os.onclick = openNcm;
    var no = document.getElementById('muaskno');
    if (no) no.onclick = function () { askDone(false); };
    var ok = document.getElementById('muaskok');
    if (ok) ok.onclick = function () { askDone(true); };
    var ai = document.getElementById('muaski');
    if (ai) ai.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); askDone(true); } });
    var r1 = document.getElementById('mncurlrow');
    if (r1) r1.onclick = function () {
      if (ncmNative()) { alert('已内置直连音乐库，不需要服务地址。'); return; }
      askInput('网易云服务地址（https://…）', ST.ncmUrl || '').then(function (v) {
        if (v === null) return;
        ST.ncmUrl = v;
        saveST();
        syncNcm();
      });
    };
    var r2 = document.getElementById('mncloginrow');
    if (r2) r2.onclick = function () {
      if (ncmNative()) { alert('内置直连不需要登录：能播的歌会直接播，会员专享的会提示没有链接。'); return; }
      ncLogin();
    };
    var r3 = document.getElementById('mncsearchrow');
    if (r3) r3.onclick = function () { closeSheet(); openNcm(); };
    syncNcm();
  }
  /* ---------- 聊天气泡 ---------- */
  var BUB = { timer: 0, sig: { A: '', B: '' }, hide: { A: 0, B: 0 }, init: false };
  function bubEl(side) { return document.getElementById(side === 'A' ? 'mubA' : 'mubB'); }
  function escB(x) {
    return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function bubClean(raw) {
    var t = String(raw == null ? '' : raw).replace(/\r/g, '');
    var voice = '';
    var mv = t.match(/\[(?:\u7528\u6237\u53d1\u4e86\u8bed\u97f3|\u8bed\u97f3)[:\uff1a]\s*([\s\S]*?)\]/);
    if (mv) { voice = String(mv[1] || '').trim(); t = t.replace(mv[0], ''); }
    else { t = t.replace(/\[(?:\u7528\u6237\u53d1\u4e86\u8bed\u97f3|\u8bed\u97f3)\]/g, ''); }
    t = t.replace(/\[\u8868\u60c5[:\uff1a][\s\S]*?\]/g, '');
    t = t.replace(/\[[^\[\]\n]{1,40}\]/g, '');
    t = t.replace(/[ \t]+\n/g, '\n').trim();
    return { voice: voice, text: t };
  }
  var MIC_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-3px;margin-right:5px"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>';
  function bubHtml(raw) {
    var c = bubClean(raw);
    if (!c.voice && !c.text) return '';
    var h = '';
    if (c.voice) h += '<span class="vbub">' + MIC_SVG + escB(c.voice) + '</span>';
    if (c.text) h += (h ? '<br>' : '') + escB(c.text);
    return h;
  }
  function bubOpenCard(raw) {
    var old = document.getElementById('bubcardbg');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var html = bubHtml(raw);
    if (!html) return;
    var bg = document.createElement('div');
    bg.id = 'bubcardbg';
    bg.className = 'bubcard-bg';
    var card = document.createElement('div');
    card.className = 'bubcard';
    card.innerHTML = html;
    bg.appendChild(card);
    bg.onclick = function (ev) {
      if (ev.target !== bg) return;
      if (bg.parentNode) bg.parentNode.removeChild(bg);
    };
    document.body.appendChild(bg);
  }
  function bubCloseCard() {
    var old = document.getElementById('bubcardbg');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }
  function bubShow(side, text, pop) {
    var el = bubEl(side);
    if (!el) return;
    var html = bubHtml(text);
    if (!html) { el.classList.remove('on', 'full'); return; }
    el.innerHTML = html;
    el.setAttribute('data-raw', String(text == null ? '' : text));
    el.classList.remove('full');
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    if (pop) {
      var fp = document.querySelector('#mup .fp' + (side === 'A' ? 'A' : 'B'));
      if (fp) { fp.classList.remove('pop'); void fp.offsetWidth; fp.classList.add('pop'); }
    }
    if (BUB.hide[side]) clearTimeout(BUB.hide[side]);
    BUB.hide[side] = setTimeout(function () {
      var e2 = bubEl(side);
      if (e2) { e2.classList.remove('on', 'full'); }
    }, 6000);
  }
  function bubPoll() {
    var H = [];
    try {
      if (window.CHAT_API && CHAT_API.hist) H = CHAT_API.hist() || [];
    } catch (e) { H = []; }
    if (!H.length) return;
    var lu = null, la = null;
    for (var i = H.length - 1; i >= 0; i--) {
      var r = H[i].role;
      if (r === 'user' && !lu) lu = H[i];
      else if (r === 'assistant' && !la) la = H[i];
      if (lu && la) break;
    }
    function one(side, m) {
      if (!m) return;
      var sig = (m.t || 0) + '|' + (m.text || '').length;
      if (sig === BUB.sig[side]) return;
      BUB.sig[side] = sig;
      bubShow(side, m.text, BUB.init);
    }
    one('A', lu);
    one('B', la);
    BUB.init = true;
  }
  function bubStart() {
    BUB.init = false;
    if (BUB.timer) return;
    bubPoll();
    BUB.timer = setInterval(bubPoll, 1600);
  }
  function bubStop() {
    if (BUB.timer) { clearInterval(BUB.timer); BUB.timer = 0; }
  }
  function bindBub() {
    [['mubA', 'A'], ['mubB', 'B']].forEach(function (p) {
      var el = document.getElementById(p[0]);
      if (!el) return;
      el.onclick = function (ev) {
        ev.stopPropagation();
        var side = p[1];
        if (BUB.hide[side]) { clearTimeout(BUB.hide[side]); BUB.hide[side] = 0; }
        el.classList.add('on');
        bubOpenCard(el.getAttribute('data-raw') || el.textContent);
      };
    });
    var inp = document.getElementById('musay');
    var go = document.getElementById('musaygo');
    function send() {
      var t = inp ? String(inp.value || '').trim() : '';
      if (!t) return;
      if (!(window.CHAT_API && CHAT_API.send)) { alert('聊天接口还没准备好，先回聊天页说一句再回来。'); return; }
      inp.value = '';
      try { CHAT_API.send(t); } catch (e) { alert('发送失败：' + e); }
      setTimeout(bubPoll, 400);
      setTimeout(bubPoll, 1600);
      setTimeout(bubPoll, 4000);
    }
    if (go) go.onclick = send;
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); send(); }
      });
      inp.addEventListener('focus', function () {
        var up = document.getElementById('mup');
        if (up) { up.classList.add('kb'); up.scrollTop = 0; }
      });
      inp.addEventListener('blur', function () {
        var up2 = document.getElementById('mup');
        if (up2) up2.classList.remove('kb');
      });
    }
  }
  /* ---------- 头像校准 ---------- */
  var CAL = { side: 'A', tmpA: { x: 0, y: 0, s: 1, r: 0 }, tmpB: { x: 0, y: 0, s: 1, r: 0 }, ref: true, drag: null };
  function calDef() { return { x: 0, y: 0, s: 1, r: 0 }; }
  function calGet(side) {
    var c = (side === 'A' ? ST.calA : ST.calB) || {};
    return { x: +c.x || 0, y: +c.y || 0, s: (c.s === undefined || c.s === null) ? 1 : +c.s, r: +c.r || 0 };
  }
  function calTmp(side) { return side === 'A' ? CAL.tmpA : CAL.tmpB; }
  function fvStyle(c) {
    return 'translate(' + c.x.toFixed(2) + '%,' + c.y.toFixed(2) + '%) scale(' + c.s.toFixed(3) + ') rotate(' + c.r.toFixed(1) + 'deg)';
  }
  function setFv(id, c) {
    var el = document.getElementById(id);
    if (el) el.style.transform = fvStyle(c);
  }
  function calApplyAll() {
    setFv('mufvA', calGet('A'));
    setFv('mufvB', calGet('B'));
  }
  function calRenderTmp() {
    setFv('mucfvA', CAL.tmpA);
    setFv('mucfvB', CAL.tmpB);
  }
  function calSyncUI() {
    var s = document.getElementById('mucals'), r = document.getElementById('mucalr');
    var c = calTmp(CAL.side);
    if (s) s.value = String(Math.round(c.s * 100));
    if (r) r.value = String(Math.round(c.r));
    var tabs = document.querySelectorAll('#mucal .caltabs button[data-s]');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].className = (tabs[i].getAttribute('data-s') === CAL.side) ? 'on' : '';
    }
    var ra = document.getElementById('murefA'), rb = document.getElementById('murefB');
    if (ra) ra.className = 'ref refA' + (CAL.ref ? ' on' : '');
    if (rb) rb.className = 'ref refB' + (CAL.ref ? ' on' : '');
  }
  function openCal() {
    CAL.tmpA = calGet('A'); CAL.tmpB = calGet('B'); CAL.side = 'A';
    var a = document.getElementById('mucam'), b = document.getElementById('mucah');
    if (a) a.src = avMe();
    if (b) b.src = avHe();
    calRenderTmp();
    calSyncUI();
    var el = document.getElementById('mucal');
    if (el) el.classList.add('on');
  }
  function closeCal() {
    var el = document.getElementById('mucal');
    if (el) el.classList.remove('on');
  }
  function bindCal() {
    var row = document.getElementById('mucalrow');
    if (row) row.onclick = openCal;
    var tabs = document.querySelectorAll('#mucal .caltabs button[data-s]');
    for (var i = 0; i < tabs.length; i++) {
      (function (t) {
        t.onclick = function () { CAL.side = t.getAttribute('data-s'); calSyncUI(); };
      })(tabs[i]);
    }
    var rt = document.getElementById('mureft');
    if (rt) rt.onclick = function () { CAL.ref = !CAL.ref; calSyncUI(); };
    var sl = document.getElementById('mucals');
    if (sl) sl.oninput = function () {
      var c = calTmp(CAL.side);
      c.s = Math.max(0.4, Math.min(3, (+sl.value || 100) / 100));
      calRenderTmp();
    };
    var rl = document.getElementById('mucalr');
    if (rl) rl.oninput = function () {
      var c = calTmp(CAL.side);
      c.r = +rl.value || 0;
      calRenderTmp();
    };
    var no = document.getElementById('mucalno');
    if (no) no.onclick = closeCal;
    var rs = document.getElementById('mucalrs');
    if (rs) rs.onclick = function () {
      if (CAL.side === 'A') CAL.tmpA = calDef(); else CAL.tmpB = calDef();
      calRenderTmp(); calSyncUI();
    };
    var ok = document.getElementById('mucalok');
    if (ok) ok.onclick = function () {
      ST.calA = { x: +CAL.tmpA.x.toFixed(2), y: +CAL.tmpA.y.toFixed(2), s: +CAL.tmpA.s.toFixed(3), r: +CAL.tmpA.r.toFixed(1) };
      ST.calB = { x: +CAL.tmpB.x.toFixed(2), y: +CAL.tmpB.y.toFixed(2), s: +CAL.tmpB.s.toFixed(3), r: +CAL.tmpB.r.toFixed(1) };
      var okk = saveST();
      calApplyAll();
      closeCal();
      if (!okk) alert('校准已应用，但保存失败（本地存储满）。');
    };
    var wrap = document.getElementById('mucalw');
    if (!wrap) return;
    var pts = {};
    function localPt(e) {
      var r = wrap.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    }
    wrap.addEventListener('pointerdown', function (e) {
      var p = localPt(e);
      pts[e.pointerId] = p;
      try { wrap.setPointerCapture(e.pointerId); } catch (e1) {}
      CAL.drag = { last: p, pinch: null };
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      var p = localPt(e);
      var ids = Object.keys(pts);
      if (ids.length >= 2) {
        var other = pts[ids[0] === String(e.pointerId) ? ids[1] : ids[0]];
        var d0 = Math.hypot(pts[e.pointerId].x - other.x, pts[e.pointerId].y - other.y);
        var d1 = Math.hypot(p.x - other.x, p.y - other.y);
        if (d0 > 4) {
          var c = calTmp(CAL.side);
          c.s = Math.max(0.4, Math.min(3, c.s * (d1 / d0)));
          calRenderTmp();
          var sl = document.getElementById('mucals');
          if (sl) sl.value = String(Math.round(c.s * 100));
        }
        pts[e.pointerId] = p;
        return;
      }
      var prev = pts[e.pointerId];
      var dx = p.x - prev.x, dy = p.y - prev.y;
      var c2 = calTmp(CAL.side);
      c2.x += dx / Math.max(1, p.w) * 100;
      c2.y += dy / Math.max(1, p.h) * 100;
      calRenderTmp();
      pts[e.pointerId] = p;
    });
    function up(e) { delete pts[e.pointerId]; }
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('pointerleave', up);
  }
  /* ---------- 主循环 ---------- */
  function loop(ts) {
    var box = document.getElementById('mup');
    if (!box || box.className.indexOf('on') < 0) { raf = 0; lastT = 0; return; }
    raf = requestAnimationFrame(loop);
    var dt = lastT ? Math.min((ts - lastT) / 1000, 0.05) : 0.016;
    lastT = ts;
    if (!hasSong) return;
    if (EXTST.on) { if (EXTST.playing) { paintBar(); tickLRC(false); } }
    else if (!AU.paused) { paintBar(); tickLRC(false); }
    if (timerLeft > 0) {
      timerTick += dt;
      if (timerTick >= 1) {
        timerTick = 0;
        timerLeft -= 1;
        if (timerLeft <= 0) {
          timerLeft = 0;
          try { AU.pause(); } catch (e) {}
          close();
        }
      }
    }
  }

  /* ---------- 开关 ---------- */
  function open() {
    build();
    document.getElementById('mup').classList.add('on');
    var ia = document.getElementById('muam'), ib = document.getElementById('muah');
    if (ia) ia.src = avMe();
    if (ib) ib.src = avHe();
    calApplyAll();
    bubStart();
    if (ST.extOn && ncmNative()) { EXTST.on = true; extSyncUI(); extStart(); }
    if (ST.timer && !timerLeft) timerLeft = ST.timer * 60;
    setIcon();
    paintBar();
    renderList();
    if (!raf) { lastT = 0; raf = requestAnimationFrame(loop); }
  }
  function close() {
    var d = document.getElementById('mup');
    if (d) d.classList.remove('on');
    if (raf) { cancelAnimationFrame(raf); raf = 0; lastT = 0; }
    closeSheet();
    closeCal();
    bubStop();
    extStop();
  }

  window.MUSIC = { open: open, close: close, load: load };

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#mu')) open();
  });
})();
