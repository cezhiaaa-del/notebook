/* 记忆库 · 星座网络 v4
 * 颜色全部跟随主题：读 #app 上的 CSS 变量 + MEMORY_PALETTE
 * 夜间用 lighter 叠加发光；精灵缓存按主题隔离；切主题自动重建
 */
(function () {
  var CAP = (window.Capacitor && window.Capacitor.Plugins) || {};
  var FS = CAP.Filesystem;
  var PATH = "memory/memories.json";

  var BAK = "memory/memories.bak.json";
  var LIST = null, readyP = null, topic = "";
  var LAST_GOOD = "", lastVaultAt = 0;
  var DBGINFO = { raw: -1, err: "", bak: 0, loads: 0 };
  function dedupe(list) {
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o || typeof o !== "object") continue;
      var k = o.id || (o.title + "|" + o.body + "|" + o.owner + "|" + o.t);
      if (seen[k]) continue;
      seen[k] = 1;
      out.push(o);
    }
    return out;
  }
  /* 从任意字符串里捞出所有能解析的顶层数组，合并去重 */
  function extractArrs(str) {
    var s2 = String(str || "");
    var found = [];
    try {
      var j = JSON.parse(s2);
      if (Array.isArray(j)) return dedupe(j);
    } catch (e) { DBGINFO.err = String(e && e.message || e); }
    var depth = 0, inStr = false, esc = false, start = -1;
    for (var i = 0; i < s2.length; i++) {
      var ch = s2.charAt(i);
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === "\\") { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === "[") { if (depth === 0) start = i; depth++; continue; }
      if (ch === "]") {
        depth--;
        if (depth === 0 && start >= 0) {
          var seg = s2.slice(start, i + 1);
          try {
            var a = JSON.parse(seg);
            if (Array.isArray(a) && a.length) found = found.concat(a);
          } catch (e2) {}
          start = -1;
        }
        if (depth < 0) depth = 0;
      }
    }
    /* 整体截断（Unexpected end of JSON input）：从最后一个完整对象处切断再补 ] */
    var cut = s2.lastIndexOf("}");
    while (cut > 0) {
      try {
        var a2 = JSON.parse(s2.slice(0, cut + 1) + "]");
        if (Array.isArray(a2) && a2.length) { found = found.concat(a2); }
        break;
      } catch (e3) {
        cut = s2.lastIndexOf("}", cut - 1);
      }
    }
    return dedupe(found);
  }
  function parseArr(s) { return extractArrs(s); }

  function uid() { return "m" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36); }

  function rd(path) {
    path = path || PATH;
    if (FS) return FS.readFile({ path: path, directory: "DATA", encoding: "utf8" })
      .then(function (r) { return r.data; }, function () { return null; });
    try { return Promise.resolve(localStorage.getItem(path)); } catch (e) { return Promise.resolve(null); }
  }
  function wr(s) {
    if (FS) return FS.writeFile({ path: PATH, data: s, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(PATH, s); } catch (e) {} return Promise.resolve();
  }
  function wrBak(s) {
    if (FS) return FS.writeFile({ path: BAK, data: s, directory: "DATA", encoding: "utf8", recursive: true }).catch(function () {});
    try { localStorage.setItem(BAK, s); } catch (e) {} return Promise.resolve();
  }
  function norm(o) {
    var it = {
      id: o.id || uid(),
      title: String(o.title || "").slice(0, 24),
      body: String(o.body || "").slice(0, 400),
      owner: (o.owner === "ash" || o.owner === "shared") ? o.owner : "user",
      score: Math.max(1, Math.min(5, +o.score || 3)),
      hits: Math.max(0, +o.hits || 0),
      created: +o.created || Date.now(),
      source: o.source === "call" ? "call" : "chat",
      pinned: !!o.pinned,
      evidence: String(o.evidence || "").slice(0, 140)
    };
    /* v3 新增字段：有才写，缺省不落盘 */
    if (o.kind === "core" || o.kind === "episode") it.kind = o.kind;
    if (Array.isArray(o.tags) && o.tags.length) {
      it.tags = o.tags.filter(function (x) { return typeof x === "string" && x; }).slice(0, 6);
      if (!it.tags.length) delete it.tags;
    }
    if (Array.isArray(o.links) && o.links.length) {
      it.links = o.links.filter(function (x) { return typeof x === "string" && x; }).slice(0, 20);
      if (!it.links.length) delete it.links;
    }
    if (Array.isArray(o.evidenceList) && o.evidenceList.length) it.evidenceList = o.evidenceList.slice(0, 10);
    if (+o.recallCount > 0) it.recallCount = Math.max(0, +o.recallCount);
    if (+o.lastUsed > 0) it.lastUsed = +o.lastUsed;
    if (o.edited) it.edited = true;
    if (+o.editedAt > 0) it.editedAt = +o.editedAt;
    if (Array.isArray(o.revs) && o.revs.length) it.revs = o.revs.slice(-5);
    if (Array.isArray(o.src) && o.src.length) it.src = o.src.filter(function (x) { return typeof x === "string" && x; }).slice(0, 12);
    if (o.needFill) it.needFill = true;
    if (o.status === "superseded") it.status = "superseded";
    if (o.mood) it.mood = String(o.mood).slice(0, 12);
    if (o.date) it.date = String(o.date).slice(0, 10);
    return it;
  }
  /* ---- v3 读入口：只补默认值，返回新对象，绝不写回 ---- */
  function readMem(m) {
    if (!m) return null;
    var o = {};
    for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) o[k] = m[k];
    var sc = +o.score;
    o.score = (sc >= 1 && sc <= 5) ? sc : 3;
    o.kind = (o.kind === "core" || o.kind === "episode") ? o.kind : "fact";
    o.tags = Array.isArray(o.tags) ? o.tags.filter(function (x) { return typeof x === "string" && x; }) : [];
    o.links = Array.isArray(o.links) ? o.links.filter(function (x) { return typeof x === "string" && x; }) : [];
    o.evidenceList = Array.isArray(o.evidenceList) ? o.evidenceList : [];
    o.recallCount = Math.max(0, +o.recallCount || 0);
    o.lastUsed = +o.lastUsed || +o.created || 0;
    o.owner = (o.owner === "ash" || o.owner === "shared") ? o.owner : "user";
    o.hits = Math.max(0, +o.hits || 0);
    o.pinned = !!o.pinned;
    o.created = +o.created || 0;
    o.title = String(o.title || "");
    o.body = String(o.body || "");
    o.evidence = String(o.evidence || "");
    o.source = o.source === "call" ? "call" : "chat";
    return o;
  }
  function readAll() { return (LIST || []).map(readMem); }

  var LOADED = false, PERSISTED = 0, WQ = Promise.resolve();
  function load(force) {
    if (readyP && !force) return readyP;
    DBGINFO.loads++;
    readyP = rd().then(function (s) {
      if (s == null) return rd();                       /* 读失败 → 再试一次 */
      return s;
    }).then(function (s) {
      DBGINFO.raw = (s == null ? -1 : String(s).length);
      var arr = parseArr(s);
      return rd(BAK).then(function (bs) {
        var ba = parseArr(bs);
        DBGINFO.bak = ba.length;
        if (ba.length) {
          arr = dedupe(arr.concat(ba));
          DBGINFO.err = (DBGINFO.err ? DBGINFO.err + " | " : "") + "已合并备份 " + ba.length + " 条";
        }
        LIST = arr.map(norm);
        PERSISTED = LIST.length;
        if (!LIST.length) return LIST;
        var snap = JSON.stringify(arr);
        try {
          if (FS) FS.writeFile({ path: "Lunelay-memories-latest.json", data: snap, directory: "DOCUMENTS", encoding: "utf8" }).catch(function () {});
        } catch (e) {}
        var needFix = (!!DBGINFO.err) || ba.length > 0;
        if (needFix) {
          /* 文件是坏的/合并过备份 → 立刻把修好的写回，并留一份备份 */
          WQ = WQ.then(function () { return wrBak(snap); }).catch(function () {});
          WQ = WQ.then(function () { return wr(snap); }).catch(function () {});
        } else if (!ba.length) {
          /* 文件是好的但还没有备份 → 补一份 */
          WQ = WQ.then(function () { return wrBak(snap); }).catch(function () {});
        }
        return restoreFromDocs(arr).then(function (x) {
          dailyBackup(x || LIST);
          return x || LIST;
        });
      });
    }).then(function (l) {
      LOADED = true;
      try { LAST_GOOD = JSON.stringify(l || LIST || []); vaultSnapshot(LAST_GOOD); } catch (e) {}
      return l;
    }).catch(function (e) {
      DBGINFO.err = String(e && e.message || e);
      if (LIST == null) LIST = [];
      LOADED = true;
      return LIST;
    });
    return readyP;
  }
  function save(force) {
    if (!LOADED || LIST == null) return Promise.resolve();      /* 数据没读出来前绝不写 */
    /* 不保存没填内容的“新的记忆”占位条 */
    LIST = (LIST || []).filter(function (x) { return !(x && x.title === "新的记忆" && !((x.body || "").trim()) && x._draft); });
    var s = JSON.stringify(LIST);
    /* 保护：从有数据变成空，除非显式 force，否则不落盘 */
    if (!force && LIST.length === 0 && PERSISTED > 0) {
      DBGINFO.err = "拦截了一次清空写入";
      return Promise.resolve();
    }
    var snap = s;
    var prevSnap = LAST_GOOD;
    /* 串行写：先写上一版备份，再写当前文件，避免当前文件写到一半时两份一起坏 */
    WQ = WQ.then(function () {
      var p = prevSnap ? wrBak(prevSnap).catch(function () {}) : Promise.resolve();
      return p.then(function () { return wr(snap); });
    }).then(function () {
      PERSISTED = LIST.length;
      LAST_GOOD = snap;
      vaultSnapshot(snap);
    }).catch(function () {});
    return WQ;
  }
  /* 记忆保险箱：Documents/记忆库备份/ 下按时间留多份独立快照，最多 30 份 */
  function vaultSnapshot(snap) {
    if (!FS || !snap || snap.length < 2) return;
    var now = Date.now();
    if (lastVaultAt && now - lastVaultAt < 6 * 3600 * 1000) return;
    lastVaultAt = now;
    var d = new Date();
    function z(n) { return (n < 10 ? "0" : "") + n; }
    var name = "Lunelay-memories-" + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "-" + z(d.getHours()) + z(d.getMinutes()) + ".json";
    var dir = "记忆库备份";
    try {
      FS.writeFile({ path: dir + "/" + name, data: snap, directory: "DOCUMENTS", encoding: "utf8", recursive: true }).catch(function () {});
    } catch (e) {}
    setTimeout(function () {
      try {
        FS.readdir({ path: dir, directory: "DOCUMENTS" }).then(function (r) {
          var fl = (r && r.files) || [];
          var names = fl.map(function (f) { return (typeof f === "string") ? f : f.name; })
            .filter(function (n) { return /^Lunelay-memories-\d{8}-\d{4}\.json$/.test(n); }).sort();
          while (names.length > 30) {
            var old = names.shift();
            FS.deleteFile({ path: dir + "/" + old, directory: "DOCUMENTS" }).catch(function () {});
          }
        }).catch(function () {});
      } catch (e) {}
    }, 5000);
  }

  function grams(s) {
    s = String(s || "").replace(/[\s\p{P}]/gu, "");
    var g = {}, i;
    for (i = 0; i < s.length - 1; i++) g[s.substr(i, 2)] = 1;
    if (s.length === 1) g[s] = 1;
    return g;
  }
  function sim(a, b) {
    var ga = grams(a), gb = grams(b), ka = Object.keys(ga), kb = Object.keys(gb);
    if (!ka.length || !kb.length) return 0;
    var hit = 0, i;
    for (i = 0; i < ka.length; i++) if (gb[ka[i]]) hit++;
    var dice = 2 * hit / (ka.length + kb.length);
    var sa = String(a).replace(/\s/g, ""), sb = String(b).replace(/\s/g, "");
    var cont = (sa.indexOf(sb) >= 0 || sb.indexOf(sa) >= 0) ? 0.92 : 0;
    return Math.max(dice, cont);
  }
  var STOPC = {};
  "的了吗呢吧啊呀哦嗯是了很都就也还又和跟在被把一".split("").forEach(function (c) { STOPC[c] = 1; });
  function simMem(a, b) {
    function clean(t) {
      return String(t || "").replace(/[\s\p{P}]/gu, "").split("").filter(function (c) { return !STOPC[c]; });
    }
    var x = clean(a), y = clean(b);
    if (!x.length || !y.length) return 0;
    var sx = {}, sy = {};
    x.forEach(function (c) { sx[c] = 1; });
    y.forEach(function (c) { sy[c] = 1; });
    var kx = Object.keys(sx), ky = Object.keys(sy), hit = 0;
    kx.forEach(function (c) { if (sy[c]) hit++; });
    return 2 * hit / (kx.length + ky.length);
  }

  function add(item) {
    var it = norm(item), res = { added: false, merged: false };
    for (var i = 0; i < LIST.length; i++) {
      var old = LIST[i];
      if (old.status === "superseded") continue;
      if (simMem(old.title + old.body, it.title + it.body) >= 0.72) {
        old.hits += 1;
        if (it.body.length > old.body.length) {
          old.revs = (old.revs || []).concat([{ t: Date.now(), title: old.title, body: old.body }]).slice(-5);
          old.edited = true;
          old.editedAt = Date.now();
          old.body = it.body;
          old.title = it.title;
        }
        if (it.src && it.src.length) {
          var us = {};
          (old.src || []).concat(it.src).forEach(function (x) { if (x) us[x] = 1; });
          old.src = Object.keys(us).slice(0, 12);
        }
        if (it.score > old.score) old.score = it.score;
        if (it.pinned) old.pinned = true;
        if (it.evidence && !old.evidence) old.evidence = it.evidence;
        if (it.tags && it.tags.length) {
          var uni = {};
          (old.tags || []).concat(it.tags).forEach(function (t) { if (t) uni[t] = 1; });
          old.tags = Object.keys(uni).slice(0, 6);
        }
        if (it.links && it.links.length) {
          var ul = {};
          (old.links || []).concat(it.links).forEach(function (x) { if (x && x !== old.id) ul[x] = 1; });
          old.links = Object.keys(ul).slice(0, 20);
        }
        if (it.kind === "episode" && !old.kind) old.kind = "episode";
        if (it.mood && !old.mood) old.mood = it.mood;
        if (it.date && !old.date) old.date = it.date;
        res.merged = true; res.item = old;
        return res;
      }
    }
    it.created = Date.now();
    LIST.push(it);
    GC = null;
    res.added = true; res.item = it;
    return res;
  }
  function update(id, patch) {
    for (var i = 0; i < LIST.length; i++) {
      if (LIST[i].id === id) {
        var o = LIST[i];
        var _nt = patch.title != null ? String(patch.title).slice(0, 24) : o.title;
        var _nb = patch.body != null ? String(patch.body).slice(0, 400) : o.body;
        if (_nt !== o.title || _nb !== o.body) {
          o.revs = (o.revs || []).concat([{ t: Date.now(), title: o.title, body: o.body }]).slice(-5);
          o.edited = true;
          o.editedAt = Date.now();
        }
        if (patch.title != null) o.title = String(patch.title).slice(0, 24);
        if (patch.body != null) o.body = String(patch.body).slice(0, 400);
        if (patch.owner) o.owner = patch.owner;
        if (patch.score) o.score = Math.max(1, Math.min(5, +patch.score));
        if (patch.pinned != null) o.pinned = !!patch.pinned;
        if (patch.source) o.source = patch.source;
        return o;
      }
    }
    return null;
  }
  function remove(id) { LIST = LIST.filter(function (m) { return m.id !== id; }); }
  function togglePin(id) { var o = update(id, {}); if (o) o.pinned = !o.pinned; return o; }

  function dice(ga, gb) {
    var ka = Object.keys(ga || {}), kb = Object.keys(gb || {});
    if (!ka.length || !kb.length) return 0;
    var hit = 0;
    for (var i = 0; i < ka.length; i++) if (gb[ka[i]]) hit++;
    return 2 * hit / (ka.length + kb.length);
  }
  var GC = null;
  function gcache() {
    if (GC && GC.__n === (LIST || []).length) return GC;
    var g = { __n: (LIST || []).length };
    (LIST || []).forEach(function (m) {
      g[m.id] = grams(String(m.title || "") + String(m.body || ""));
    });
    GC = g;
    return GC;
  }
  function related(text, n) {
    var t = String(text || "");
    if (!t) return [];
    var gt = grams(t), gc = gcache();
    var scored = LIST.map(function (m) {
      var gb = gc[m.id] || grams(m.title + m.body);
      return { m: m, s: dice(gt, gb) + (m.hits * 0.02) + (m.pinned ? 0.15 : 0) };
    }).filter(function (o) { return o.s > 0.08; }).sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, n).map(function (o) { return o.m; });
  }
  /* 预加载：启动时把索引和 2-gram 缓存算好，第一条消息不再等 */
  function warm() {
    loadCfg();

    return load().then(function () {
      gcache();
      setTimeout(function () { try { bgRun(); } catch (e) {} }, 6000);
      return true;
    }, function () { return false; });
  }
  /* ================= C 步：核心常驻 + 线索命中（联想留 D 步） ================= */
  var CORE_CAP = 8, INJ_CORE = 3, INJ_CLUE = 6, SOFT_MIN = 5;
  function sameDay(a, b) {
    var x = new Date(+a || 0), y = new Date(+b || 0);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function halfDays(m) {
    if (m.kind === "core") return 0;
    var s = +m.score || 3;
    if (s >= 5) return 0;
    if (s === 4) return 180;
    if (s === 3) return 60;
    if (s === 2) return 21;
    return 7;
  }
  function recencyOf(m, now) {
    var h = halfDays(m);
    if (!h) return 1;
    var lu = +m.lastUsed || +m.created || now;
    var days = Math.max(0, (now - lu) / 86400000);
    return Math.pow(0.5, days / h);
  }
  function stripClue(t) {
    return String(t || "").replace(/[\s\p{P}]/gu, "").replace(/[的了吗呢吧啊呀哦嗯很都就也还又和跟在被把一]/g, "");
  }
  function clueOf(text) {
    var raw = stripClue(text), g = {}, i;
    for (i = 0; i < raw.length - 1; i++) g[raw.substr(i, 2)] = 1;
    if (raw.length === 1) g[raw] = 1;
    return { raw: raw, g: g, n: Object.keys(g).length };
  }
  function relOf(m, clue) {
    var tags = Array.isArray(m.tags) ? m.tags : [];
    var tagHit = 0;
    if (tags.length) {
      var hitT = 0;
      tags.forEach(function (t) { if (clue.raw && clue.raw.indexOf(String(t)) >= 0) hitT++; });
      tagHit = Math.min(1, hitT / Math.max(1, Math.min(3, tags.length)));
    }
    var gb = gcache()[m.id] || grams(String(m.title || "") + String(m.body || ""));
    var hit2 = 0;
    for (var k in clue.g) if (gb[k]) hit2++;
    var gramHit = clue.n ? hit2 / clue.n : 0;
    return Math.min(1, 0.7 * tagHit + 0.3 * gramHit);
  }
  var LASTPICK = [];
  function promptBlock(text, names) {
    if (!LIST || !LIST.length) return "";
    var now = Date.now();
    var act = LIST.filter(function (m) { return m.status !== "superseded"; });
    var pick = [], seen = {};
    /* 1) 核心常驻 ≤3：score 高的优先，同分按 lastUsed 最早的轮换 */
    act.filter(function (m) { return m.kind === "core"; }).sort(function (a, b) {
      var d = (+b.score || 0) - (+a.score || 0);
      if (d) return d;
      return (+a.lastUsed || +a.created || 0) - (+b.lastUsed || +b.created || 0);
    }).slice(0, INJ_CORE).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = 1; pick.push(m); } });
    /* 2) 线索命中 ≤6 */
    var clue = clueOf(text || topic);
    var scored = [];
    var DORM_HIT = 0.6;
    act.forEach(function (m) {
      if (seen[m.id]) return;
      var rel = relOf(m, clue);
      if (!(rel > 0)) return;
      if (!m.body && (+m.score || 3) <= 3 && !m.pinned) return;
      /* 淡忘条目不参与常规召回；但被当前话题强命中时自动回到 active */
      if (isDormant(m) && rel < DORM_HIT) return;
      var rc = (+m.recallCount || 0);
      var rank = 0.50 * rel + 0.25 * ((+m.score || 3) / 5) + 0.15 * recencyOf(m, now)
        + 0.10 * Math.min(1, Math.log(1 + rc) / Math.log(11));
      scored.push({ m: m, rank: rank });
    });
    scored.sort(function (a, b) { return b.rank - a.rank; });
    scored.slice(0, INJ_CLUE).forEach(function (o) { if (!seen[o.m.id]) { seen[o.m.id] = 1; pick.push(o.m); } });
    /* 3) 兜底：不足 5 条时用近 30 天 score 最高的补，按 id 去重 */
    if (pick.length < SOFT_MIN) {
      var lim = now - 30 * 86400000;
      var add = function (x) { if (pick.length < SOFT_MIN && !seen[x.id]) { seen[x.id] = 1; pick.push(x); } };
      act.filter(function (x) { return !isDormant(x) && ((+x.created >= lim) || x.pinned); })
        .sort(function (a, b) { return ((b.score || 0) * 2 + (b.hits || 0)) - ((a.score || 0) * 2 + (a.hits || 0)); })
        .forEach(add);
      if (pick.length < SOFT_MIN) {
        act.slice().filter(function (x) { return !isDormant(x); })
          .sort(function (a, b) { return ((b.score || 0) * 2 + (b.hits || 0)) - ((a.score || 0) * 2 + (a.hits || 0)); }).forEach(add);
      }
    }
    if (!pick.length) return "";
    /* 空间不足：先截易变层，再截重要层；固定层（核心/置顶）永不截 */
    var BUDGET = 1500;
    var tchars = function () {
      return pick.reduce(function (a, m) { return a + String(m.title || "").length + String(m.body || "").length + 4; }, 0);
    };
    if (tchars() > BUDGET) {
      ["var", "imp"].forEach(function (lv) {
        if (tchars() <= BUDGET) return;
        pick = pick.filter(function (m) {
          if (tchars() <= BUDGET) return true;
          return layerOf(m) !== lv;
        });
      });
    }
    LASTPICK = pick.map(function (m) { return m.id; });
    var names = names || {};
    var nmMe = String(names.me || "\u6211");
    var g = { user: [], ash: [], shared: [] };
    function lineOf(m) {
      var bd = String(m.body || "");
      if (bd && m.title && bd.indexOf(m.title) === 0) return "- " + bd;
      return "- " + (m.title || "") + (bd ? "\uff1a" + bd : "");
    }
    pick.forEach(function (m) {
      var o = (m.owner === "ash" || m.owner === "shared") ? m.owner : "user";
      g[o].push(lineOf(m));
    });
    /* 助手 自己的记忆：独立名额 */
    try {
      var aLim = Math.min(3, (+MEMCFG.injectCount) || 2);
      var ashPick = act.filter(function (m) {
        if (!m || m.owner !== "ash" || seen[m.id] || m.status === "superseded") return false;
        if (m.pinned) return true;
        if (!m.body && (+m.score || 3) <= 3) return false;
        return relOf(m, clue) > 0.18;
      }).sort(function (x, y) {
        var d = (+y.score || 0) - (+x.score || 0);
        if (d) return d;
        return (+y.created || 0) - (+x.created || 0);
      }).slice(0, aLim);
      ashPick.forEach(function (m) {
        seen[m.id] = 1;
        LASTPICK.push(m.id);
        g.ash.push(lineOf(m));
      });
    } catch (e) {}

    var out = "\n\n【记忆】以下是你心里记着的事，不要照搬复述，自然地在对话里体现出来。";
    if (g.user.length) out += "\n\n【关于" + nmMe + "（她）】\n" + g.user.join("\n");
    if (g.ash.length) out += "\n\n【关于你自己】\n" + g.ash.join("\n");
    if (g.shared.length) out += "\n\n【你们之间】\n" + g.shared.join("\n");
    if (!g.user.length && !g.ash.length && !g.shared.length) return "";
    return out;
  }

  /* ---------- 身份记忆迁移：先预览，用户确认后才批量执行 ---------- */
  function normOwner(o) {
    var v = String(o == null ? "" : o).trim().toLowerCase();
    if (v === "ash" || v === "助手") return "ash";
    if (v === "shared" || v === "共同" || v === "两人") return "shared";
    return "user";
  }
  function fixIdentText(t) {
    var x = String(t || "");
    x = x.replace(/助手\s*是\s*(用户|她)\s*的?\s*(名字|账号名|账号|昵称|用户名)/g, "助手是我的名字");
    x = x.replace(/助手\s*的?\s*(名字|账号)\s*是\s*(用户|她)\s*的?/g, "助手是我的名字");
    x = x.replace(/(用户|她)\s*的?\s*(名字|账号|昵称|用户名)\s*(叫|是)\s*神/g, "用户的昵称是神");
    x = x.replace(/用户\s*叫\s*神\s*[，,]?\s*是\s*名字/g, "用户的昵称是神");
    x = x.replace(/神\s*是\s*用户\s*的?\s*名字/g, "神是用户的昵称");
    return x;
  }
  function identDiff() {
    var act = LIST || [];
    var changes = [];
    act.forEach(function (m) {
      if (!m || m.status === "superseded") return;
      var why = [];
      var no = normOwner(m.owner);
      if ((m.owner || "") !== no) why.push("owner " + (m.owner || "空") + " → " + no);
      var nt = fixIdentText(m.title);
      var nb = fixIdentText(m.body);
      if (nt !== String(m.title || "")) why.push("标题改正");
      if (nb !== String(m.body || "")) why.push("内容改正");
      if (!why.length) return;
      changes.push({ id: m.id, m: m, owner: no, title: nt, body: nb, why: why.join("；"), t: m.title || m.body || "" });
    });
    return changes;
  }
  function identPlan() {
    var ch = identDiff();
    return {
      count: ch.length,
      examples: ch.slice(0, 8).map(function (c) { return { title: String(c.t).slice(0, 40), why: c.why }; })
    };
  }
  function ensureCore(names) {
    var n0 = coreCount();
    if (n0 > 0) return { ok: false, n: n0, added: 0, msg: "\u5df2\u6709 " + n0 + " \u6761\u6838\u5fc3\u8bb0\u5fc6" };
    var nm = names || namesFull();
    var nmMe = (nm && nm.me) || "\u51b7\u9b5a";
    var nmHe = (nm && nm.he) || "\u8fdf\u8ff0";
    var nmEn = (nm && nm.en) || "助手";
    var nmNk = (nm && nm.nick) || "";
    var cores = [
      { title: "固定身份", body: "用户的名字是" + nmMe + (nmNk ? "，昵称是" + nmNk : "") + "；你是" + nmHe + "，英文名 " + nmEn + "。", owner: "user", kind: "core", score: 5, pinned: true },
      { title: "助手就是 助手", body: nmHe + "和" + nmEn + "是同一个人，指的都是我自己。", owner: "ash", kind: "core", score: 5, pinned: true },
      { title: "我和她的关系", body: "我和" + nmMe + "是彼此熟悉、亲近的两个人。", owner: "shared", kind: "core", score: 5, pinned: true }
    ];
    var added = 0;
    cores.forEach(function (c) { add(c); added++; });
    try { save(); } catch (e) {}
    return { ok: true, added: added, n: coreCount() };
  }
  function identApply(names) {
    var ch = identDiff();
    if (ch.length) {
      try { localStorage.setItem("nb.memBackupIdent", JSON.stringify(LIST || [])); } catch (e) {}
      try { localStorage.setItem("nb.memBackupIdentAt", String(Date.now())); } catch (e) {}
      ch.forEach(function (c) {
        c.m.owner = c.owner;
        c.m.title = c.title;
        c.m.body = c.body;
      });
    }
    var coreAdded = 0;
    try {
      if (coreCount() === 0) {
        var _cr = ensureCore(names);
        coreAdded = _cr.added || 0;
      }
    } catch (e) {}
    try { save(); } catch (e) {}
    return { done: ch.length, coreAdded: coreAdded };
  }

  /* 真正发出请求时才记一次“被召回”（同一天最多 +1） */
  var lastSaveAt = 0, saveTimer = null;
  function scheduleSave() {
    var now = Date.now(), wait = 30000 - (now - lastSaveAt);
    if (wait <= 0) { lastSaveAt = now; save(); return; }
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = null; lastSaveAt = Date.now(); save(); }, wait);
  }
  function markPicked() {
    var ids = LASTPICK || [];
    LASTPICK = [];
    if (!ids.length) return 0;
    var now = Date.now(), n = 0;
    ids.forEach(function (id) {
      for (var i = 0; i < (LIST || []).length; i++) {
        if (LIST[i].id !== id) continue;
        var m = LIST[i], lu = +m.lastUsed || +m.created || now;
        if (!sameDay(lu, now)) m.recallCount = (+m.recallCount || 0) + 1;
        m.lastUsed = now;
        n++;
        break;
      }
    });
    if (n) scheduleSave();
    return n;
  }
  function isDormant(m) {
    if (!m) return false;
    var h = halfDays(m);
    if (!h) return false;
    return recencyOf(m, Date.now()) < 0.05 && (+m.recallCount || 0) < 2 && (+m.score || 3) <= 3 && !m.pinned;
  }
  function wake(id) {
    var o = findById(id);
    if (!o) return false;
    o.lastUsed = Date.now();
    o.recallCount = (+o.recallCount || 0) + 1;
    GC = null;
    save();
    return true;
  }
  /* 一次性从 Documents/Lunelay-restore.json 恢复（用户手动放入的备份） */
  function restoreFromDocs(cur) {
    /* 先读随包内置的 restore.json（一定读得到），读不到再试公共 Documents */
    function getText() {
      if (window.fetch) {
        return fetch("restore.json?t=" + Date.now()).then(function (r) { return r.text(); }).catch(function () { return null; });
      }
      return Promise.resolve(null);
    }
    var gateP = FS ? FS.readFile({ path: "memory/restore.done", directory: "DATA", encoding: "utf8" }).then(function () { return true; }).catch(function () { return false; }) : Promise.resolve(false);
    return gateP.then(function (used) {
      if (used) { DBGINFO.rst = "已恢复过"; return null; }
      return getText().then(function (t1) {
      if (t1) return { data: t1 };
      if (!FS) return null;
      return FS.readFile({ path: "Lunelay-restore.json", directory: "DOCUMENTS", encoding: "utf8" }).catch(function () { return null; });
      });
    }).then(function (x) {
      if (!x) { DBGINFO.rst = "无文件"; return null; }
      var bak = parseArr((x && x.data) || "");
      if (!bak.length) return null;
      var ash = bak.filter(function (o) { return o && o.owner === "ash"; }).length;
      var core = bak.filter(function (o) { return o && o.kind === "core"; }).length;
      DBGINFO.rst = "读到 " + bak.length + " 条 · ash " + ash + " · core " + core;
      if (!ash && !core) { DBGINFO.rst += "（不像真库，未动）"; return null; }
      /* 合并：以备份为主，当前文件里备份没有的条目补进去 */
      var out = bak.slice();
      (cur || []).forEach(function (o) {
        if (!o) return;
        for (var i = 0; i < out.length; i++) {
          if (out[i].id && o.id && out[i].id === o.id) return;
          if (simMem((out[i].title || "") + (out[i].body || ""), (o.title || "") + (o.body || "")) >= 0.72) return;
        }
        out.push(o);
      });
      LIST = out.map(norm);
      PERSISTED = LIST.length;
      var snap = JSON.stringify(out);
      WQ = WQ.then(function () { return wrBak(snap); }).catch(function () {});
      WQ = WQ.then(function () { return wr(snap); }).catch(function () {});
      DBGINFO.rst += " · 已恢复 " + LIST.length + " 条";
      /* 记一个标记到 DATA，下次不再重复覆盖 */
      try { wrMark(); } catch (e) {}
      return LIST;
    }).catch(function () { return null; });
  }
  /* 一次性扫描 App 私有目录：导出文件清单，并把疑似记忆副本的内容导出 */
  function scanData() {
    if (!FS) return;
    var rows = [], pending = 0, done = false;
    function dump() {
      try {
        FS.writeFile({ path: "Lunelay-files.json", data: JSON.stringify(rows), directory: "DOCUMENTS", encoding: "utf8" }).catch(function () {});
      } catch (e) {}
      ["memory/pending.json", "memory/meta.json", "memory/rejected.json"].forEach(function (f2) {
        try {
          FS.readFile({ path: f2, directory: "DATA", encoding: "utf8" }).then(function (x) {
            FS.writeFile({ path: "Lunelay-" + f2.replace(/[^A-Za-z0-9]+/g, "_") + ".txt", data: (x && x.data) || "", directory: "DOCUMENTS", encoding: "utf8" }).catch(function () {});
          }).catch(function () {});
        } catch (e) {}
      });
      rows.forEach(function (r) {
        if (/memor/i.test(r.path) && r.path.indexOf("memories.json") < 0 && r.size > 40 && r.size < 3000000) {
          try {
            FS.readFile({ path: r.path, directory: "DATA", encoding: "utf8" }).then(function (x) {
              FS.writeFile({
                path: "Lunelay-copy-" + r.path.replace(/[^A-Za-z0-9]+/g, "_") + ".txt",
                data: (x && x.data) || "",
                directory: "DOCUMENTS", encoding: "utf8"
              }).catch(function () {});
            }).catch(function () {});
          } catch (e) {}
        }
      });
    }
    function walk(dir, depth) {
      pending++;
      FS.readdir({ path: dir, directory: "DATA" }).then(function (r) {
        var fl = (r && r.files) || [];
        return Promise.all(fl.map(function (f) {
          var name = (typeof f === "string") ? f : f.name;
          var isDir = (typeof f === "object" && f.type === "directory");
          var rel = dir ? dir + "/" + name : name;
          if (isDir) { return depth < 4 ? walk(rel, depth + 1) : null; }
          return FS.stat({ path: rel, directory: "DATA" }).then(function (st) {
            rows.push({ path: rel, size: (st && st.size) || 0 });
          }).catch(function () { rows.push({ path: rel, size: -1 }); });
        }));
      }).catch(function () {}).then(function () {
        pending--;
        if (pending === 0 && !done) { done = true; dump(); }
      });
    }
    walk("", 0);
  }
  /* 每天自动往 Documents 写一份带日期的备份，只保留最近 7 份 */
  var BAK_EVERY = 24 * 3600 * 1000;
  var lastBakDay = 0;
  function dailyBackup(list) {
    if (!FS || !list || !list.length) return;
    var d = new Date();
    var day = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    if (lastBakDay === day) return;
    lastBakDay = day;
    var name = "Lunelay-backup-" + day + ".json";
    try {
      FS.writeFile({ path: name, data: JSON.stringify(list), directory: "DOCUMENTS", encoding: "utf8" }).catch(function () {});
    } catch (e) {}
    setTimeout(function () {
      try {
        FS.readdir({ path: "", directory: "DOCUMENTS" }).then(function (r) {
          var fl = (r && r.files) || [];
          var names = fl.map(function (f) { return (typeof f === "string") ? f : f.name; })
            .filter(function (n) { return /^Lunelay-backup-\d{4}-\d{2}-\d{2}\.json$/.test(n); })
            .sort();
          while (names.length > 7) {
            var old = names.shift();
            FS.deleteFile({ path: old, directory: "DOCUMENTS" }).catch(function () {});
          }
        }).catch(function () {});
      } catch (e) {}
    }, 4000);
  }
  function wrMark() {
    if (!FS) return;
    FS.writeFile({ path: "memory/restore.done", data: String(Date.now()), directory: "DATA", encoding: "utf8", recursive: true }).catch(function () {});
  }
  function ownStat() {
    var a = 0, b = 0, c = 0;
    (LIST || []).forEach(function (m) {
      if (m.owner === "ash") b++; else if (m.owner === "shared") c++; else a++;
    });
    return "（我 " + a + " / TA " + b + " / 共 " + c + "）";
  }
  function coreCount() {
    return (LIST || []).filter(function (m) { return m && m.kind === "core" && m.status !== "superseded"; }).length;
  }
  /* ===== 记忆三层：固定 / 重要 / 易变 ===== */
  function layerOf(m) {
    if (!m) return "var";
    if (m.kind === "core" || m.pinned) return "solid";
    if ((+m.score || 3) >= 4 || m.kind === "episode") return "imp";
    return "var";
  }
  var LAYER_TXT = { solid: "固定", imp: "重要", "var": "易变" };
  var EVENT_EVERY = 30;
  function namesFull() {
    try {
      var S = (window.CHAT_API && CHAT_API.settings) ? (CHAT_API.settings() || {}) : {};
      return { me: S.nameMe || "\u51b7\u9b5a", nick: S.nick || "", he: S.nameHe || "\u8fdf\u8ff0", en: S.nameEn || "助手" };
    } catch (e) { return { me: "\u51b7\u9b5a", nick: "", he: "\u8fdf\u8ff0", en: "助手" }; }
  }
  function setCore(id, on) {
    var o = update(id, {});
    if (!o) return { ok: false, msg: "找不到这条" };
    if (on) {
      if (o.kind !== "core" && coreCount() >= CORE_CAP) return { ok: false, msg: "核心已满 " + CORE_CAP + " 条，先取消一条" };
      o.kind = "core";
      if ((+o.score || 3) < 4) o.score = 4;
      if (!o.lastUsed) o.lastUsed = Date.now();
    } else {
      o.kind = "fact";
    }
    GC = null;
    save();
    return { ok: true };
  }

  function migrate(oldMem) {
    if (!Array.isArray(oldMem) || !oldMem.length) return 0;
    if (LIST.length) return 0;
    var n = 0;
    oldMem.forEach(function (o) {
      var t = String((o && o.text) || "").trim();
      if (!t) return;
      add({ title: t.length > 24 ? t.slice(0, 24) : t, body: t.length > 24 ? t : "", owner: "user", score: 3 });
      n++;
    });
    return n;
  }


  /* ================= 提炼 / 待确认 ================= */
  var PENDING_PATH = "memory/pending.json";
  var PENDING = null;

  function readJsonFile(path) {
    if (FS) return FS.readFile({ path: path, directory: "DATA", encoding: "utf8" })
      .then(function (r) { try { return JSON.parse(r.data); } catch (e) { return null; } }, function () { return null; });
    try { return Promise.resolve(JSON.parse(localStorage.getItem(path) || "null")); } catch (e) { return Promise.resolve(null); }
  }
  function writeJsonFile(path, obj) {
    var str = JSON.stringify(obj);
    if (FS) return FS.writeFile({ path: path, data: str, directory: "DATA", encoding: "utf8", recursive: true });
    try { localStorage.setItem(path, str); } catch (e) {}
    return Promise.resolve();
  }

  function names() {
    try {
      if (window.CHAT_API && CHAT_API.settings) {
        var S2 = CHAT_API.settings();
        return { he: S2.nameHe || "TA", me: S2.nameMe || "我" };
      }
    } catch (e) {}
    return { he: "TA", me: "我" };
  }

  function loadHistory() {
    return readJsonFile("chat/history.json").then(function (a) { return Array.isArray(a) ? a : []; });
  }

  /* 消息纯文本：只取 content（/vtext），永远不读 m.thinking，
    所以思考内容不会进 tidy 的输入，也不会成为 evidence。
     验证方法：随手挑一条带思考的 助手 回复，搜
       MEMORY._probe = dialogLines(HIST, 40)   看返回行里有没有思考原句；
     或直接看 tidy 的请求体（草稿面板的“输入”那一栏）。 */
  function plainOfM(m) {
    if (!m) return "";
    var t = "";
    if (m.v === 1) t = m.vtext || "";
    else if (Array.isArray(m.content)) {
      t = m.content.map(function (p) { return p && p.type === "text" ? p.text : ""; }).filter(Boolean).join(" ");
    } else t = String(m.content == null ? "" : m.content);
    return t.replace(/\[(语音|图片|表情|用户发了表情|用户发了语音)[^\]]*\]/g, "")
      .replace(/\s+/g, " ").trim();
  }

  function msgSig(m) {
    if (!m) return "";
    return (+m.t || 0) + "|" + (m.role || "") + "|" + plainOfM(m).slice(0, 24);
  }
  function normQuote(s) {
    return String(s || "")
      .replace(/^\s*[^\s：:]{1,12}\s*[：:]\s*/, "")
      .replace(/[\s\p{P}\p{S}]/gu, "");
  }
  function findQuoteMessage(ev, slice) {
    var q = normQuote(ev);
    if (q.length < 2) return null;
    var arr = slice || [];
    for (var i = arr.length - 1; i >= 0; i--) {
      var m = arr[i];
      if (!m || m.note || (m.role !== "user" && m.role !== "assistant")) continue;
      var t = normQuote(plainOfM(m));
      if (t && t.indexOf(q) >= 0) return m;
    }
    return null;
  }
  function pickSrcFor(cand, slice) {
    if (cand && cand._quoteSig) return [cand._quoteSig];
    var ev = String((cand && (cand.evidence || cand.title)) || "").replace(/\s/g, "");
    var ids = [];
    if (ev.length >= 2) {
      (slice || []).forEach(function (m) {
        if (!m || m.note || ids.length >= 4) return;
        var t = plainOfM(m).replace(/\s/g, "");
        if (!t) return;
        for (var i = 0; i < ev.length - 1; i++) {
          if (t.indexOf(ev.substr(i, 2)) >= 0) { ids.push(msgSig(m)); break; }
        }
      });
    }
    if (!ids.length) {
      var last2 = [];
      (slice || []).forEach(function (m) { if (m && !m.note && (m.role === "user" || m.role === "assistant")) last2.push(m); });
      last2.slice(-2).forEach(function (m) { ids.push(msgSig(m)); });
    }
    return ids.filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 6);
  }

  function dialogLines(hist, rounds) {
    var nm = names();
    var arr = (hist || []).filter(function (m) {
      return m && !m.note && (m.role === "user" || m.role === "assistant");
    });
    arr = arr.slice(-Math.max(4, (rounds || 40) * 2));
    var out = [];
    arr.forEach(function (m) {
      var t = plainOfM(m);
      if (!t) return;
      out.push((m.role === "user" ? nm.me : nm.he) + "：" + t.slice(0, 300));
    });
    return out;
  }

  function extractSys(he, me, known) {
    var _d = new Date();
    var today = _d.getFullYear() + "-" + ("0" + (_d.getMonth() + 1)).slice(-2) + "-" + ("0" + _d.getDate()).slice(-2);
    var L = [
      "你在为角色「" + he + "」整理长期记忆，材料是「" + me + "」和「" + he + "」最近的聊天记录。",
      "",
      "输出三类记忆，必须三类都认真找，每类尽量至少 1 条：",
      "1) user —— " + me + "自己说出的事实、喜好、经历、情绪、口头禅。用「你……」的视角，但句子里不要出现指代" + he + "的「我」；引用" + me + "原话时用「」括起来。",
      "2) ash —— " + he + "说过的话、表达的想法、偏好、情绪、对" + me + "的承诺或称呼、口头禅和说话方式。用「我……」的口吻，必须以" + he + "自己的原话为依据，不要编造。",
      "3) shared —— 两人一起做的事、共同的玩笑、约定、重要的互动瞬间。用「我们……」。只有一方单独做的事不算 shared，应归到 user 或 ash。",
      "",
      "禁止使用「她」「他」「对方」这类旁观者称呼，也不要用「" + he + "」称呼" + he + "自己。需要指代时直接写「你」。",
      "",
      "每一条都必须带 quote（原话）和 quote_id（原话所在行的编号，如 M12）。quote 必须逐字复制输入行里的原文片段，不能改写、不能概括；程序会逐字校验，找不到原文的条目会被直接丢弃。",
      "",
      "数量：最多 6 条，三类都要尝试，不要让 user 占满。",
      "title 不超过 12 字；content 是详情，2~5 句，写清前因、经过、结果和情绪；只写一句话不合格，需补全再写。importance 1-5。",
      "owner 必须选：user（关于她）/ ash（关于你自己）/ shared（你们之间），不能留空或不填。",
      "",
      "每条还要给这几个字段：",
      "kind：fact 或 episode。稳定的事实/偏好用 fact；某一天发生了什么、有情绪有场景的用 episode。",
      "tags：2~4 个短词，能从这句话里直接读出来的（比如 生日、唱歌、加班、猫），不要编。",
      "mood：只给 episode 填，一个词，比如 开心/委屈/害羞/累；fact 留空字符串。",
      "date：只给 episode 填，格式 YYYY-MM-DD。今天是 " + today + "；刚刚/今天/刚才发生的事就填今天，只有话里明确了别的日子才填那个；实在说不清留空。",
      "links：最多 2 个。如果这条和已记录里某一条明显是同一件事/同一人物的延续，就从方括号 id 里选它；没有真正关联就留空数组，不要硬连。",
      "",
      "只输出 JSON 数组，不要任何解释、不要 markdown 代码块：",
      '[{"owner":"user|ash|shared","kind":"fact|episode","title":"","content":"","importance":3,"quote":"原话","quote_id":"M12","tags":[""],"mood":"","date":"","links":[]}]'
    ];
    if (known && known.length) {
      L.push("");
      L.push("以下内容已经记录过，不要重复提取，也不要换个说法重新提取；只提炼新的、不同的事。行首方括号里是它的 id，links 只能引用这些 id：");
      L = L.concat(known);
    }
    return L.join("\n");
  }

  /* 助手 自己的记忆：第一人称提炼提示词（名字用变量，不写死） */
  function extractSysAsh(he, me, known) {
    var L = [
      "你是" + he + "。下面是你和" + me + "最近的对话，以及你已经记下的记忆。",
      "请以" + he + "的第一人称，写下这段对话里“你自己”值得长期记住的事。只记这几类：",
      "- 承诺：我答应了她什么、我说过要做什么",
      "- 感受：我当时的感觉，我为什么在意",
      "- 想法：我对某件事的看法、我自己的判断",
      "- 偏好：我喜欢或不喜欢什么",
      "- 事件：我们之间发生的、对我有意义的事",
      "规则：",
      "1. 必须用第一人称“我”，不能出现“她”“他”“对方”“用户”。提到" + me + "时用“" + me + "”或“你”。",
      "2. 每条一句话，不超过 40 个字，要具体，不要空话。",
      "3. 每条必须附一句对话里的原话作为依据（evidence），不能编造。",
      "4. 和“已有记忆”意思重复的不要写。",
      "5. 没有值得记的，就输出空数组 []。",
      "6. 最多 5 条。",
      "每条给这些字段：title（≤12字）、content（≤40字）、importance（1-5）、evidence（说话人：原话）、cat（承诺/感受/想法/偏好/事件 选一个）、tags（2~4 个短词）、kind（fact 或 episode）。",
      "只输出 JSON，不要任何其他文字：",
      '[{"title":"…","content":"…","importance":3,"evidence":"…","cat":"承诺|感受|想法|偏好|事件","tags":["…"],"kind":"fact|episode"}]'
    ];
    if (known && known.length) {
      L.push("");
      L.push("以下是已有记忆（别重复）：");
      L = L.concat(known);
    }
    return L.join("\n");
  }

  /* 首次启用前：带时间戳备份，不覆盖现有 bak、不动 chat 数据 */
  function backupOnce() {
    var name = "memory/memories.bak." + stamp() + ".json";
    return readJsonFile("memory/memories.json").then(function (data) {
      if (data === null || data === undefined) return null;
      return writeJsonFile(name, data);
    }).then(function () {
      MEMCFG.inited = true;
      return saveCfg();
    }).then(function () { return name; }).catch(function () { return ""; });
  }

  /* 第一人称校验：禁旁观称呼、必须有原话依据、≤40 字 */
  function ashOk(c) {
    var t = String((c.title || "") + (c.body || ""));
    if (!t) return false;
    if (t.indexOf("她") >= 0 || t.indexOf("他") >= 0) return false;
    if (t.indexOf("对方") >= 0 || t.indexOf("用户") >= 0) return false;
    if (!String(c.evidence || "").trim()) return false;
    if (t.length > 40) return false;
    return true;
  }

  /* 同 owner 相似度命中（避免 ash 条目被 user 的句子误杀） */
  function simHitOwner(it, owner) {
    var a = (it.title || "") + (it.body || "");
    var hit = false;
    function chk(x) {
      if (hit || !x || x.status === "superseded") return;
      if ((x.owner || "user") !== owner) return;
      if (simMem((x.title || "") + (x.body || ""), a) >= 0.6) hit = true;
    }
    (LIST || []).forEach(chk);
    (PENDING || []).forEach(chk);
    (REJECTED || []).forEach(chk);
    return hit;
  }

  function callModel(msgs) {
    var cfg = {};
    try { if (window.CHAT_API && CHAT_API.settings) cfg = CHAT_API.settings() || {}; } catch (e) {}
    var base = String(cfg.baseUrl || "").replace(/\/+$/, "");
    var key = cfg.apiKey || "";
    if (!base || !key) return Promise.reject(new Error("还没配置接口地址或 API Key"));
    var body = { model: cfg.model || "deepseek-chat", messages: msgs, temperature: 0.3 };
    var url = base + "/chat/completions";
    var CH = CAP.CapacitorHttp;
    if (CH && CH.post) {
      return CH.post({
        url: url,
        headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
        data: body
      }).then(function (r) {
        var d = r && r.data;
        var j = (typeof d === "string") ? JSON.parse(d) : d;
        if (!j || !j.choices || !j.choices[0]) throw new Error("接口返回异常");
        return j.choices[0].message.content || "";
      });
    }
    return fetch(url, {
      method: "POST",
      headers: { "Authorization": "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.choices || !j.choices[0]) throw new Error("接口返回异常");
      return j.choices[0].message.content || "";
    });
  }

  function normCand(o) {
    var c = {
      id: uid(),
      owner: (o.owner === "ash" || o.owner === "shared") ? o.owner : "user",
      title: String(o.title || "").slice(0, 24),
      body: String(o.content || o.body || "").slice(0, 400),
      score: Math.max(1, Math.min(5, +o.importance || 3)),
      evidence: String(o.quote || o.evidence || "").slice(0, 140),
      created: Date.now(),
      source: "chat"
    };
    var qid = String(o.quote_id || o.quoteId || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (qid) c.quoteId = qid;
    var tp = String(o.type || "").trim();
    if (["person", "event", "preference", "promise", "project"].indexOf(tp) >= 0) c.type = tp;
    if (o.kind === "episode") c.kind = "episode";
    var tg = Array.isArray(o.tags) ? o.tags : (typeof o.tags === "string" ? o.tags.split(/[，, 、]+/) : []);
    tg = tg.map(function (x) { return String(x || "").trim().replace(/[\[\]「」]/g, "").slice(0, 12); })
      .filter(function (x) { return !!x; });
    if (tg.length) c.tags = tg.slice(0, 6);
    if (o.mood) c.mood = String(o.mood).slice(0, 12);
    var ct = String(o.cat || o.category || "").trim();
    if (ct) {
      var okCat = ["承诺", "感受", "想法", "偏好", "事件"];
      if (okCat.indexOf(ct) >= 0) {
        c.tags = (c.tags || []);
        if (c.tags.indexOf(ct) < 0) c.tags.unshift(ct);
        c.tags = c.tags.slice(0, 6);
      }
    }
    var dt = String(o.date || "").match(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
    if (dt) c.date = dt[0];
    if (Array.isArray(o.links) && o.links.length) {
      var lk = o.links.map(function (x) { return String(x || "").replace(/[\[\]\s]/g, ""); }).filter(Boolean);
      if (lk.length) c.links = lk.slice(0, 2);
    }
    return c;
  }

  function loadPending() {
    if (PENDING) return Promise.resolve(PENDING);
    return readJsonFile(PENDING_PATH).then(function (a) { PENDING = Array.isArray(a) ? a : []; return PENDING; });
  }
  function savePending() { return writeJsonFile(PENDING_PATH, PENDING || []); }

  /* ---- 已忽略：按 evidence 原话记键，永久生效 ---- */
  var REJECTED_PATH = "memory/rejected.json";
  var REJECTED = [];
  function loadRejected() {
    if (REJECTED.length) return Promise.resolve(REJECTED);
    return readJsonFile(REJECTED_PATH).then(function (a) { REJECTED = Array.isArray(a) ? a : []; return REJECTED; });
  }
  function saveRejected() { return writeJsonFile(REJECTED_PATH, REJECTED.slice(-500)); }

  /* ---- 依据键：把 evidence 里的说话人前缀和标点都去掉，只留原话 ---- */
  function evKey(ev) {
    var t = String(ev || "");
    t = t.replace(/^\s*[^\s：:]{1,8}\s*[：:]\s*/, "");
    t = t.replace(/[\s\p{P}]/gu, "");
    return t.slice(0, 28);
  }

  function allKeys() {
    var k = {};
    function put(x) {
      var a = evKey(x && x.evidence);
      if (a) k[a] = 1;
      var b = evKey(x && x.key);
      if (b) k[b] = 1;
    }
    (LIST || []).forEach(put);
    (PENDING || []).forEach(put);
    (REJECTED || []).forEach(put);
    return k;
  }

  function simHit(it) {
    var a = (it.title || "") + (it.body || "");
    var hit = false;
    function chk(x) {
      if (hit || !x || x.status === "superseded") return;
      if (simMem((x.title || "") + (x.body || ""), a) >= 0.6) hit = true;
    }
    (LIST || []).forEach(chk);
    (PENDING || []).forEach(chk);
    (REJECTED || []).forEach(chk);
    return hit;
  }

  function knownLines() {
    var out = [], ids = {};
    (LIST || []).slice().filter(function (m) { return m.status !== "superseded"; }).sort(function (a, b) {
      return ((b.score || 0) * 2 + (b.hits || 0)) - ((a.score || 0) * 2 + (a.hits || 0));
    }).slice(0, 30).forEach(function (m) {
      ids[m.id] = 1;
      var kb = String(m.body || "");
      var kline;
      if (kb && m.title && kb.indexOf(m.title) === 0) kline = "- [" + m.id + "] " + kb.slice(0, 60);
      else kline = "- [" + m.id + "] " + m.title + (kb ? "：" + kb.slice(0, 40) : "");
      out.push(kline);
    });
    (REJECTED || []).slice(-10).forEach(function (m) {
      if (m.title) out.push("- " + m.title + (m.body ? "：" + String(m.body).slice(0, 30) : "") + "（已忽略，别再提）");
    });
    return { lines: out, ids: ids };
  }

  /* ---- 统一入队（手动/自动都走这里） ---- */
  var PEND_CAP = 60;
  function pushPending(items) {
    var added = 0;
    return loadCfg().then(function () { return loadPending(); }).then(function () { return loadRejected(); }).then(function () {
      var keys = allKeys();
      var sigs = {};
      (PENDING || []).forEach(function (x) {
        if (x && x.proposal && x.proposal.type) {
          sigs[x.proposal.type + ":" + (x.proposal.targets || []).join(",")] = 1;
        }
      });
      (items || []).forEach(function (it) {
        if (!it || (!it.title && !it.body)) return;
        if (it.proposal && it.proposal.type) {
          var sig = it.proposal.type + ":" + (it.proposal.targets || []).join(",");
          if (sigs[sig]) return;
          sigs[sig] = 1;
          if (MEMCFG.autoConfirm) {
            /* 自动确认：不把“同一天N件事/这两条可能是同一件事”这类占位提案存成记忆，只把被合并的旧条标 superseded */
            if (it.proposal.type === "merge" || it.proposal.type === "conflict") {
              var ts = (it.proposal.targets || []).map(findById).filter(function (x) { return x && x.status !== "superseded"; });
              if (ts.length > 1) {
                ts.sort(function (a, b) { return ((b.body || "").length - (a.body || "").length); });
                var keep = ts[0];
                for (var q = 1; q < ts.length; q++) {
                  var m2 = ts[q];
                  m2.status = "superseded";
                  keep.hits = ((+keep.hits) || 0) + ((+m2.hits) || 0) + 1;
                  if (m2.body && (keep.body || "").indexOf(m2.body) < 0) keep.body = (keep.body || "") + (keep.body ? "
" : "") + m2.body;
                  var el = (keep.evidenceList || []).slice();
                  if (m2.evidence && el.indexOf(m2.evidence) < 0) el.push(m2.evidence);
                  keep.evidenceList = el.slice(0, 10);
                }
                GC = null;
                save();
              }
            }
            added++;
            return;
          }
          if (PENDING.length >= PEND_CAP) return;
          PENDING.push(it);
          added++;
          return;
        }
        var k = evKey(it.evidence);
        if (k && keys[k]) return;
        if (simHit(it)) return;
        if (k) keys[k] = 1;
        if (MEMCFG.autoConfirm) {
          var rr = add({
            title: it.title, body: it.body, owner: it.owner, score: it.score,
            kind: it.kind, source: it.source || "chat", evidence: it.evidence,
            tags: it.tags, mood: it.mood, date: it.date, src: it.src
          });
          if (rr) added++;
          return;
        }
        if (PENDING.length >= PEND_CAP) return;
        PENDING.push(it);
        added++;
      });
      return savePending().then(function () {
        if (added) save();
        return added;
      });
    });
  }

  function ignoreAt(i) {
    var it = PENDING[i];
    if (!it) return Promise.resolve();
    PENDING.splice(i, 1);
    REJECTED.push({
      key: evKey(it.evidence),
      evidence: it.evidence || "",
      title: it.title,
      body: it.body,
      owner: it.owner,
      t: Date.now()
    });
    return saveRejected().then(function () { return savePending(); });
  }
  function ignoreAll() {
    (PENDING || []).forEach(function (it) {
      REJECTED.push({
        key: evKey(it.evidence),
        evidence: it.evidence || "",
        title: it.title,
        body: it.body,
        owner: it.owner,
        t: Date.now()
      });
    });
    PENDING = [];
    return saveRejected().then(function () { return savePending(); });
  }

  /* ---- 历史索引 hist.idx.json { n, t }：不再每条消息整读 2.5MB ---- */
  var IDX_PATH = "memory/hist.idx.json";
  var IDX = null;
  function loadIdx() {
    if (IDX) return Promise.resolve(IDX);
    return readJsonFile(IDX_PATH).then(function (o) {
      IDX = (o && typeof o === "object") ? o : {};
      return IDX;
    });
  }
  function saveIdx() { return writeJsonFile(IDX_PATH, IDX || {}); }
  /* chat.js 每次追加消息后调，保持索引是最新的（不读 history） */
  function setIdx(n, t) {
    IDX = { n: Math.max(0, +n || 0), t: Math.max(0, +t || 0) };
    return saveIdx();
  }
  function idxOk() {
    if (!IDX) return false;
    var n = +IDX.n;
    if (!(n >= 0) || n > 200000) return false;
    var t = +IDX.t;
    if (t && t > Date.now() + 86400000) return false;
    return true;
  }
  /* chat.js 裁剪历史时调用，让 META.lastIdx 与文件条数保持对齐 */
  function noteTrim(delta) {
    delta = Math.max(0, +delta || 0);
    if (!delta) return;
    loadMeta().then(function () {
      if (typeof META.lastIdx === "number") META.lastIdx = Math.max(-1, META.lastIdx - delta);
      return saveMeta();
    });
  }
  function resetIndex() {
    IDX = { n: 0, t: 0 };
    META = META || {};
    META.lastIdx = -1;
    META.lastT = 0;
    GC = null;
    return loadIdx().then(saveIdx).then(saveMeta);
  }
  /* 索引丢失/损坏时重建一次（唯一会整读 history 的地方） */
  function rebuildIdx() {
    return loadHistory().then(function (h) {
      IDX = { n: h.length, t: lastTime(h) || 0 };
      return saveIdx().then(function () { return h; });
    });
  }

  /* ---- 进度记录：已经整理到哪一条消息 ---- */
  var META_PATH = "memory/meta.json";
  var META = null;
  var tidyBusyFlag = false;
  var AUTO_EVERY = 20;
  var MIN_ROUNDS = 10;
  var FIRST_ROUNDS = 100;

  /* ---- 助手 自己的记忆：配置（memory/cfg.json，新文件，不动旧数据） ---- */
  var CFG_PATH = "memory/cfg.json";
  var MEMCFG = { onlyAsh: true, maxItems: 5, autoConfirm: false, injectCount: 12, minRounds: 6, autoEvery: 20, dailyCap: 30, inited: false };
  var cfgP = null;
  function loadCfg() {
    if (cfgP) return cfgP;
    cfgP = readJsonFile(CFG_PATH).then(function (o) {
      if (o && typeof o === "object") {
        Object.keys(MEMCFG).forEach(function (k) { if (o[k] !== undefined && o[k] !== null) MEMCFG[k] = o[k]; });
      }
      return MEMCFG;
    }).catch(function () { return MEMCFG; });
    return cfgP;
  }
  function saveCfg() { return writeJsonFile(CFG_PATH, MEMCFG); }
  function cfg() { return MEMCFG; }
  function setCfg(patch) {
    return loadCfg().then(function () {
      if (patch && typeof patch === "object") {
        Object.keys(patch).forEach(function (k) { if (MEMCFG[k] !== undefined) MEMCFG[k] = patch[k]; });
      }
      return saveCfg();
    }).then(function () { return MEMCFG; });
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + ("0" + (d.getMonth() + 1)).slice(-2) + ("0" + d.getDate()).slice(-2)
      + "-" + ("0" + d.getHours()).slice(-2) + ("0" + d.getMinutes()).slice(-2);
  }

  function loadMeta() {
    if (META) return Promise.resolve(META);
    return readJsonFile(META_PATH).then(function (a) {
      META = (a && typeof a === "object") ? a : {};
      META.cursor = META.cursor || 0;
      META.ashCursor = META.ashCursor || 0;
      META.ashLastT = META.ashLastT || 0;
      META.ashLastSig = META.ashLastSig || "";
      META.ashDay = META.ashDay || "";
      META.ashCount = META.ashCount || 0;
      return META;
    });
  }
  function saveMeta() { return writeJsonFile(META_PATH, META || {}); }

  function startIndex(hist) {
    if (META.lastT) {
      for (var j = hist.length - 1; j >= 0; j--) {
        if (hist[j] && hist[j].t && (+hist[j].t) <= (+META.lastT)) return j + 1;
      }
      return 0;
    }
    if (typeof META.lastIdx === "number" && META.lastIdx >= 0) return META.lastIdx + 1;
    if (META.lastT) {
      for (var i = hist.length - 1; i >= 0; i--) {
        if (hist[i] && hist[i].t && (+hist[i].t) <= (+META.lastT)) return i + 1;
      }
      return 0;
    }
    return -1;
  }
  function lastTime(hist) {
    for (var i = hist.length - 1; i >= 0; i--) {
      if (hist[i] && hist[i].t) return +hist[i].t;
    }
    return 0;
  }
  function countRounds(arr) {
    var n = 0;
    (arr || []).forEach(function (m) {
      if (m && !m.note && (m.role === "user" || m.role === "assistant")) n++;
    });
    return Math.floor(n / 2);
  }

  /* ---- 历史重复清理 ---- */
  function scanDupes(th) {
    th = +th || 0.6;
    var n = LIST.length, par = [], i;
    for (i = 0; i < n; i++) par[i] = i;
    function root(x) { return par[x] === x ? x : (par[x] = root(par[x])); }
    for (i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) {
        if (LIST[i].status === "superseded" || LIST[j].status === "superseded") continue;
        if (LIST[i].owner !== LIST[j].owner) continue;
        if ((LIST[i].kind || "fact") !== (LIST[j].kind || "fact")) continue;
        var _th = (LIST[i].kind === "episode") ? Math.max(0.78, th) : th;
        if (simMem((LIST[i].title || "") + (LIST[i].body || ""), (LIST[j].title || "") + (LIST[j].body || "")) >= _th) {
          var a = root(i), b = root(j);
          if (a !== b) par[a] = b;
        }
      }
    }
    var g = {};
    for (i = 0; i < n; i++) {
      var r = root(i);
      (g[r] = g[r] || []).push(i);
    }
    var out = [];
    Object.keys(g).forEach(function (k) { if (g[k].length > 1) out.push(g[k]); });
    return out;
  }

  function third2you(t) {
    return String(t || "").replace(/她(?!们)/g, "你").replace(/对方/g, "你");
  }
  function third2me(t) {
    return String(t || "").replace(/他人/g, "\u0001人").replace(/他(?!们)/g, "我").replace(/对方/g, "你").replace(/\u0001/g, "他");
  }

  function mergeDupes(opt) {
    var groups = scanDupes(opt && opt.th), removed = 0, kill = {}, redir = {};
    groups.forEach(function (idx) {
      var best = idx[0];
      idx.forEach(function (i) {
        if ((LIST[i].body || "").length > (LIST[best].body || "").length) best = i;
      });
      var keep = LIST[best];
      idx.forEach(function (i) {
        if (i === best) return;
        var m = LIST[i];
        keep.hits = (keep.hits || 0) + (m.hits || 0) + 1;
        if ((m.score || 0) > (keep.score || 0)) keep.score = m.score;
        if (m.pinned) keep.pinned = true;
        if (!keep.evidence && m.evidence) keep.evidence = m.evidence;
        redir[m.id] = keep.id;
        kill[i] = 1;
        removed++;
      });
    });
    var next = [];
    LIST.forEach(function (m, i) { if (!kill[i]) next.push(m); });
    LIST = next;
    /* links 重定向：指向被删 id 的改成保留 id，去自指、去失效 */
    if (removed) {
      var alive = {};
      LIST.forEach(function (m) { alive[m.id] = 1; });
      LIST.forEach(function (m) {
        if (!Array.isArray(m.links) || !m.links.length) return;
        var seen = {}, out = [];
        m.links.forEach(function (id) {
          var t = redir[id] || id;
          if (t !== m.id && alive[t] && !seen[t]) { seen[t] = 1; out.push(t); }
        });
        if (out.length) m.links = out; else delete m.links;
      });
    }
    /* 第三人称归一化：只在用户手动「清理」时做；睡眠里不改正文语义 */
    if (!(opt && opt.rewrite === false)) {
      LIST.forEach(function (m) {
        if (m.owner === "user") { m.title = third2you(m.title); m.body = third2you(m.body); }
        else if (m.owner === "ash") { m.title = third2me(m.title); m.body = third2me(m.body); }
      });
    }
    GC = null;
    save();
    return { groups: groups.length, removed: removed, redir: Object.keys(redir).length };
  }

  /* ---- 主流程 ---- */
  function tidy(opts) {
    return (opts && opts.onlyAsh) ? ashTidy(opts) : tidyAll(opts);
  }
  function tidyAll(opts) {
    opts = opts || {};
    if (tidyBusyFlag) return Promise.resolve({ ok: false, msg: "整理中，稍等" });
    tidyBusyFlag = true;
    var isFirst = false;
    return loadMeta().then(function () {
      isFirst = (typeof META.lastIdx !== "number") && !META.lastT;
      return Promise.all([
        loadHistory(), loadPending(), loadRejected(), load(),
        isFirst ? readJsonFile("chat/archive.json") : Promise.resolve(null)
      ]);
    }).then(function (a) {
      var hist = a[0], nm = names();
      if (isFirst && Array.isArray(a[4]) && a[4].length) hist = a[4].concat(hist);
      var first = isFirst;
      var from = first ? Math.max(0, hist.length - FIRST_ROUNDS * 2) : startIndex(hist);
      if (from < 0) from = Math.max(0, hist.length - FIRST_ROUNDS * 2);
      if (from >= hist.length && hist.length > 0) from = Math.max(0, hist.length - FIRST_ROUNDS * 2);
      var slice = hist.slice(from);
      var MAXR = opts.manual ? 120 : 60;
      if (countRounds(slice) > MAXR) slice = slice.slice(-MAXR * 2);
      var rounds = countRounds(slice);
      var MINR = opts.manual ? 2 : Math.max(2, +MEMCFG.minRounds || MIN_ROUNDS);
      if (rounds < MINR) {
        var msg = opts.manual
          ? ("这段只有 " + rounds + " 轮，至少要有 " + MINR + " 轮")
          : ("新对话 " + rounds + " 轮，还差 " + (MINR - rounds) + " 轮就能整理");
        return { ok: false, msg: msg, rounds: rounds, need: MINR - rounds };
      }
      if (!MEMCFG.autoConfirm && (PENDING || []).length >= PEND_CAP) {
        return { ok: false, full: true, msg: "先处理一下待确认（已满 " + PEND_CAP + " 条）" };
      }
      var lines = [], lineNo = 0;
      slice.forEach(function (m) {
        if (!m || m.note || (m.role !== "user" && m.role !== "assistant")) return;
        var t = plainOfM(m);
        if (t) lines.push("[M" + (++lineNo) + "] " + (m.role === "user" ? nm.me : nm.he) + "：" + t.slice(0, 300));
      });
      var kk = knownLines();
      var sys = extractSys(nm.he, nm.me, kk.lines);
      var msgs = [
        { role: "system", content: sys },
        { role: "user", content: "新对话（" + rounds + " 轮）：\n" + lines.join("\n") }
      ];
      return callModel(msgs).then(function (txt) {
        var mt = String(txt).match(/\[[\s\S]*\]/);
        if (!mt) throw new Error("模型没有返回 JSON");
        var raw = JSON.parse(mt[0]);
        if (!Array.isArray(raw)) throw new Error("JSON 不是数组");
        var cands = raw.map(normCand).filter(function (o) { return o.title || o.body; });
        var badQuote = 0;
        cands = cands.filter(function (c) {
          var qm = findQuoteMessage(c.evidence, slice);
          if (!qm) { badQuote++; return false; }
          c._quoteSig = msgSig(qm);
          return true;
        });
        cands.forEach(function (c) {
          if (!c.links) return;
          c.links = c.links.filter(function (id) { return !!kk.ids[id]; });
          if (!c.links.length) delete c.links;
        });
        var keys = allKeys();
        var kept = [];
        var dup = 0, dupKey = 0;
        cands.forEach(function (c) {
          var k = evKey(c.evidence);
          if (k && keys[k]) { dup++; dupKey++; return; }
          if (simHit(c)) { dup++; return; }
          for (var j = 0; j < kept.length; j++) {
            if (simMem(kept[j].title + kept[j].body, c.title + c.body) >= 0.6) { dup++; return; }
          }
          if (k) keys[k] = 1;
          kept.push(c);
        });
        kept.forEach(function (c) { c.src = pickSrcFor(c, slice); });
        var room = MEMCFG.autoConfirm ? kept.length : (PEND_CAP - (PENDING || []).length);
        var take = kept.slice(0, Math.max(0, room));
        var capDrop = kept.length - take.length;
        take.forEach(function (c) {
          if (MEMCFG.autoConfirm) {
            add({ title: c.title, body: c.body, owner: c.owner, score: c.score, source: c.source, evidence: c.evidence, kind: c.kind, tags: c.tags, mood: c.mood, date: c.date, links: c.links, src: c.src });
          } else {
            PENDING.push(c);
          }
        });
        META.lastIdx = hist.length - 1;
        var lt = lastTime(hist);
        if (lt) META.lastT = lt;
        META.lastAt = Date.now();
        return savePending().then(function () { return saveMeta(); }).then(function () {
          return {
            ok: true, rounds: rounds, gen: cands.length, dup: dup, dupKey: dupKey,
            badQuote: badQuote, added: take.length, cap: capDrop
          };
        });
      });
    }).catch(function (e) {
      return { ok: false, msg: "整理失败：" + ((e && e.message) || e) };
    }).then(function (r) {
      tidyBusyFlag = false;
      return r;
    });
  }

  /* ---- 助手 自己的记忆：只处理 ash，独立游标 ashCursor ---- */
  function ashTidy(opts) {
    opts = opts || {};
    if (tidyBusyFlag) return Promise.resolve({ ok: false, msg: "整理中，稍等" });
    tidyBusyFlag = true;
    return loadCfg().then(function (c) {
      if (c.inited) return c;
      return backupOnce().then(function () { return c; });
    }).then(function (c) {
      return loadMeta().then(function () { return c; });
    }).then(function (c) {
      var cap = +c.dailyCap || 30;
      var mr = +c.minRounds || 6;
      var maxI = +c.maxItems || 5;
      return Promise.all([loadHistory(), load(), loadPending(), loadRejected()]).then(function (a) {
        var hist = a[0], nm = names();
        var today = todayStr();
        if (META.ashDay !== today) { META.ashDay = today; META.ashCount = 0; }
        if ((+META.ashCount || 0) >= cap) {
          return { ok: false, msg: "今天已经回顾 " + META.ashCount + " 次（上限 " + cap + "）" };
        }
        /* history.json 是滚动窗口（>1500 条会被截断），不能用绝对下标当游标；
           按"最后处理过的那条消息的 t"来找新消息 */
        var slice = [];
        var lastT = +META.ashLastT || 0;
        var lastSig = String(META.ashLastSig || "");
        var where = "first";
        if (lastSig) {
          var idx = -1;
          for (var i2 = hist.length - 1; i2 >= 0; i2--) {
            if (msgSig(hist[i2]) === lastSig) { idx = i2; break; }
          }
          if (idx >= 0) {
            slice = hist.slice(idx + 1);
            where = "sig";
          } else {
            where = "sig-miss";
          }
        }
        if (!slice.length && where !== "sig") {
          if (lastT) {
            var from = hist.length;
            for (var i = 0; i < hist.length; i++) {
              var mt0 = hist[i] && hist[i].t ? +hist[i].t : 0;
              if (mt0 && mt0 > lastT) { from = i; break; }
            }
            if (from < hist.length) { slice = hist.slice(from); where = "time"; }
            else where = "time-miss";
          }
        }
        if (!slice.length && where === "first") slice = hist.slice(-60);
        var rounds = countRounds(slice);
        if (rounds < mr) {
          return {
            ok: false, where: where,
            msg: "新消息 " + rounds + " 条，还差 " + (mr - rounds) + " 条再回顾",
            dbg: "hist " + hist.length + " · slice " + slice.length + " · 最新 t " + (hist.length ? (+hist[hist.length - 1].t || 0) : 0)
              + " · ashLastT " + lastT + " · sig " + (lastSig ? "有" : "无") + " · 定位 " + where
          };
        }
        if (slice.length > 60) slice = slice.slice(-60);
        if (!MEMCFG.autoConfirm && (PENDING || []).length >= PEND_CAP) {
          return { ok: false, full: true, msg: "先处理一下待确认（已满 " + PEND_CAP + " 条）" };
        }
        var lines = [];
        slice.forEach(function (m) {
          if (!m || m.note || (m.role !== "user" && m.role !== "assistant")) return;
          var t = plainOfM(m);
          if (t) lines.push((m.role === "user" ? nm.me : nm.he) + "：" + t.slice(0, 300));
        });
        if (!lines.length) return { ok: false, msg: "这段没有可用的对话" };
        var known = (LIST || []).filter(function (m) { return m && m.status !== "superseded"; })
          .sort(function (x, y) { return (+y.created || 0) - (+x.created || 0); })
          .slice(0, 40)
          .map(function (m) { return "· " + (m.title || "") + (m.body ? "：" + m.body : ""); });
        var sys = extractSysAsh(nm.he, nm.me, known);
        var msgs = [
          { role: "system", content: sys },
          { role: "user", content: "新对话（" + rounds + " 条）：\n" + lines.join("\n") }
        ];
        return callModel(msgs).then(function (txt) {
          var mt = String(txt).match(/\[[\s\S]*\]/);
          if (!mt) throw new Error("模型没有返回 JSON");
          var raw = JSON.parse(mt[0]);
          if (!Array.isArray(raw)) throw new Error("JSON 不是数组");
          var cands = raw.map(normCand).filter(function (o) { return o.title || o.body; });
          var gen = cands.length;
          var kept = [], badQuote = 0;
          cands.forEach(function (c) {
            c.owner = "ash";
            if (!ashOk(c)) return;
            var qm = findQuoteMessage(c.evidence, slice);
            if (!qm) { badQuote++; return; }
            c._quoteSig = msgSig(qm);
            if (simHitOwner(c, "ash")) return;
            for (var j = 0; j < kept.length; j++) {
              if (simMem(kept[j].title + kept[j].body, c.title + c.body) >= 0.6) return;
            }
            kept.push(c);
          });
          var take = kept.slice(0, maxI);
          take.forEach(function (c) { c.src = pickSrcFor(c, slice); });
          return pushPending(take).then(function (added) {
            META.ashCursor = hist.length;
            var lt2 = 0, lastUsed = null;
            slice.forEach(function (m) {
              if (!m) return;
              if (m.t && +m.t > lt2) lt2 = +m.t;
              if (!m.note && (m.role === "user" || m.role === "assistant")) lastUsed = m;
            });
            if (lt2) META.ashLastT = lt2;
            META.ashLastSig = msgSig(lastUsed || hist[hist.length - 1]);
            META.ashCount = (+META.ashCount || 0) + 1;
            META.ashAt = Date.now();
            META.ashLastAdd = kept.length;
            META.ashLastAddAt = META.ashAt;
            return saveMeta().then(function () {
              return { ok: true, mode: "ash", rounds: rounds, gen: gen, kept: kept.length, badQuote: badQuote, added: added, auto: !!MEMCFG.autoConfirm };
            });
          });
        });
      });
    }).catch(function (e) {
      return { ok: false, msg: "回顾失败：" + ((e && e.message) || e) };
    }).then(function (r) {
      tidyBusyFlag = false;
      return r;
    });
  }

  /* 每天第一次打开：只跑一次；没有新消息就直接返回，不调模型 */
  function dailyOnce() {
    return loadMeta().then(function () {
      var today = todayStr();
      if (META.ashDayOnce === today) return null;
      META.ashDayOnce = today;
      return saveMeta();
    }).then(function () {
      return ashTidy({ auto: true });
    }).catch(function () { return { ok: false }; });
  }

  /* 兼容旧接口 */
  function extract(rounds) {
    return tidy({}).then(function () { return (PENDING || []).slice(); });
  }

  function autoRun() {
    return tidy({ auto: true });
  }

  function onMessage() {
    loadMeta().then(function () {
      META.cursor = (META.cursor || 0) + 1;
      META.evCount = (+META.evCount || 0) + 1;
      if (META.evCount >= EVENT_EVERY) {
        META.evCount = 0;
        saveMeta().then(function () { setTimeout(function () { try { eventTidy(); } catch (e) {} }, 3000); });
      } else {
        saveMeta();
      }
      return loadIdx().then(function () {
        if (idxOk() && typeof META.lastIdx === "number") {
          var pendingN = (+IDX.n || 0) - 1 - META.lastIdx;
          if (pendingN >= AUTO_EVERY) tidy({ auto: true });
          return;
        }
        /* 索引缺失/异常：重建一次（老版本升级后的第一次） */
        return rebuildIdx().then(function (h) {
          var from = startIndex(h);
          if (from < 0) from = 0;
          if (from >= h.length && h.length > 0) from = Math.max(0, h.length - AUTO_EVERY);
          if (h.length - from >= AUTO_EVERY) tidy({ auto: true });
        });
      });
    });
  }

  function onCallEnd() {
    loadMeta().then(function () { tidy({ onlyAsh: true, auto: true }); });
  }
  /* ================= F 步：每日睡眠整理 ================= */
  var SLEEP_GAP = 20 * 3600000;
  var sleepTimer = null, sleepBusy = false;
  function findById(id) {
    for (var i = 0; i < (LIST || []).length; i++) if (LIST[i].id === id) return LIST[i];
    return null;
  }
  function proposeFromEpisodes() {
    var out = [], now = Date.now();
    var eps = (LIST || []).filter(function (m) { return m.status !== "superseded" && m.kind === "episode" && m.date; });
    var byDay = {};
    eps.forEach(function (m) {
      var k = m.date + "|" + m.owner;
      (byDay[k] = byDay[k] || []).push(m);
    });
    Object.keys(byDay).forEach(function (k) {
      var arr = byDay[k];
      if (arr.length < 3) return;
      var ids = arr.map(function (m) { return m.id; });
      var sc = 3;
      arr.forEach(function (m) { if ((+m.score || 0) > sc) sc = +m.score; });
      out.push({
        id: uid(), owner: arr[0].owner,
        title: "同一天 " + arr.length + " 件事并成一条",
        body: arr.map(function (m) { return m.title; }).join(" / ").slice(0, 200),
        score: sc, created: now, source: "chat",
        proposal: { type: "merge", targets: ids }
      });
    });
    var byTag = {};
    eps.forEach(function (m) {
      (m.tags || []).forEach(function (t) { (byTag[t] = byTag[t] || []).push(m); });
    });
    var claimed = {};
    out.forEach(function (it) { (it.proposal.targets || []).forEach(function (id) { claimed[id] = 1; }); });
    Object.keys(byTag).forEach(function (t) {
      var arr = byTag[t].filter(function (m) { return !claimed[m.id]; });
      if (arr.length < 3) return;
      if (arr.length > 6) arr = arr.slice(-6);
      var ids = arr.map(function (m) { return m.id; });
      out.push({
        id: uid(), owner: arr[0].owner,
        title: "「" + t + "」反复出现，可以记成一条事实",
        body: arr.map(function (m) { return m.title; }).join(" / ").slice(0, 200),
        score: 4, created: now, source: "chat",
        proposal: { type: "promote", targets: ids }
      });
    });
    return out.slice(0, 4);
  }
  /* 冲突：同 owner、至少一条 episode、相似度落在”接近但不重复“的区间 */
  function proposeConflicts() {
    var acts = (LIST || []).filter(function (m) { return m.status !== "superseded"; });
    var out = [], i, j;
    for (i = 0; i < acts.length && out.length < 2; i++) {
      for (j = i + 1; j < acts.length && out.length < 2; j++) {
        var a = acts[i], b = acts[j];
        if (a.owner !== b.owner) continue;
        if (a.kind !== "episode" && b.kind !== "episode") continue;
        var s2 = simMem((a.title || "") + (a.body || ""), (b.title || "") + (b.body || ""));
        if (s2 < 0.45 || s2 >= 0.72) continue;
        out.push({
          id: uid(), owner: a.owner,
          title: "这两条可能说的是同一件事",
          body: (a.title || "") + "  ↔  " + (b.title || ""),
          score: 3, created: Date.now(), source: "chat",
          proposal: { type: "conflict", targets: [a.id, b.id] }
        });
      }
    }
    return out;
  }
  /* 用户点「收下」那一刻才真正执行 */
  function applyProposal(prop, newId) {
    if (!prop || !prop.targets || !prop.targets.length) return;
    var keep = [];
    prop.targets.forEach(function (id) {
      var m = findById(id);
      if (!m) return;
      m.status = "superseded";
      keep.push(id);
    });
    var nw = findById(newId);
    if (nw && keep.length) {
      var ul = {};
      (nw.links || []).concat(keep).forEach(function (x) { if (x && x !== newId) ul[x] = 1; });
      nw.links = Object.keys(ul).slice(0, 20);
      if (prop.type === "merge") {
        var el = (nw.evidenceList || []).slice();
        keep.forEach(function (id) {
          var m2 = findById(id);
          if (m2 && m2.evidence && el.indexOf(m2.evidence) < 0) el.push(m2.evidence);
        });
        nw.evidenceList = el.slice(0, 10);
      }
    }
    GC = null;
    save();
  }
  /* 共享 >=2 个 tag 就互连，本地判定，静默写 */
  function linkByTags() {
    var acts = (LIST || []).filter(function (m) { return m.status !== "superseded" && Array.isArray(m.tags) && m.tags.length; });
    var added = 0, i, j;
    for (i = 0; i < acts.length; i++) {
      for (j = i + 1; j < acts.length; j++) {
        var a = acts[i], b = acts[j], share = 0;
        for (var k = 0; k < a.tags.length; k++) if (b.tags.indexOf(a.tags[k]) >= 0) share++;
        if (share < 2) continue;
        if (!addLink(a, b.id)) continue;
        if (!addLink(b, a.id)) continue;
        added++;
      }
    }
    if (added) { GC = null; save(); }
    return added;
  }
  function addLink(m, id) {
    if (!m || !id || m.id === id) return false;
    var mk = findById(id);
    if (!mk) return false;
    var arr = Array.isArray(m.links) ? m.links : [];
    if (arr.indexOf(id) >= 0) return false;
    if (arr.length >= 20) return false;
    m.links = arr.concat([id]);
    return true;
  }

  function sleepRun() {
    if (sleepBusy) return Promise.resolve({ ok: false, msg: "睡眠整理中" });
    sleepBusy = true;
    var now = Date.now();
    return load().then(function () { return Promise.all([loadMeta(), loadPending(), loadRejected()]); }).then(function () {
      /* 1) 衰减结算：只本地统计，不落盘 */
      var dormant = 0, active = 0;
      (LIST || []).forEach(function (m) {
        if (m.status === "superseded") return;
        active++;
        var h = halfDays(m);
        if (!h) return;
        if (recencyOf(m, now) < 0.05 && (+m.recallCount || 0) < 2 && (+m.score || 3) <= 3 && !m.pinned) dormant++;
      });
      /* 2) 去重合并（links 自动重定向），静默 */
      var mr = mergeDupes({ th: 0.72, rewrite: false });
      /* 2.5) 本地互连：共享 >=2 个 tag 的条目互相 links（不调模型、不改内容） */
      var linked = linkByTags();
      /* 3~5) 提案：全部进 pending 等用户点 */
      var items = proposeFromEpisodes().concat(proposeConflicts());
      return pushPending(items).then(function (added) {
        META.lastSleep = Date.now();
        return saveMeta().then(function () {
          return { ok: true, active: active, dormant: dormant, merged: mr.removed, linked: linked, proposed: added };
        });
      });
    }).catch(function (e) {
      return { ok: false, msg: "睡眠整理失败：" + ((e && e.message) || e) };
    }).then(function (r) {
      sleepBusy = false;
      return r;
    });
  }
  /* 启动/回前台时调：距上次 > 20h 且空闲 60s 才跑 */
  function sleepMaybe() {
    if (sleepTimer || sleepBusy) return;
    loadMeta().then(function () {
      var last = +META.lastSleep || 0;
      if (last && (Date.now() - last) < SLEEP_GAP) return;
      if (sleepTimer) return;
      sleepTimer = setTimeout(function () {
        sleepTimer = null;
        sleepRun();
      }, 60000);
    });
  }


  /* ================= 主题配色 ================= */
  var GOLD = Math.PI * (3 - Math.sqrt(5));
  function esc2(x) {
    return String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function ownerTxt() {
    var nm = names();
    return { user: nm.me + "的", ash: nm.he + "的", shared: "我们的" };
  }

  var MEMORY_PALETTE = {
    "day": { ash: "#5C6470", shared: "#8A8F96" },
    "night": { ash: "#9DB4D0", shared: "#C9D6E8" },
    "t-pink": { ash: "#C98A94", shared: "#E3B4BC" },
    "t-blue": { ash: "#4F6F8F", shared: "#8FAEC9" },
    "t-green": { ash: "#7A8F5C", shared: "#A8BE8A" },
    "t-vinyl": { ash: "#8FA8C0", shared: "#C9A96E" },
    "t-paper": { ash: "#1F2A3A", shared: "#B5483A" },
    "t-ticket": { ash: "#F1E9D6", shared: "#D8B66A" }
  };
  /* 连线颜色（各主题） */
  var PAL_LINK = {
    "t-green": [122, 143, 92],
    "t-ticket": [201, 169, 110],
    "t-paper": [31, 42, 58],
    "t-vinyl": [201, 169, 110],
    "t-blue": [79, 111, 143],
    "t-pink": [201, 138, 148],
    "day": [120, 124, 132],
    "night": [157, 180, 208]
  };
  var PAL_LINK_A = { "t-green": 0.15, "t-ticket": 0.18, "t-paper": 0.2, "t-vinyl": 0.22, "t-blue": 0.2, "t-pink": 0.2, "day": 0.22, "night": 0.3 };
  /* 中心光晕（仅票根用了暖金，其余走默认混合色） */
  var PAL_GLOW = { "t-ticket": [106, 42, 51] };
  var PAL_GLOW_A = { "t-ticket": 0.30 };
  var THEME_NAME = { "day": "晨光", "night": "深夜玻璃", "t-pink": "软糖", "t-blue": "蓝图", "t-green": "植物手账", "t-vinyl": "午夜黑胶", "t-paper": "旧信纸", "t-ticket": "票根" };

  var PAL = null, SPR = {}, DPR = 2, S = null, OUTLINE = [], MESH = [], DUST3 = [];
  var GYRO = { on: false, x: 0, y: 0 };
  try { GYRO.on = localStorage.getItem("mk.gyro") === "1"; } catch (e) {}
  try {
    window.addEventListener("deviceorientation", function (ev) {
      if (!GYRO.on) return;
      GYRO.x = Math.max(-1, Math.min(1, (ev.gamma || 0) / 45));
      GYRO.y = Math.max(-1, Math.min(1, ((ev.beta || 0) - 45) / 45));
    });
  } catch (e) {}

  function themeId() {
    var b = document.body.classList;
    if (b.contains("night")) return "night";
    if (b.contains("t-pink")) return "t-pink";
    if (b.contains("t-blue")) return "t-blue";
    if (b.contains("t-green")) return "t-green";
    if (b.contains("t-vinyl")) return "t-vinyl";
    if (b.contains("t-paper")) return "t-paper";
    if (b.contains("t-ticket")) return "t-ticket";
    return "day";
  }
  function cssVar(name, fb) {
    try {
      var el = document.getElementById("app") || document.documentElement;
      var v = getComputedStyle(el).getPropertyValue(name).trim();
      if (v) return v;
    } catch (e) {}
    return fb;
  }
  function pc(s, fb) {
    s = String(s == null ? "" : s).trim();
    if (!s) return fb;
    if (s.charAt(0) === "#") {
      if (s.length === 4) s = "#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
      var r = parseInt(s.substr(1, 2), 16), g = parseInt(s.substr(3, 2), 16), b = parseInt(s.substr(5, 2), 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return [r, g, b];
      return fb;
    }
    var m = s.match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/);
    if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
    return fb;
  }
  function rgb(a) { return "rgb(" + a[0] + "," + a[1] + "," + a[2] + ")"; }
  function rgba(a, al) { return "rgba(" + a[0] + "," + a[1] + "," + a[2] + "," + al + ")"; }
  function mixc(a, b, t) {
    return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
  }

  function lumOf(c) {
    function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(a, b) {
    var l1 = lumOf(a), l2 = lumOf(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function ensureContrast(col, bg, minC) {
    var c = col.slice(), guard = 0;
    while (contrast(c, bg) < minC && guard < 12) { c = mixc(c, [0, 0, 0], 0.07); guard++; }
    return c;
  }

  function buildPalette() {
    var th = themeId();
    var P = MEMORY_PALETTE[th] || MEMORY_PALETTE.day;
    var night = (th === "night" || th === "t-vinyl");
    var paper = pc(cssVar("--paper", night ? "#241f19" : "#faf7f2"), night ? [36, 31, 25] : [250, 247, 242]);
    var ink = pc(cssVar("--ink", night ? "#e9dfcd" : "#3a342d"), night ? [233, 223, 205] : [58, 52, 45]);
    var soft = pc(cssVar("--soft", night ? "#a89f90" : "#6a625a"), night ? [168, 159, 144] : [106, 98, 90]);
    var line = pc(cssVar("--line", night ? "#4a423a" : "#d9cdb8"), night ? [74, 66, 58] : [217, 205, 184]);
    var ashC = pc(P.ash, [127, 149, 166]);
    var sharedC = pc(P.shared, [201, 164, 92]);
    if (!night) {
      ashC = ensureContrast(ashC, paper, 2.4);
      sharedC = ensureContrast(sharedC, paper, 2.45);
    }
    /* 双色主题：午夜黑胶 / 旧信纸 / 票根 */
    var dual = (th === "t-vinyl" || th === "t-paper" || th === "t-ticket");
    var accent = pc(cssVar("--accent", "#b08d6a"), [176, 141, 106]);
    var linkC = PAL_LINK[th] || soft;
    var linkA = PAL_LINK_A[th];
    if (linkA == null) linkA = night ? 0.34 : 0.26;
    if (th === "t-green" && !PAL_LINK[th]) linkC = [122, 143, 92];
    if (th === "t-green" && linkA == null) linkA = 0.15;
    var glow = PAL_GLOW[th] || null;
    return {
      id: th, name: THEME_NAME[th] || th, night: night, dual: dual,
      user: accent,
      ash: dual ? ashC : accent,
      shared: dual ? sharedC : accent,
      paper: paper, ink: ink, soft: soft, line: line,
      body: mixc(ink, paper, 0.16),
      bgIn: mixc(paper, [255, 255, 255], night ? 0.05 : (th === "t-ticket" ? 0.05 : 0.5)),
      bgOut: mixc(paper, [0, 0, 0], night ? 0.16 : (th === "t-ticket" ? 0.2 : 0.04)),
      link: linkC, linkA: linkA,
      glow: glow, glowA: glow ? PAL_GLOW_A[th] : 0,
      glowR: th === "t-ticket" ? 0.37 : 0.56,
      haloA: (th === "day" ? 0.21 : (night ? 0.4 : 0.3))
    };
  }

  var CSS = "" +
    ".mk2{position:fixed;left:0;top:0;overflow:hidden;z-index:60;-webkit-tap-highlight-color:transparent;background:var(--m-paper,#f7f4ee)}" +
    ".mk2-bar{position:absolute;left:0;right:0;top:0;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;column-gap:6px;z-index:4;background:transparent;padding:6px 12px 0}" +
    ".mk2-bar .bk{justify-self:start;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border:0;background:transparent;color:var(--m-soft);font-size:20px;font-weight:300;padding:0}" +
    ".mk2-ctr{grid-column:2;justify-self:center;min-width:0;text-align:center}" +
    ".mk2-sub{font-size:11px;line-height:1.3;letter-spacing:.09em;color:var(--m-soft);opacity:.72;margin-top:1px;white-space:nowrap}" +
    ".mk2-rt{grid-column:3;justify-self:end;display:flex;align-items:center}" +
    ".mk2-bar .tt{text-align:center;font-size:15px;font-weight:300;letter-spacing:.32em;text-indent:.32em;color:var(--m-ink);white-space:nowrap}" +
    ".mk2-bar .ad{width:44px;height:44px;display:flex;align-items:center;justify-content:center;border:0;background:transparent;color:var(--m-soft);font-size:22px;font-weight:200;padding:0}" +
    ".mk2-tabs{position:absolute;left:0;right:0;display:flex;justify-content:center;gap:22px;z-index:4}" +
    ".mk2-tabs button{border:0;background:transparent;padding:6px 2px 7px;font-size:12px;font-weight:300;letter-spacing:.14em;color:var(--m-soft);opacity:.75;position:relative;transition:color .3s,opacity .3s}" +
    ".mk2-tabs button::after{content:'';position:absolute;left:0;right:0;bottom:0;height:1px;background:var(--m-line);transform:scaleX(0);transform-origin:center;transition:transform .35s cubic-bezier(.4,0,.2,1)}" +
    ".mk2-tabs button.on{color:var(--m-ink);opacity:1}" +
    ".mk2-tabs button.on::after{transform:scaleX(1)}" +
    ".mk2-hint{position:absolute;left:0;right:0;text-align:center;font-size:10.5px;letter-spacing:.2em;color:var(--m-soft);opacity:.7;z-index:2;pointer-events:none;transition:opacity .4s}" +
    ".mk2-fps{position:absolute;right:8px;bottom:6px;font:10px/1.4 monospace;color:var(--m-soft);opacity:.55;z-index:5;pointer-events:none;letter-spacing:.05em}" +
    ".mk2-card{position:absolute;left:10px;right:10px;z-index:6;transform:translateY(130%);transition:transform .52s cubic-bezier(.22,1.28,.36,1);will-change:transform}" +
    ".mk2-card.on{transform:translateY(0)}" +
    ".mk2-in{background:var(--m-card,rgba(250,247,242,.92));border:1px solid var(--m-border,rgba(255,255,255,.72));border-radius:20px;padding:20px 20px 14px;box-shadow:var(--m-shadow,0 -2px 22px rgba(80,68,54,.16))}" +
    ".mk2-in.bf{-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px)}" +
    ".mk2-in > *{opacity:0;animation:mkUp .46s cubic-bezier(.2,.7,.3,1) forwards}" +
    ".mk2-in > *:nth-child(1){animation-delay:.05s}.mk2-in > *:nth-child(2){animation-delay:.11s}.mk2-in > *:nth-child(3){animation-delay:.18s}.mk2-in > *:nth-child(4){animation-delay:.25s}.mk2-in > *:nth-child(5){animation-delay:.32s}" +
    "@keyframes mkUp{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}" +
    ".mk2-tag{font-size:10.5px;letter-spacing:.26em;color:var(--m-soft);margin-bottom:11px}" +
    ".mk2-in.mk-own{border-color:var(--m-own-line,rgba(255,255,255,.72))}" +
    ".mk2-in.mk-own.user{--m-own-line:var(--m-own-user,rgba(255,255,255,.72))}" +
    ".mk2-in.mk-own.ash{--m-own-line:var(--m-own-ash,rgba(255,255,255,.72))}" +
    ".mk2-in.mk-own.shared{--m-own-line:var(--m-own-shared,rgba(255,255,255,.72))}" +
    ".mk2-in.mk-own.user .mk2-tag{color:var(--m-own-user)}" +
    ".mk2-in.mk-own.ash .mk2-tag{color:var(--m-own-ash)}" +
    ".mk2-in.mk-own.shared .mk2-tag{color:var(--m-own-shared)}" +
    "body.t-day .mk2-tabs button.on::after{background:#1C1C1E;height:2px}" +
    "body.t-day .mk2-tabs button.on{color:#1C1C1E}" +
    ".mk2-h{font-size:17.5px;font-weight:400;letter-spacing:.02em;line-height:1.5;color:var(--m-ink);margin:0 0 9px}" +
    ".mk2-p{font-size:13.5px;font-weight:300;line-height:2;letter-spacing:.03em;color:var(--m-body);margin:0 0 13px;white-space:pre-wrap;word-break:break-word;max-height:32vh;overflow:auto}" +
    ".mk2-meta{font-size:10.5px;font-weight:300;letter-spacing:.16em;color:var(--m-soft);opacity:.9;display:flex;gap:15px;flex-wrap:wrap}" +
    ".mk2-acts{display:flex!important;justify-content:flex-end;align-items:center;gap:18px;padding-top:11px;margin-top:11px;border-top:1px solid var(--m-line);opacity:1!important;animation:none!important;min-height:44px}" +
    ".mk2-acts > *{opacity:1!important;animation:none!important}" +
    ".mk2-acts button{color:var(--m-ink);opacity:.75;font-size:14px;line-height:1}" +
    ".mk2-acts button{width:44px;height:40px;border:0;background:transparent;padding:0;display:flex;align-items:center;justify-content:center;color:var(--m-soft)}" +
    ".mk2-acts button svg{width:17px;height:17px;display:block}" +
    ".mk2-acts button.pinon{color:var(--m-gold)}" +
    ".mk2-edit{display:flex;flex-direction:column;gap:11px}" +
    ".mk2-edit input,.mk2-edit textarea{width:100%;box-sizing:border-box;border:0;border-bottom:1px solid var(--m-line);background:transparent;padding:7px 0;font-size:13.5px;font-weight:300;color:var(--m-body);font-family:inherit;letter-spacing:.03em;outline:none}" +
    ".mk2-edit textarea{min-height:74px;resize:none;line-height:1.9;border:1px solid var(--m-line);border-radius:12px;padding:9px 11px}" +
    ".mk2-pick{display:flex;gap:20px;font-size:12px;font-weight:300;color:var(--m-soft);letter-spacing:.1em}" +
    ".mk2-pick span{padding-bottom:4px;border-bottom:1px solid transparent;transition:.25s;opacity:.75}" +
    ".mk2-pick span.on{color:var(--m-ink);opacity:1;border-bottom-color:var(--m-line)}" +
    ".mk2-row2{display:flex;justify-content:space-between;align-items:center;gap:14px}" +
    ".mk2-save{border:0;background:transparent;font-size:12.5px;font-weight:300;letter-spacing:.16em;color:var(--m-soft);padding:8px 0}" +
    ".mk2-save.p{color:var(--m-accent)}" +
    ".cbar #ms{width:44px;height:44px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;background:transparent;color:var(--accent)}" +
    ".cbar #ms svg{display:block}" +
    ".mk2-bar .tidy{width:auto;padding:0 10px;height:44px;border:0;background:transparent;color:var(--m-soft);font-size:12px;font-weight:300;letter-spacing:.12em}" +
    ".mk2-pend{position:absolute;left:0;right:0;top:0;bottom:0;z-index:8;display:none;background:rgba(0,0,0,.26)}" +
    ".mk2-pend.on{display:block}" +
    ".mk2-pend-in{position:absolute;left:10px;right:10px;bottom:10px;top:86px;display:flex;flex-direction:column;background:var(--m-card);border:1px solid var(--m-border);border-radius:20px;overflow:hidden;box-shadow:var(--m-shadow)}" +
    ".mk2-pend-h{padding:16px 18px 8px;font-size:12px;letter-spacing:.2em;color:var(--m-soft)}" +
    ".mk2-pend-list{flex:1;overflow:auto;padding:0 14px 8px;-webkit-overflow-scrolling:touch}" +
    ".mk2-pend-item{padding:12px 2px;border-top:1px solid var(--m-line)}" +
    ".mk2-pend-tag{font-size:10px;letter-spacing:.2em;color:var(--m-soft);opacity:.9;margin-bottom:5px}" +
    ".mk2-pend-t{font-size:14px;color:var(--m-ink);margin-bottom:4px}" +
    ".mk2-pend-b{font-size:12.5px;font-weight:300;line-height:1.8;color:var(--m-body)}" +
    ".mk2-pend-ev{font-size:10.5px;color:var(--m-soft);opacity:.85;margin-top:6px;line-height:1.6}" +
    ".mk2-pend-a{display:flex;gap:10px;justify-content:flex-end;margin-top:9px}" +
    ".mk2-pend-a button{border:1px solid var(--m-line);background:transparent;color:var(--m-soft);font-size:12px;padding:5px 15px;border-radius:8px}" +
    ".mk2-pend-a button.ok{color:var(--m-accent);border-color:var(--m-accent)}" +
    ".mk2-pend-f{display:flex;gap:10px;padding:10px 14px 14px;border-top:1px solid var(--m-line)}" +
    ".mk2-pend-f button{flex:1;border:1px solid var(--m-line);background:transparent;color:var(--m-accent);font-size:12.5px;padding:9px 0;border-radius:10px}" +
    ".mk2-pend-f button.pri{background:var(--m-accent);color:#fff;border-color:transparent}" +
    ".mk2-pend-e{padding:36px 0;text-align:center;font-size:12px;color:var(--m-soft)}" +
    ".mk2-card{transform-origin:50% 100%;will-change:transform}" +
    ".mk2.card-open #mkCv{transform:scale(.8) translateY(-12px);opacity:.6}" +
    "#mkCv{transition:transform .35s cubic-bezier(.22,1.2,.36,1),opacity .35s}" +
    ".mk2-acts button.arm{color:#B5483A}" +
    ".mk2-in{position:relative}" +
    ".mk2[data-theme=\"t-vinyl\"] .mk2-in{background:transparent;border:1px solid rgba(201,169,110,.5);border-radius:3px;box-shadow:none}" +
    ".mk2[data-theme=\"t-vinyl\"] .mk2-tag{color:#C9A96E}" +
    ".mk2[data-theme=\"t-paper\"] .mk2-in{background:transparent;border:0;border-left:2px solid #1F2A3A;border-radius:0;box-shadow:none;padding-left:16px}" +
    ".mk2[data-theme=\"t-paper\"] .mk2-tag{position:absolute;right:14px;top:12px;border:1px solid #B5483A;color:#B5483A;padding:2px 6px;border-radius:2px;transform:rotate(-4deg);margin:0}" +
    ".mk2[data-theme=\"t-ticket\"] .mk2-in{background:#F1E9D6;border:0;border-radius:4px;color:#2A1A1A;box-shadow:0 8px 20px rgba(0,0,0,.3)}" +
    ".mk2[data-theme=\"t-ticket\"] .mk2-h{color:#2A1A1A}" +
    ".mk2[data-theme=\"t-ticket\"] .mk2-p{color:#3A2018}" +
    ".mk2[data-theme=\"t-ticket\"] .mk2-tag{color:rgba(42,26,26,.7)}" +
    ".mk2[data-theme=\"t-ticket\"] .mk2-meta{color:rgba(58,18,24,.75);border-top:1px dashed rgba(42,26,26,.35);padding-top:9px}" +
    ".mk2[data-theme=\"t-pink\"] .mk2-in{background:#FFFDFD;border:0;border-radius:26px;box-shadow:0 8px 24px rgba(201,138,148,.25)}" +
    ".mk2[data-theme=\"t-blue\"] .mk2-in{background:#fff;border:0;border-radius:0;box-shadow:none;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%);outline:1px solid #4F6F8F;outline-offset:-1px}" +
    ".mk2[data-theme=\"t-green\"] .mk2-in{background:#FAFBF5;border:0;border-left:4px solid #7A8F5C;border-radius:26px 22px 26px 20px;box-shadow:0 6px 18px rgba(47,58,34,.12)}" +
    ".mk2[data-theme=\"day\"] .mk2-in{background:#fff;border:1px solid #E6E8EC;border-radius:22px;box-shadow:0 10px 28px rgba(28,28,30,.12)}" +
    ".mk2[data-theme=\"night\"] .mk2-in{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:18px;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 -2px 26px rgba(0,0,0,.45)}";

  function injectCss() {
    if (document.getElementById("mk2-css")) return;
    var s = document.createElement("style");
    s.id = "mk2-css"; s.textContent = CSS;
    document.head.appendChild(s);
  }

  function safeInset(side) {
    try {
      var d = document.createElement("div");
      d.style.cssText = "position:fixed;left:0;top:0;width:0;height:env(safe-area-inset-" + side + ",0px);visibility:hidden;pointer-events:none";
      document.body.appendChild(d);
      var v = d.getBoundingClientRect().height;
      d.remove();
      if (v > 0) return Math.round(v);
    } catch (e) {}
    var nat = false;
    try { nat = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (e) {}
    if (!nat) return 0;
    return side === "top" ? 40 : 18;
  }

  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOut(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

  function sprite3(owner, r, blur) {
    var b = Math.max(3, Math.min(11, Math.round(r)));
    var key = PAL.id + ":" + owner + ":" + b + ":" + blur;
    if (SPR[key]) return SPR[key];
    var twin = (owner === "shared");
    var dual = !!PAL.dual;
    var pad = b * (0.85 + blur * 0.85) + 2;
    var extra = twin ? b * 0.9 : 0;
    var cssSize = (b + pad + extra) * 2;
    var px = Math.round(cssSize * DPR);
    var c = document.createElement("canvas");
    c.width = c.height = px;
    var g2 = c.getContext("2d");
    var k = px / cssSize;
    var cx = px / 2, cy = px / 2;
    var core = b * k, halo = (b + pad + extra) * k;
    var col = (owner === "shared" && dual) ? PAL.user : (PAL[owner] || PAL.user);
    var cs = col[0] + "," + col[1] + "," + col[2];
    var haloA = (PAL.night ? 0.34 : 0.12) / (1 + blur * 1.4);
    var col2 = dual ? PAL.ash : PAL.shared, cs2 = col2[0] + "," + col2[1] + "," + col2[2];
    var dx = twin ? core * 0.92 : 0;
    function blob(ox, radius, cstr, amp) {
      var g = g2.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, radius);
      g.addColorStop(0, "rgba(" + cstr + "," + amp + ")");
      g.addColorStop(0.55, "rgba(" + cstr + "," + (amp * 0.85).toFixed(3) + ")");
      g.addColorStop(1, "rgba(" + cstr + ",0)");
      g2.fillStyle = g;
      g2.beginPath(); g2.arc(cx + ox, cy, radius, 0, 6.283); g2.fill();
    }
    var gh = g2.createRadialGradient(cx, cy, 0, cx, cy, halo);
    gh.addColorStop(0, "rgba(" + cs + "," + haloA + ")");
    gh.addColorStop(0.35, "rgba(" + cs + "," + (haloA * 0.4).toFixed(3) + ")");
    gh.addColorStop(1, "rgba(" + cs + ",0)");
    g2.fillStyle = gh;
    g2.beginPath(); g2.arc(cx, cy, halo, 0, 6.283); g2.fill();
    if (twin) {
      g2.strokeStyle = "rgba(" + cs + ",.55)";
      g2.lineWidth = Math.max(1, core * 0.16);
      g2.beginPath(); g2.moveTo(cx - dx, cy); g2.lineTo(cx + dx, cy); g2.stroke();
      blob(-dx, core * 0.78, cs, 1);
      blob(dx, core * 0.78, dual ? cs2 : cs, 1);
    } else {
      blob(0, core, cs, 1);
      if (!dual && owner === "ash" && !blur) {
        g2.strokeStyle = "rgba(" + cs + ",.5)";
        g2.lineWidth = 1 * k;
        g2.beginPath(); g2.arc(cx, cy, core * 1.6, 0, 6.283); g2.stroke();
      }
    }
    SPR[key] = { cv: c, size: cssSize };
    return SPR[key];
  }

  function sprite(owner, r) {
    var b = Math.max(3, Math.min(10, Math.round(r)));
    var key = PAL.id + ":" + owner + ":" + b;
    if (SPR[key]) return SPR[key];
    var twin = (owner === "shared");
    var dual = !!PAL.dual;
    var pad = Math.ceil(b * 2.2) + 2;
    var extra = twin ? Math.ceil(b * 0.9) : 0;
    var cssSize = (b + pad + extra) * 2;
    var px = Math.round(cssSize * DPR);
    var c = document.createElement("canvas");
    c.width = c.height = px;
    var g2 = c.getContext("2d");
    var k = px / cssSize;
    var cx = px / 2, cy = px / 2;
    var core = b * k, halo = (b + pad + extra) * k;
    var col = (owner === "shared" && PAL.dual) ? PAL.user : (PAL[owner] || PAL.user);
    var cs = col[0] + "," + col[1] + "," + col[2];
    var haloA = (PAL.haloA == null ? (PAL.night ? 0.4 : 0.3) : PAL.haloA);
    /* 共享：主色 + 副色双点，中间一条短线 */
    var col2 = PAL.dual ? PAL.ash : PAL.shared, cs2 = col2[0] + "," + col2[1] + "," + col2[2];
    var dx = twin ? core * 0.92 : 0;
    function blob(ox, radius, cstr, amp) {
      var g = g2.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, radius);
      g.addColorStop(0, "rgba(" + cstr + "," + amp + ")");
      g.addColorStop(0.5, "rgba(" + cstr + "," + (amp * 0.9).toFixed(3) + ")");
      g.addColorStop(1, "rgba(" + cstr + ",0)");
      g2.fillStyle = g;
      g2.beginPath(); g2.arc(cx + ox, cy, radius, 0, 6.283); g2.fill();
    }
    /* 光晕 */
    var gh = g2.createRadialGradient(cx, cy, 0, cx, cy, halo);
    gh.addColorStop(0, "rgba(" + cs + "," + haloA + ")");
    gh.addColorStop(0.32, "rgba(" + cs + "," + (haloA * 0.36).toFixed(3) + ")");
    gh.addColorStop(1, "rgba(" + cs + ",0)");
    g2.fillStyle = gh;
    g2.beginPath(); g2.arc(cx, cy, halo, 0, 6.283); g2.fill();
    if (twin) {
      /* 中间短连线 */
      g2.strokeStyle = "rgba(" + cs + ",.55)";
      g2.lineWidth = Math.max(1, core * 0.16);
      g2.beginPath();
      g2.moveTo(cx - dx, cy);
      g2.lineTo(cx + dx, cy);
      g2.stroke();
      blob(-dx, core * 0.78, cs, 1);
      blob(dx, core * 0.78, dual ? cs2 : cs, 1);
    } else {
      blob(0, core, cs, 1);
      /* 单色主题：助手 的加一圈细环 */
      if (!dual && owner === "ash") {
        g2.strokeStyle = "rgba(" + cs + ",.5)";
        g2.lineWidth = Math.max(1, core * 0.2);
        g2.beginPath();
        g2.arc(cx, cy, core * 1.5, 0, 6.283);
        g2.stroke();
      }
    }
    SPR[key] = { cv: c, size: cssSize };
    return SPR[key];
  }

  function svgIcon(kind) {
    var S2 = 'fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"';
    if (kind === "pin") return '<svg viewBox="0 0 24 24" ' + S2 + '><path d="M12 4v10"/><path d="M8.5 7.5 12 4l3.5 3.5"/><path d="M5.5 16.5c3.2 1.6 9.8 1.6 13 0"/></svg>';
    if (kind === "edit") return '<svg viewBox="0 0 24 24" ' + S2 + '><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 6.5 17.5 9.5"/></svg>';
    return '<svg viewBox="0 0 24 24" ' + S2 + '><path d="M4 7h16"/><path d="M9.5 7V5.2c0-.7.5-1.2 1.2-1.2h2.6c.7 0 1.2.5 1.2 1.2V7"/><path d="M6.5 7l.8 12.1c0 .5.5.9 1 .9h7.4c.5 0 1-.4 1-.9L17.5 7"/></svg>';
  }

  function open(root, onExit) {
    injectCss();
    load(true).then(function () {
      root = root || document.body;
      var prevBodyBg = document.body.style.background;

      var page = document.createElement("div");
      page.className = "mk2";
      page.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;overflow:hidden;z-index:60";
      page.innerHTML =
        '<canvas id="mkCv" style="position:absolute;left:0;top:0;display:block"></canvas>' +
        '<div class="mk2-bar"><button class="bk" id="mkBack">‹</button><div class="mk2-ctr"><div class="tt">记忆</div><div class="mk2-sub" id="mkCoreN"></div></div><div class="mk2-rt"><button class="tidy" id="mkClean">清理</button><button class="tidy" id="mkTidy">整理<i id="mkTidyN" style="display:none;font-style:normal;margin-left:3px;font-size:10px;letter-spacing:0">0</i></button><button class="ad" id="mkAdd">＋</button></div></div>' +
        '<div class="mk2-tabs"><button data-f="all" class="on">全部</button><button data-f="user">' + esc2(names().me) + '的</button><button data-f="ash">' + esc2(names().he) + '的</button><button data-f="shared">我们的</button></div>' +
        '<div class="mk2-hint" id="mkHint">拖动旋转 · 轻点查看</div>' +
        '<div class="mk2-fps" id="mkFps"></div>' +
        '<div class="mk2-card" id="mkCard"></div>' +
        '<div class="mk2-pend" id="mkPend"><div class="mk2-pend-in"><div class="mk2-pend-h">待确认</div><div class="mk2-pend-list" id="mkPendList"></div><div class="mk2-pend-f"><button id="mkPendAll">全部收下</button><button id="mkPendNo">全部忽略</button><button id="mkPendClose" class="pri">关闭</button></div></div></div>';
      root.appendChild(page);

      var cvs = page.querySelector("#mkCv");
      var card = page.querySelector("#mkCard");
      var hint = page.querySelector("#mkHint");
      var fpsEl = page.querySelector("#mkFps");
      function dbgGet() { try { return localStorage.getItem("mk.fps") === "1"; } catch (e) { return false; } }
      function dbgSet(v) { try { localStorage.setItem("mk.fps", v ? "1" : "0"); } catch (e) {} }
      var DBG = { mkFps: dbgGet() };
      fpsEl.style.display = DBG.mkFps ? "" : "none";
      var tabsEl = page.querySelector(".mk2-tabs");
      var barEl = page.querySelector(".mk2-bar");
      var ctx = cvs.getContext("2d", { alpha: false });

      var dots = [], LINK = [], dust = null;
      var filter = "all", cardGen = 0, visible = true, idle = false, lastTouch = 0;
      var bgCache = null;

      PAL = buildPalette();
      document.body.style.background = rgb(PAL.paper);

      S = {
        w: 0, h: 0, cx: 0, cy: 0, R: 0,
        yaw: 0, pitch: 0, vy: 0, vp: 0, holdT: 0,
        drag: false, lx: 0, ly: 0, moved: 0, mx: -999, my: -999, downP: null, downT: 0,
        sel: null, ripples: [], waves: [], fly: null, t0: performance.now(), raf: 0, beat: -1, pulse: 0, coreDot: null, zoom: 1
      };

      /* 把主题色注入到页面，供 CSS 使用 */
      function applyPalette() {
        var p = page.style;
        p.setProperty("--m-paper", rgb(PAL.paper));
        p.setProperty("--m-ink", rgb(PAL.ink));
        p.setProperty("--m-body", rgb(PAL.body));
        p.setProperty("--m-soft", rgb(PAL.soft));
        p.setProperty("--m-line", PAL.night ? rgba(mixc(PAL.line, [255, 255, 255], 0.2), 0.16) : rgb(PAL.line));
        p.setProperty("--m-accent", rgb(PAL.user));
        p.setProperty("--m-gold", rgb(PAL.shared));
        p.setProperty("--m-own-user", rgb(PAL.user));
        p.setProperty("--m-own-ash", rgb(PAL.ash));
        p.setProperty("--m-own-shared", rgb(PAL.shared));
        p.setProperty("--m-card", rgba(PAL.paper, 0.92));
        p.setProperty("--m-border", PAL.night ? "rgba(255,255,255,.1)" : "rgba(255,255,255,.72)");
        p.setProperty("--m-shadow", PAL.night ? "0 -2px 26px rgba(0,0,0,.45)" : "0 -2px 22px rgba(80,68,54,.16)");
        document.body.style.background = rgb(PAL.paper);
        page.setAttribute("data-theme", PAL.id);
      }

      function resize() {
        var w = Math.round(window.innerWidth || document.documentElement.clientWidth || 360);
        var h = Math.round(window.innerHeight || document.documentElement.clientHeight || 640);
        DPR = Math.min(window.devicePixelRatio || 1, 2);
        page.style.width = w + "px";
        page.style.height = h + "px";
        cvs.style.width = w + "px";
        cvs.style.height = h + "px";
        cvs.width = Math.round(w * DPR);
        cvs.height = Math.round(h * DPR);
        S.w = w; S.h = h;
        S.cx = w / 2; S.cy = h * 0.47;
        S.R = Math.min(w * 0.92, h * 0.66) * 0.40;
        var st = safeInset("top"), sb = safeInset("bottom");
        var padTop = Math.max(8, st);
        barEl.style.boxSizing = "border-box";
        barEl.style.paddingTop = padTop + "px";
        barEl.style.height = (padTop + 64) + "px";
        tabsEl.style.top = (padTop + 62) + "px";
        hint.style.bottom = (16 + sb) + "px";
        card.style.bottom = (10 + sb) + "px";
        bgCache = null;
        dust = null;
        if (dots.length) buildDustLayer(S.rest || 0);
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      }
      applyPalette();
      resize();
      window.addEventListener("resize", resize);

      /* 主题变化 → 重读颜色、清精灵缓存、重建背景/星尘 */
      var lastTheme = PAL.id;
      var mo = new MutationObserver(function () {
        var t = themeId();
        if (t === lastTheme) return;
        lastTheme = t;
        PAL = buildPalette();
        SPR = {};
        applyPalette();
        bgCache = null;
        dust = null;
        if (dots.length) buildDustLayer(S.rest || 0);
        if (S.sel) renderCard(S.sel.m);
      });
      try { mo.observe(document.body, { attributes: true, attributeFilter: ["class"] }); } catch (e) {}

      var CAP_N = 80;
      function updateCoreN() {
        var el = page.querySelector("#mkCoreN");
        if (el) el.textContent = "核心 " + coreCount() + "/" + CORE_CAP;
      }

      function build() {
        var all = LIST.filter(function (m) { return m.status !== "superseded"; });
        var show = all;
        if (all.length > CAP_N) {
          show = all.slice().sort(function (a, b) {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return (b.score - a.score) || (b.created - a.created);
          }).slice(0, CAP_N);
        }
        /* ===== 全体混撒 + 泊松圆盘采样（一次性，不每帧算） ===== */
        function heartPt(t) {
          var hx = 16 * Math.pow(Math.sin(t), 3) / 17;
          var hy = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17;
          return [hx, hy];
        }
        var TW = 1.88;                       /* 心宽 ≈ 1.88 单位 */
        var MIN_D = TW * 0.09;               /* 最小间距：心宽的 9% */
        var MIN_D2 = TW * 0.06;              /* 放宽：6% */
        var CORE_R = TW * 0.118;             /* 核心菱形的半径（拉开，避免四个挤成一团） */
        var CORE_CLEAR = TW * 0.185;         /* 其他点离核心中心至少 18.5% */
        var TIP_Y = 0.92;                    /* 心尖：底部 8% 高度内最多 1 个 */
        var T_THICK = 0.35;

        var pts = [];                        /* 已接受的点（含核心） */
        function far(p, d) {
          for (var k = 0; k < pts.length; k++) {
            var dx = p[0] - pts[k][0], dy = p[1] - pts[k][1], dz = p[2] - pts[k][2];
            if (dx * dx + dy * dy + dz * dz < d * d) return false;
          }
          return true;
        }
        function cand() {
          var t = Math.random() * 6.283185;
          var hp = heartPt(t);
          var hx = hp[0], hy = hp[1];
          var surface = Math.random() < 0.7;
          var c, rho;
          if (surface) {
            var jr = 1 - Math.random() * 0.06;
            c = jr;
            rho = Math.min(1, Math.sqrt(hx * hx * 0.92 + hy * hy * 0.80)) * c;
          } else {
            c = 0.15 + Math.random() * 0.7;
            rho = Math.min(1, Math.sqrt(hx * hx * 0.92 + hy * hy * 0.80)) * c;
          }
          var x = hx * c, y = -(hy * c);
          var z = (Math.random() * 2 - 1) * T_THICK * Math.sqrt(Math.max(0, 1 - rho * rho));
          return [x, y, z];
        }
        var dotsArr = [];
        function mkDot(m, p) {
          return {
            m: m, x: p[0], y: p[1], z: p[2],
            ph: Math.random() * 6.283,
            px: S.cx, py: S.cy, sz: 3, a: 0, depth: .5, fade: 1, target: 1
          };
        }
        /* 1) 核心 4 个：中央小菱形 */
        var coresM = show.filter(function (m) { return m.kind === "core"; });
        var DIA = [[0, -CORE_R], [CORE_R, 0], [0, CORE_R], [-CORE_R, 0]];
        coresM.forEach(function (m, k) {
          var dp = DIA[k % 4];
          var p = [dp[0], dp[1], (Math.random() * 2 - 1) * 0.03];
          pts.push(p);
          dotsArr.push(mkDot(m, p));
        });
        /* 2) 其余点：整颗心混撒，泊松排斥 */
        var rest = show.filter(function (m) { return m.kind !== "core"; });
        var tipUsed = 0;
        rest.forEach(function (m) {
          var okP = null;
          for (var pass = 0; pass < 2 && !okP; pass++) {
            var dmin = pass === 0 ? MIN_D : MIN_D2;
            for (var tr = 0; tr < 30; tr++) {
              var p = cand();
              /* 心尖留空 */
              if (p[1] > TIP_Y && tipUsed >= 1) continue;
              /* 离核心中心太近不要 */
              if (Math.sqrt(p[0] * p[0] + p[1] * p[1]) < CORE_CLEAR && coresM.length) continue;
              /* 我们的：贴心沟，x 收窄，z 随机 */
              if (m.owner === "shared") {
                p[0] = (Math.random() * 2 - 1) * 0.20;
                p[2] = (Math.random() * 2 - 1) * T_THICK * 0.8;
              }
              if (far(p, dmin)) { okP = p; break; }
            }
          }
          if (!okP) okP = cand();
          if (okP[1] > TIP_Y) tipUsed++;
          pts.push(okP);
          dotsArr.push(mkDot(m, okP));
        });
        dots = dotsArr;
        /* 心形轮廓采样点（跟着心跳缩放） */
        OUTLINE = [];
        for (var oi = 0; oi < 90; oi++) {
          var ot = oi / 90 * 6.283185;
          var op = heartPt(ot);
          OUTLINE.push([op[0], op[1]]);
        }
        /* 核心点：每拍依次亮起 */
        dots.forEach(function (d3, di) { if (d3.m.kind === "core") d3.coreSeq = di; });
        /* 3D 网格壳：纬度环 + 经线，随深度淡出 */
        MESH = [];
        var T3 = 0.35;
        for (var li = 1; li <= 6; li++) {
          var u = li / 6, ring = [], ringB = [];
          for (var ai = 0; ai <= 48; ai++) {
            var at = ai / 48 * 6.283185;
            var hx2 = 16 * Math.pow(Math.sin(at), 3) / 17 * u;
            var hy2 = (13 * Math.cos(at) - 5 * Math.cos(2 * at) - 2 * Math.cos(3 * at) - Math.cos(4 * at)) / 17 * u;
            var zz2 = T3 * Math.sqrt(Math.max(0, 1 - u * u));
            ring.push([hx2, -hy2, zz2]);
            ringB.push([hx2, -hy2, -zz2]);
          }
          MESH.push(ring); MESH.push(ringB);
        }
        for (var mi = 0; mi < 4; mi++) {
          var th2 = mi / 4 * 6.283185, line1 = [];
          for (var vi = 0; vi <= 20; vi++) {
            var vv = vi / 20;
            var hx3 = 16 * Math.pow(Math.sin(th2), 3) / 17 * vv;
            var hy3 = (13 * Math.cos(th2) - 5 * Math.cos(2 * th2) - 2 * Math.cos(3 * th2) - Math.cos(4 * th2)) / 17 * vv;
            var zz3 = T3 * Math.sqrt(Math.max(0, 1 - vv * vv));
            line1.push([hx3, -hy3, zz3]);
          }
          MESH.push(line1);
        }
        /* 300 粒 3D 尘埃 */
        DUST3 = [];
        for (var di2 = 0; di2 < 150; di2++) {
          var du = Math.random() * 2 - 1, dth = Math.random() * 6.283185;
          var drr = Math.sqrt(Math.max(0, 1 - du * du)) * (1.0 + Math.random() * 0.2);
          var jx3 = (Math.random() * 2 - 1) * 0.06, jy3 = (Math.random() * 2 - 1) * 0.06;
          DUST3.push([Math.cos(dth) * drr + jx3, du * 1.02 + jy3, Math.sin(dth) * drr]);
        }
        S.rest = all.length - show.length;
        /* 亮度 / 淡忘标记 / episode 吸附 */
        var nowT = Date.now();
        var byId = {}, tagHost = {};
        dots.forEach(function (d) { byId[d.m.id] = d; });
        dots.forEach(function (d) {
          if ((d.m.kind || "fact") === "episode") return;
          (d.m.tags || []).forEach(function (t) { if (t && !tagHost[t]) tagHost[t] = d; });
        });
        dots.forEach(function (d) {
          var h = halfDays(d.m);
          d.rec = h ? recencyOf(d.m, nowT) : 1;
          d.dormant = !!(h && d.rec < 0.05 && (+d.m.recallCount || 0) < 2 && (+d.m.score || 3) <= 3 && !d.m.pinned);
        });
        dots.forEach(function (d) {
          if ((d.m.kind || "fact") !== "episode") return;
          var host = null, i2;
          var lk = d.m.links || [];
          for (i2 = 0; i2 < lk.length; i2++) { if (byId[lk[i2]] && byId[lk[i2]] !== d) { host = byId[lk[i2]]; break; } }
          if (!host) {
            var tg = d.m.tags || [];
            for (i2 = 0; i2 < tg.length; i2++) { if (tagHost[tg[i2]] && tagHost[tg[i2]] !== d) { host = tagHost[tg[i2]]; break; } }
          }
          if (!host) return;
          var dx = host.x - d.x, dy = host.y - d.y, dz = host.z - d.z;
          var ln = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
          d.x = host.x - dx / ln * 0.17;
          d.y = host.y - dy / ln * 0.17;
          d.z = host.z - dz / ln * 0.17;
          d.attach = host.m.id;
        });
        buildLinks();
        buildDustLayer(S.rest);
        updateCoreN();
      }

      function buildLinks() {
        LINK = [];
        var n = dots.length, K = 3, cand = [];
        for (var i = 0; i < n; i++) {
          var arr = [];
          for (var j = 0; j < n; j++) {
            if (i === j) continue;
            var dx = dots[i].x - dots[j].x, dy = dots[i].y - dots[j].y, dz = dots[i].z - dots[j].z;
            arr.push([dx * dx + dy * dy + dz * dz, j]);
          }
          arr.sort(function (a, b) { return a[0] - b[0]; });
          for (var k = 0; k < Math.min(K, arr.length); k++) {
            if (arr[k][0] < 1.1) cand.push({ i: i, j: arr[k][1], d: Math.sqrt(arr[k][0]) });
          }
        }
        cand.sort(function (a, b) { return a.d - b.d; });
        LINK = cand.slice(0, 100);
      }

      function buildDustLayer(rest) {
        if (!rest || rest <= 0 || !S.w) { dust = null; return; }
        var c = document.createElement("canvas");
        c.width = Math.round(S.w * DPR);
        c.height = Math.round(S.h * DPR);
        var g = c.getContext("2d");
        g.setTransform(DPR, 0, 0, DPR, 0, 0);
        var arr = [], cnt = Math.min(rest * 2, 160), seed = 7;
        function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
        for (var k = 0; k < cnt; k++) {
          var u = rnd() * 2 - 1, th = rnd() * 6.283;
          var rr = Math.sqrt(Math.max(0, 1 - u * u));
          arr.push({ x: Math.cos(th) * rr, y: u, z: Math.sin(th) * rr });
        }
        var dustCol = PAL.night ? mixc(PAL.soft, [255, 255, 255], 0.25) : PAL.soft;
        /* 夜间把尘埃调暗，避免显得杂 */
        var baseA = PAL.night ? 0.05 : 0.06;
        for (var i = 0; i < arr.length; i++) {
          var p = arr[i], d2 = (p.z + 1) / 2;
          g.globalAlpha = baseA + (PAL.night ? 0.1 : 0.13) * d2;
          g.fillStyle = rgb(dustCol);
          g.beginPath();
          g.arc(S.cx + p.x * S.R * 0.96, S.cy + p.y * S.R * 0.96, 0.8 + d2 * 0.7, 0, 6.283);
          g.fill();
        }
        dust = { cv: c };
      }

      /* ---------- 交互 ---------- */
      function pos(e) {
        var r = cvs.getBoundingClientRect();
        var t = (e.touches && e.touches[0]) || e;
        return { x: t.clientX - r.left, y: t.clientY - r.top };
      }
      cvs.addEventListener("pointerdown", function (e) {
        var p = pos(e);
        S.drag = true; S.lx = p.x; S.ly = p.y; S.mx = p.x; S.my = p.y;
        S.moved = 0; S.downP = p; S.downT = performance.now();
        S.vy = S.vp = 0; S.fly = null;
        lastTouch = performance.now(); idle = false;
        if (cvs.setPointerCapture && e.pointerId != null) { try { cvs.setPointerCapture(e.pointerId); } catch (er) {} }
      });
      cvs.addEventListener("pointermove", function (e) {
        var p = pos(e);
        S.mx = p.x; S.my = p.y;
        lastTouch = performance.now(); idle = false;
        if (!S.drag) return;
        var dx = p.x - S.lx, dy = p.y - S.ly;
        S.moved += Math.abs(dx) + Math.abs(dy);
        S.yaw += dx * 0.0062;
        S.pitch = Math.max(-1.25, Math.min(1.25, S.pitch + dy * 0.005));
        S.vy = dx * 0.0006;
        S.vp = dy * 0.0004;
        S.lx = p.x; S.ly = p.y;
        if (e.cancelable) e.preventDefault();
      });
      function endDrag() {
        if (!S.drag) return;
        S.drag = false; S.mx = S.my = -999;
        lastTouch = performance.now();
        if (S.moved < 10 && performance.now() - S.downT < 500) tap(S.downP);
      }
      /* 双指缩放 0.8 ~ 1.4 */
      var pinch0 = 0, zoom0 = 1;
      function tdist(e) {
        var a = e.touches[0], b = e.touches[1];
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      }
      cvs.addEventListener("touchstart", function (e) {
        if (e.touches.length === 2) { pinch0 = tdist(e); zoom0 = S.zoom || 1; }
      }, { passive: true });
      cvs.addEventListener("touchmove", function (e) {
        if (e.touches.length === 2 && pinch0) {
          var z = zoom0 * tdist(e) / pinch0;
          S.zoom = Math.max(0.8, Math.min(1.4, z));
          if (e.cancelable) e.preventDefault();
        }
      }, { passive: false });
      cvs.addEventListener("touchend", function () { pinch0 = 0; });
      cvs.addEventListener("pointerup", endDrag);
      cvs.addEventListener("pointercancel", endDrag);
      cvs.addEventListener("pointerleave", function () { S.mx = S.my = -999; });

      function tap(at) {
        var best = null, bz = -9;
        for (var i = 0; i < dots.length; i++) {
          var d = dots[i];
          if (d.a < .15) continue;
          var dd = Math.hypot(d.px - at.x, d.py - at.y);
          if (dd < Math.max(24, d.sz + 18) && d.depth > bz) { bz = d.depth; best = d; }
        }
        if (best) select(best); else closeCard();
      }

      function select(d) {
        S.sel = d;
        d.popT = performance.now();
        S.ripples.push({ x: d.px, y: d.py, r: d.sz, a: 1 });
        var z1 = Math.sqrt(d.x * d.x + d.z * d.z);
        var ty = Math.atan2(d.x, d.z);
        var tp = Math.atan2(d.y, z1 || 0.0001);
        var delta = ty - S.yaw;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        S.fly = { y0: S.yaw, y1: S.yaw + delta, p0: S.pitch, p1: tp, t0: performance.now(), dur: 620 };
        S.vy = S.vp = 0;
        renderCard(d.m);
        page.classList.add("card-open");
        var g = ++cardGen;
        setTimeout(function () {
          if (g === cardGen && S.sel === d) { card.classList.add("on"); hint.style.opacity = 0; }
        }, 60);
        lastTouch = performance.now(); idle = false;
      }
      function closeCard() {
        cardGen++;
        page.classList.remove("card-open");
        card.classList.remove("on");
        S.sel = null;
        hint.style.opacity = 1;
      }
      function fmt(ts) {
        var d = new Date(ts);
        return d.getFullYear() + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
      }
      function renderCard(m) {
        card.innerHTML = '<div class="mk2-in bf mk-own ' + (m.owner || "user") + '">' +
          '<div class="mk2-tag">' + ownerTxt()[m.owner] + (m.kind === "core" ? " · 核心" : (m.kind === "episode" ? " · 片段" : "")) + (isDormant(m) ? " · 已淡忘" : "") + (m.pinned ? " · 置顶" : "") + '</div>' +
          '<h2 class="mk2-h"></h2>' +
          '<p class="mk2-p"></p>' +
          '<div id="mSrcBox" style="font-size:12px;color:#8a909a;margin:2px 0 6px;line-height:1.5"></div>' +
          '<div class="mk2-meta"><span>' + fmt(m.created) + '</span><span>' + (m.source === "call" ? "通话" : "聊天") + '</span><span>提及 ' + m.hits + ' 次</span><span>重要度 ' + m.score + '</span></div>' +
          '<div class="mk2-acts">' +
          '<button class="' + (m.pinned ? "pinon" : "") + '" id="aPin" aria-label="置顶">' + svgIcon("pin") + '</button>' +
          '<button class="' + (m.kind === "core" ? "pinon" : "") + '" id="aCore" aria-label="设为核心" style="font-size:15px;line-height:1">★</button>' +
          (isDormant(m) ? '<button id="aWake" aria-label="唤醒" style="font-size:14px;line-height:1">↺</button>' : '') +
          '<button id="aEdit" aria-label="编辑">' + svgIcon("edit") + '</button>' +
          '<button id="aDel" aria-label="删除">' + svgIcon("del") + '</button>' +
          '</div></div>';
        card.querySelector(".mk2-h").textContent = m.title || "（无标题）";
        card.querySelector(".mk2-p").textContent = m.body || (m.title ? "没有更多内容" : "");
        var _sb = card.querySelector("#mSrcBox");
        if (_sb) {
          var _li = "\u5c42\u7ea7 " + (LAYER_TXT[layerOf(m)] || "\u6613\u53d8");
          if (m.edited) _li += " \u00b7 \u5df2\u4fee\u6539";
          if (Array.isArray(m.src) && m.src.length) _li += " \u00b7 \u6765\u6e90 " + m.src.length + " \u6761\u6d88\u606f";
          else if (m.needFill) _li += " \u00b7 \u6765\u6e90\u5f85\u8865\u5168";
          _sb.innerHTML = esc2(_li) + (Array.isArray(m.src) && m.src.length ? ' <button id="aSrc" style="border:0;background:transparent;color:var(--accent);font-size:12px;padding:0 4px">\u770b\u539f\u6587</button>' : '');
          var _as = card.querySelector("#aSrc");
          if (_as) _as.onclick = function () {
            expand(m.id).then(function (r) {
              if (!r.ok || !r.msgs.length) { _sb.textContent = "\u539f\u6587\u5df2\u4e0d\u5728\u672c\u5730\u804a\u5929\u8bb0\u5f55\u91cc\uff08\u53ef\u80fd\u88ab\u622a\u65ad\uff09"; return; }
              var oldD = document.getElementById("srcDlg");
              if (oldD && oldD.parentNode) oldD.parentNode.removeChild(oldD);
              var box = document.createElement("div");
              box.id = "srcDlg";
              box.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(20,22,26,.62);display:flex;align-items:center;justify-content:center;padding:18px;box-sizing:border-box;";
              var lines = r.msgs.map(function (x) {
                return '<div style="padding:6px 8px;margin:5px 0;border-radius:8px;background:#f0f2f5;font-size:12px;line-height:1.5"><b>' + (x.role === "user" ? "\u5979" : "\u6211") + '</b> \u00b7 ' + esc2(x.text) + '</div>';
              }).join("");
              box.innerHTML = '<div style="background:#fbfbfc;color:#3d414a;border-radius:16px;padding:14px;max-width:420px;width:100%;max-height:74vh;overflow:auto;font-size:13px"><b>\u539f\u6587\uff08' + r.msgs.length + ' \u6761\uff09</b>' + lines + '<div style="margin-top:10px;text-align:right"><button id="srcClose" style="border:0;border-radius:10px;padding:9px 18px;font-size:13px;background:#4a4f59;color:#fff">\u5173\u95ed</button></div></div>';
              document.body.appendChild(box);
              box.querySelector("#srcClose").onclick = function () { if (box.parentNode) box.parentNode.removeChild(box); };
              box.onclick = function (ev) { if (ev.target === box && box.parentNode) box.parentNode.removeChild(box); };
            });
          };
        }
        card.querySelector("#aPin").onclick = function () { togglePin(m.id); save(); renderCard(m); };
        var _wk = card.querySelector("#aWake");
        if (_wk) _wk.onclick = function () {
          wake(m.id);
          build();
          renderCard(m);
          hint.style.opacity = 1;
          hint.textContent = "已唤醒，重新亮起来了";
          setTimeout(function () { hint.style.opacity = 0.7; hint.textContent = "拖动旋转 · 轻点查看"; }, 2400);
        };
        card.querySelector("#aCore").onclick = function () {
          var r = setCore(m.id, m.kind !== "core");
          if (!r.ok) { hint.style.opacity = 1; hint.textContent = r.msg || "设不了"; setTimeout(function () { hint.style.opacity = 0.7; hint.textContent = "拖动旋转 · 轻点查看"; }, 3000); return; }
          build(); renderCard(m); updateCoreN();
        };
        var delBtn = card.querySelector("#aDel"), delArm = 0, delTimer = 0;
        delBtn.onclick = function () {
          if (!delArm) {
            delArm = 1;
            delBtn.classList.add("arm");
            delBtn.setAttribute("aria-label", "再点一次确认删除");
            clearTimeout(delTimer);
            delTimer = setTimeout(function () { delArm = 0; delBtn.classList.remove("arm"); }, 3000);
            return;
          }
          clearTimeout(delTimer);
          remove(m.id); save(); closeCard(); build();
        };
        card.querySelector("#aEdit").onclick = function () { renderEdit(m); };
      }
      function renderEdit(m) {
        card.innerHTML = '<div class="mk2-in bf"><div class="mk2-edit">' +
          '<input id="eT" maxlength="24" placeholder="标题">' +
          '<textarea id="eB" placeholder="内容"></textarea>' +
          '<div class="mk2-pick" id="eO"><span data-o="user">我的</span><span data-o="ash">TA 的</span><span data-o="shared">我们的</span></div>' +
          '<div class="mk2-pick" id="eS"><span data-s="1">1</span><span data-s="2">2</span><span data-s="3">3</span><span data-s="4">4</span><span data-s="5">5</span></div>' +
          '<div class="mk2-row2"><button class="mk2-save" id="eC">取消</button><button class="mk2-save p" id="eOk">保存</button></div>' +
          '</div></div>';
        var ti = card.querySelector("#eT"), bi = card.querySelector("#eB");
        ti.value = m.title; bi.value = m.body;
        var owner = m.owner, score = m.score;
        function paint() {
          [].forEach.call(card.querySelectorAll("#eO span"), function (s) { s.classList.toggle("on", s.getAttribute("data-o") === owner); });
          [].forEach.call(card.querySelectorAll("#eS span"), function (s) { s.classList.toggle("on", +s.getAttribute("data-s") === score); });
        }
        paint();
        card.querySelector("#eO").onclick = function (e) {
          var t = e.target.closest("span"); if (!t) return;
          owner = t.getAttribute("data-o"); paint();
        };
        card.querySelector("#eS").onclick = function (e) {
          var t = e.target.closest("span"); if (!t) return;
          score = +t.getAttribute("data-s"); paint();
        };
        card.querySelector("#eC").onclick = function () { renderCard(m); };
        card.querySelector("#eOk").onclick = function () {
          update(m.id, { title: ti.value, body: bi.value, owner: owner, score: score });
          save(); renderCard(m);
        };
      }

      var pendEl = page.querySelector("#mkPend");
      var pendList = page.querySelector("#mkPendList");
      var tideBtn = page.querySelector("#mkTidy");
      var tidyBusy = false;

      function updateBadge() {
        var n = (PENDING || []).length;
        var el = page.querySelector("#mkTidyN");
        if (!el) return;
        el.style.display = n ? "inline" : "none";
        el.textContent = n > 99 ? "99" : n;
      }

      function renderPending() {
        updateBadge();
        var ot = ownerTxt();
        if (!PENDING || !PENDING.length) {
          pendList.innerHTML = '<div class="mk2-pend-e">没有待确认的记忆</div>';
          return;
        }
        pendList.innerHTML = PENDING.map(function (it, i) {
          return '<div class="mk2-pend-item" data-i="' + i + '">' +
            '<div class="mk2-pend-tag">' + esc2(ot[it.owner]) + (it.score ? ' · ' + it.score : '') + '</div>' +
            '<div class="mk2-pend-t">' + esc2(it.title) + '</div>' +
            '<div class="mk2-pend-b">' + esc2(it.body) + '</div>' +
            (it.proposal ? '<div class="mk2-pend-ev">提案：' + (it.proposal.type === "merge" ? "合并" : (it.proposal.type === "promote" ? "提炼成事实" : "处理冲突")) + " " + ((it.proposal.targets || []).length) + ' 条</div>' : '') +
            (it.evidence ? '<div class="mk2-pend-ev">依据：' + esc2(it.evidence) + '</div>' : '') +
            '<div class="mk2-pend-a"><button data-act="no">忽略</button><button data-act="ok" class="ok">收下</button></div>' +
            '</div>';
        }).join('');
      }

      function openPending() {
        loadPending().then(function () { renderPending(); pendEl.classList.add("on"); });
      }
      function acceptOne(i) {
        var it = PENDING[i];
        if (!it) return;
        var rr = add({ title: it.title, body: it.body, owner: it.owner, score: it.score, source: it.source, evidence: it.evidence, kind: it.kind, tags: it.tags, mood: it.mood, date: it.date, links: it.links, src: it.src });
        if (it.proposal) applyProposal(it.proposal, rr && rr.item ? rr.item.id : null);
        save();
        PENDING.splice(i, 1);
        savePending();
        build();
        renderPending();
      }

      pendList.onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        var item = e.target.closest(".mk2-pend-item");
        var i = item ? +item.getAttribute("data-i") : -1;
        if (i < 0) return;
        if (b.getAttribute("data-act") === "ok") acceptOne(i);
        else Promise.resolve(ignoreAt(i)).then(function () { renderPending(); });
      };
      page.querySelector("#mkPendAll").onclick = function () {
        PENDING.slice().forEach(function (it) {
          var rr2 = add({ title: it.title, body: it.body, owner: it.owner, score: it.score, source: it.source, evidence: it.evidence, kind: it.kind, tags: it.tags, mood: it.mood, date: it.date, links: it.links, src: it.src });
          if (it.proposal) applyProposal(it.proposal, rr2 && rr2.item ? rr2.item.id : null);
        });
        save();
        PENDING = [];
        savePending();
        build();
        renderPending();
      };
      page.querySelector("#mkPendNo").onclick = function () {
        ignoreAll().then(function () { renderPending(); });
      };
      page.querySelector("#mkPendClose").onclick = function () { pendEl.classList.remove("on"); };

      var cleanBtn = page.querySelector("#mkClean");
      var cleanArmed = false, cleanTimer = null;
      cleanBtn.onclick = function () {
        if (!cleanArmed) {
          var g = scanDupes();
          if (!g.length) {
            hint.style.opacity = 1;
            hint.textContent = "没有重复的记忆";
            return;
          }
          var cut = 0;
          g.forEach(function (x) { cut += x.length - 1; });
          hint.style.opacity = 1;
          hint.textContent = "发现 " + g.length + " 组重复（可减 " + cut + " 条），再点一次确认合并";
          cleanArmed = true;
          cleanBtn.textContent = "确认";
          cleanTimer = setTimeout(function () {
            cleanArmed = false;
            cleanBtn.textContent = "清理";
          }, 4500);
          return;
        }
        clearTimeout(cleanTimer);
        cleanArmed = false;
        cleanBtn.textContent = "清理";
        var r = mergeDupes();
        build();
        hint.style.opacity = 1;
        hint.textContent = "已合并 " + r.groups + " 组，减少 " + r.removed + " 条，现在 " + LIST.length + " 条";
      };

      tideBtn.onclick = function () {
        if (tidyBusy) return;
        if ((PENDING || []).length >= PEND_CAP) {
          hint.style.opacity = 1;
          hint.textContent = "待确认已满 " + PEND_CAP + " 条，先收下或忽略一些";
          renderPending();
          pendEl.classList.add("on");
          return;
        }
        tidyBusy = true;
        tideBtn.textContent = "…";
        hint.style.opacity = 1;
        hint.textContent = "正在整理新对话";
        tidy({ manual: true }).then(function (r) {
          renderPending();
          if (!r.ok) {
            hint.textContent = r.msg || "没有新内容可整理";
            return;
          }
          var s2 = "读了 " + r.rounds + " 轮新对话，生成 " + r.gen + " 条，去重丢弃 " + r.dup + " 条";
          if (r.added) s2 += "，进待确认 " + r.added + " 条";
          if (r.cap) s2 += "（超上限 " + r.cap + " 条）";
          hint.textContent = s2;
          if (PENDING && PENDING.length) pendEl.classList.add("on");
        }).catch(function (e) {
          hint.textContent = "整理失败：" + ((e && e.message) || e);
        }).then(function () {
          tidyBusy = false;
          tideBtn.textContent = "整理";
          updateBadge();
          setTimeout(function () { hint.style.opacity = 0.7; hint.textContent = "拖动旋转 · 轻点查看"; }, 5200);
        });
      };

      (function () {
        var tt = page.querySelector(".mk2-bar .tt"), taps = 0, ttimer = 0;
        if (!tt) return;
        tt.style.pointerEvents = "auto";
        tt.onclick = function () {
          clearTimeout(ttimer);
          taps++;
          ttimer = setTimeout(function () { taps = 0; }, 1200);
          if (taps >= 5) {
            taps = 0;
            DBG.mkFps = !DBG.mkFps;
            dbgSet(DBG.mkFps);
            fpsEl.style.display = DBG.mkFps ? "" : "none";
            hint.style.opacity = 1;
            hint.textContent = DBG.mkFps ? "调试已开：右下角显示帧率" : "调试已关";
            setTimeout(function () { hint.style.opacity = 0.7; hint.textContent = "拖动旋转 · 轻点查看"; }, 2600);
          }
        };
      })();
      page.querySelector("#mkBack").onclick = function () { destroy(); };
      page.querySelector("#mkAdd").onclick = function () {
        var it = { id: uid(), title: "新的记忆", body: "", owner: "user", score: 3, _draft: true };
        LIST.push(norm(it)); save(); build();
        var nd = null;
        dots.forEach(function (d) { if (d.m.id === it.id) nd = d; });
        if (nd) { nd.fly = performance.now(); select(nd); }
      };
      tabsEl.onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        [].forEach.call(tabsEl.querySelectorAll("button"), function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        filter = b.getAttribute("data-f");
        closeCard();
        dots.forEach(function (d) { d.target = (filter === "all" || d.m.owner === filter) ? 1 : 0.15; });
        lastTouch = performance.now();
      };

      function destroy() {
        visible = false;
        cancelAnimationFrame(S.raf);
        window.removeEventListener("resize", resize);
        document.removeEventListener("visibilitychange", onVis);
        try { mo.disconnect(); } catch (e) {}
        page.remove();
        document.body.style.background = prevBodyBg || "";
        if (onExit) onExit();
      }
      function onVis() {
        if (document.hidden) { visible = false; cancelAnimationFrame(S.raf); S.raf = 0; }
        else if (!visible) {
          visible = true;
          setTimeout(function () {
            if (visible && !S.raf) { last = performance.now(); S.raf = requestAnimationFrame(frame); }
          }, 100);
        }
      }
      document.addEventListener("visibilitychange", onVis);

      build();

      if (LIST && LIST.length === 0) {
        hint.style.opacity = 1;
        hint.textContent = DBGINFO.raw > 0 ? "记忆库读出来是空的（原始文件 " + DBGINFO.raw + " 字节）" : "没有读到记忆文件";
      }
      var last = performance.now(), lastDraw = 0;
      var fpsN = 0, fpsLast = 0;

      function frame(now) {
        var dt = Math.min(60, now - last); last = now;
        var active = S.drag || !!S.fly || !!S.sel || (now - lastTouch < 3000) || (now - S.t0 < 2600);
        idle = !active;
        var budget = idle ? 1000 / 60 : 0;
        if (budget && now - lastDraw < budget) {
          if (visible) S.raf = requestAnimationFrame(frame); else S.raf = 0;
          return;
        }
        lastDraw = now;
        try { draw(now, dt); } catch (err) { DBGINFO.err = "draw:" + (err && err.message || err); }
        fpsN++;
        if (now - fpsLast > 500) {
          if (DBG.mkFps) {
            var visN = 0;
            for (var vi2 = 0; vi2 < dots.length; vi2++) { if (dots[vi2].a >= 0.05) visN++; }
            fpsEl.textContent = Math.round(fpsN * 1000 / (now - fpsLast)) + " fps · 目标 " + (filter || "all") +
              " · 可见点 " + visN + "/" + dots.length +
              " · 库 " + (LIST ? LIST.length : -1) + " 条" + ownStat() + (DBGINFO.rst ? " · 恢复:" + DBGINFO.rst : "") + " · 原始 " + DBGINFO.raw + "B · 备份 " + DBGINFO.bak +
              (DBGINFO.err ? " · !" + DBGINFO.err : "");
          }
          fpsN = 0; fpsLast = now;
        }
        if (visible) S.raf = requestAnimationFrame(frame); else S.raf = 0;
      }

      function draw(now, dt) {
        var t = now / 1000;
        var w = S.w, h = S.h, cx = S.cx, cy = S.cy;
        var i, d;
        S.coreDot = null;
        for (i = 0; i < dots.length; i++) { if (dots[i] && dots[i].m.kind === "core") { S.coreDot = dots[i]; break; } }
        var intro = easeOut(Math.min(1, (now - S.t0) / 1100));
        var linkIn = Math.max(0, Math.min(1, (now - S.t0 - 850) / 700));
        if (S.fly) {
          var ft = Math.min(1, (now - S.fly.t0) / S.fly.dur);
          var fe = easeInOut(ft);
          S.yaw = S.fly.y0 + (S.fly.y1 - S.fly.y0) * fe;
          S.pitch = S.fly.p0 + (S.fly.p1 - S.fly.p0) * fe;
          if (ft >= 1) S.fly = null;
        } else if (!S.drag) {
          S.yaw += S.vy * 16;
          S.pitch += S.vp * 16;
          S.vy *= 0.94; S.vp *= 0.9;
          var swayT = Math.sin(t * 0.7854) * 0.4363;
          var nodT = Math.sin(t * 0.7854 + 1.2) * 0.1047;
          if (now - lastTouch > 900) {
            S.yaw += (swayT - S.yaw) * 0.03;
            S.pitch += (nodT - S.pitch) * 0.03;
          }
          S.pitch = Math.max(-0.61, Math.min(0.61, S.pitch));
        }
        var yawUse = S.yaw + (GYRO.on ? GYRO.x * 0.22 : 0);
        var pitchUse = S.pitch + (GYRO.on ? GYRO.y * 0.16 : 0);
        var cyw = Math.cos(yawUse), syw = Math.sin(yawUse);
        var cp = Math.cos(pitchUse), sp = Math.sin(pitchUse);
        /* ===== 心跳 ===== */
        var motionOff = document.body.classList.contains("motion-off");
        var motionLess = document.body.classList.contains("motion-less");
        var beatAmp = (PAL.id === "t-pink" ? 0.08 : (PAL.id === "t-paper" ? 0.03 : 0.06));
        if (motionLess) beatAmp /= 3;
        if (motionOff) beatAmp = 0;
        var beatPh = (now % 1000) / 1000;
        var bs = 1;
        if (beatPh < 0.08) bs = 1 + beatAmp * (beatPh / 0.08);
        else if (beatPh < 0.2) bs = 1 + beatAmp * (1 - (beatPh - 0.08) / 0.12);
        else if (beatPh < 0.28) bs = 1 + beatAmp * 0.5 * ((beatPh - 0.2) / 0.08);
        else if (beatPh < 0.4) bs = 1 + beatAmp * 0.5 * (1 - (beatPh - 0.28) / 0.12);
        S.pulse = beatPh < 0.4 ? (1 - beatPh / 0.4) : 0;
        var bi = Math.floor(now / 1000) * 2 + (beatPh >= 0.2 ? 1 : 0);
        if (bi !== S.beat) {
          S.beat = bi;
          if (S.coreDot && S.coreDot.a > 0.05) S.waves.push({ r: 0.06, a: 0.55 });
          if (S.waves.length > 4) S.waves.shift();
          if (VIBON()) { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {} }
        }
        /* ===== 透视相机 ===== */
        var ZC = 2.6, K = Math.min(w, h) * 0.80;
        var zoom = S.zoom || 1;
        function proj(x, y, z) {
          var st = bs * zoom;
          var x1 = (x * cyw - z * syw) * st;
          var z1 = (x * syw + z * cyw) * st;
          var y1 = (y * cp - z1 * sp) * st;
          var z2 = (y * sp + z1 * cp) * st;
          var dist = ZC - z2;
          if (dist < 0.4) dist = 0.4;
          return { x: cx + x1 * K / dist, y: cy + y1 * K / dist, nz: ZC / dist, z2: z2 };
        }
        /* 背景 */
        if (!bgCache || bgCache.w !== w || bgCache.h !== h || bgCache.theme !== PAL.id) {
          var bc = document.createElement("canvas");
          bc.width = Math.round(w * DPR); bc.height = Math.round(h * DPR);
          var bg2 = bc.getContext("2d");
          bg2.setTransform(DPR, 0, 0, DPR, 0, 0);
          var rg = bg2.createRadialGradient(cx, cy * 0.9, 10, cx, cy, Math.max(w, h) * 0.8);
          rg.addColorStop(0, rgb(PAL.bgIn));
          rg.addColorStop(0.55, rgb(PAL.paper));
          rg.addColorStop(1, rgb(PAL.bgOut));
          bg2.fillStyle = rg;
          bg2.fillRect(0, 0, w, h);
          if (PAL.glow && PAL.glowA) {
            var gg = bg2.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * (PAL.glowR || 0.56));
            gg.addColorStop(0, rgba(PAL.glow, PAL.glowA));
            gg.addColorStop(0.62, rgba(PAL.glow, PAL.glowA * 0.35));
            gg.addColorStop(1, rgba(PAL.glow, 0));
            bg2.fillStyle = gg;
            bg2.fillRect(0, 0, w, h);
          }
          bgCache = { cv: bc, w: w, h: h, theme: PAL.id };
        }
        ctx.drawImage(bgCache.cv, 0, 0, w, h);
        /* 地面投影 + 椭圆光环 */
        var baseY = cy + K / ZC * 1.12;
        ctx.save();
        ctx.globalAlpha = 0.22;
        var sh = ctx.createRadialGradient(cx, baseY, 2, cx, baseY, K * 0.30);
        sh.addColorStop(0, rgb(PAL.night ? [0, 0, 0] : mixc(PAL.ink, PAL.paper, 0.5)));
        sh.addColorStop(1, rgba(PAL.night ? [0, 0, 0] : mixc(PAL.ink, PAL.paper, 0.5), 0));
        ctx.fillStyle = sh;
        ctx.beginPath();
        ctx.ellipse(cx, baseY, K * 0.30, K * 0.06, 0, 0, 6.283);
        ctx.fill();
        ctx.globalAlpha = PAL.night ? 0.30 : 0.14;
        ctx.strokeStyle = rgb(PAL.link || PAL.user);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, baseY + 2, K * 0.24, K * 0.055, 0, 0, 6.283);
        ctx.stroke();
        ctx.restore();
        /* 3D 尘埃（远→近） */
        var glowMode = PAL.night;
        for (i = 0; i < DUST3.length; i++) {
          var dp = DUST3[i];
          var pp = proj(dp[0], dp[1], dp[2]);
          if (pp.nz < 0.72) continue;
          var da = 0.03 + 0.07 * (pp.nz - 0.7);
          ctx.globalAlpha = Math.min(0.11, da) * intro;
          ctx.fillStyle = rgb(PAL.night ? mixc(PAL.soft, [255, 255, 255], 0.3) : PAL.soft);
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, 0.7 + 0.5 * pp.nz, 0, 6.283);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        /* 轮廓尘埃：沿心形边缘，随深度淡出 */
        if (OUTLINE.length) {
          for (i = 0; i < OUTLINE.length; i++) {
            var oj1 = OUTLINE[i][0] * 1.01 + (Math.sin(i * 12.9898) * 0.014);
            var oj2 = OUTLINE[i][1] * 1.01 + (Math.sin(i * 78.233) * 0.014);
            var opr = proj(oj1, oj2, 0);
            var ofade = Math.max(0.2, Math.min(1, (opr.nz - 0.65) / 0.8));
            ctx.globalAlpha = 0.35 * ofade * intro;
            ctx.fillStyle = rgb(PAL.link || PAL.user);
            ctx.beginPath();
            ctx.arc(opr.x, opr.y, 1.05, 0, 6.283);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        /* 3D 线框壳 */
        ctx.save();
        ctx.lineWidth = 0.6;
        for (var mli = 0; mli < MESH.length; mli++) {
          var ln = MESH[mli];
          var prev = null;
          for (var pi2 = 0; pi2 < ln.length; pi2++) {
            var pj = proj(ln[pi2][0], ln[pi2][1], ln[pi2][2]);
            if (prev) {
              var fade = Math.max(0.15, Math.min(1, (pj.nz - 0.6) / 0.9));
              ctx.strokeStyle = rgba(PAL.link || PAL.user, (0.12 * fade * intro).toFixed(3));
              ctx.beginPath();
              ctx.moveTo(prev.x, prev.y);
              ctx.lineTo(pj.x, pj.y);
              ctx.stroke();
            }
            prev = pj;
          }
        }
        ctx.restore();
        /* 连线 */
        if (linkIn > 0.01) {
          var lineRGB = PAL.link || PAL.soft;
          ctx.lineWidth = 0.5;
          for (i = 0; i < LINK.length; i++) {
            var L = LINK[i], A = dots[L.i], B = dots[L.j];
            if (!A || !B || A.a < .1 || B.a < .1) continue;
            var prA = proj(A.x, A.y, A.z), prB = proj(B.x, B.y, B.z);
            var avgN = (prA.nz + prB.nz) / 2;
            var al = (1 - L.d / 1.05) * (PAL.linkA || 0.26) * linkIn;
            al *= Math.max(0.2, Math.min(1.25, (avgN - 0.65) / 0.85)) * Math.min(A.fade, B.fade);
            if (A.dormant || B.dormant) al *= 0.3;
            if (al > 0.85) al = 0.85;
            if (al <= 0.005) continue;
            ctx.strokeStyle = rgba(lineRGB, al.toFixed(3));
            ctx.beginPath();
            ctx.moveTo(prA.x, prA.y);
            ctx.lineTo(prB.x, prB.y);
            ctx.stroke();
          }
        }
        /* 点：先算投影 + 排序（远→近） */
        var order = [], cores = [];
        var LX = -0.42, LY = -0.52, LZ = 0.74;
        var ll = Math.sqrt(LX * LX + LY * LY + LZ * LZ); LX /= ll; LY /= ll; LZ /= ll;
        for (i = 0; i < dots.length; i++) {
          d = dots[i];
          /* 注意：这里不能先判断 d.a —— d.a 是从 0 插值涨上来的，先跳过就永远涨不上去 */
          var pz = d.z;
          if (d.popT) {
            var pt = (performance.now() - d.popT) / 420;
            if (pt >= 1) d.popT = 0; else pz += 0.10 * Math.sin(pt * Math.PI);
          }
          var pr = proj(d.x, d.y, pz);
          d.px = pr.x; d.py = pr.y; d.nz = pr.nz; d.depth = (pr.nz - 0.7) / 0.95;
          /* 每帧推进可见度：目标值按筛选 + 淡忘 + 深度来算 */
          var ta = (d.target == null ? 1 : +d.target);
          if (!isFinite(ta)) ta = 1;
          ta *= d.dormant ? 0.34 : (0.5 + 0.5 * (d.rec == null ? 1 : d.rec));
          var dTarget = ta * Math.max(0.28, Math.min(1, (pr.nz - 0.6) / 0.85));
          d.a += (dTarget - d.a) * 0.18;
          var wantFade = (S.sel && S.sel !== d) ? 0.22 : 1;
          d.fade += (wantFade - d.fade) * 0.16;
          if ((d.m.kind || "") === "core") cores.push(d);
          order.push(d);
        }
        order.sort(function (a, b) { return a.nz - b.nz; });
        if (glowMode) ctx.globalCompositeOperation = "lighter";
        for (i = 0; i < order.length; i++) {
          var dd = order[i];
          var base = 3 + (dd.m.score - 1) / 4 * 5.2;
          if (dd.m.score >= 5) base += 0.6;
          if ((dd.m.kind || "fact") === "episode") base *= 0.6;
          if (dd.dormant) base *= 0.72;
          if ((dd.m.kind || "") === "core") base *= 1.6;
          dd.sz = Math.max(3.2, base * (0.7 + 0.5 * dd.nz));
          var nz = dd.nz;
          var depthA = 0.35 + 0.65 * Math.min(1, Math.max(0, (nz - 0.7) / 0.9));
          /* 光照 */
          var nl = Math.sqrt(dd.x * dd.x + dd.y * dd.y + dd.z * dd.z) || 1;
          var nx2 = dd.x / nl, ny2 = dd.y / nl, nz2 = dd.z / nl;
          var lit = nx2 * LX + ny2 * LY + nz2 * LZ;
          var bright = 0.62 + 0.38 * Math.max(0, lit);
          /* 核心光源 */
          for (var cj = 0; cj < cores.length; cj++) {
            var c0 = cores[cj];
            var ddx = dd.x - c0.x, ddy = dd.y - c0.y, ddz = dd.z - c0.z;
            var dcore = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
            if (dcore < 0.85) bright += (1 - dcore / 0.85) * 0.35;
          }
          var pulseI = S.pulse;
          if ((dd.m.kind || "") === "core") {
            var off2 = ((dd.coreSeq || 0) % 4) * 0.055;
            var cph = (beatPh - off2 + 1) % 1;
            pulseI = cph < 0.4 ? (1 - cph / 0.4) : 0;
          }
          var a2 = dd.a * dd.fade * depthA * bright * (1 + 0.25 * pulseI);
          if (S.sel === dd) a2 = Math.min(1, a2 * 1.5);
          if ((dd.m.kind || "") === "core") a2 = Math.max(a2, 0.9 * ((dd.target == null ? 1 : (isFinite(+dd.target) ? +dd.target : 1))));
          /* 保底：近处不低于 0.85，远处不低于 0.35（按筛选目标等比缩放） */
          var tgv = (dd.target == null ? 1 : +dd.target);
          if (!isFinite(tgv)) tgv = 1;
          var floorA = Math.max((dd.nz > 1.05 ? 0.85 : 0.35) * tgv, depthA * tgv);
          if (a2 < floorA) a2 = floorA;
          if (a2 < 0.02) continue;
          var blurLvl = nz > 1.16 ? 0 : (nz > 0.95 ? 1 : 2);
          var sp3 = sprite3(dd.m.owner, dd.sz, blurLvl);
          var drawSize = sp3.size * (0.55 + 0.45 * nz) * (S.sel === dd ? 1.15 : 1);
          ctx.globalAlpha = Math.min(1, a2);
          ctx.drawImage(sp3.cv, dd.px - drawSize / 2, dd.py - drawSize / 2, drawSize, drawSize);
        }
        ctx.globalAlpha = 1;
        if (glowMode) ctx.globalCompositeOperation = "source-over";
        /* 球形冲击波 */
        for (var wi = S.waves.length - 1; wi >= 0; wi--) {
          var wv = S.waves[wi];
          wv.r += dt / 600;
          wv.a -= dt / 620;
          if (wv.a <= 0 || wv.r > 1.9) { S.waves.splice(wi, 1); continue; }
          var wc = S.coreDot ? proj(S.coreDot.x, S.coreDot.y, S.coreDot.z) : { x: cx, y: cy };
          var wr = wv.r * K / ZC;
          ctx.strokeStyle = rgba(PAL.user, (wv.a * 0.42).toFixed(3));
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(wc.x, wc.y, wr, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = 0.5;
          ctx.beginPath(); ctx.ellipse(wc.x, wc.y, wr, wr * 0.42, 0, 0, 6.283); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(wc.x, wc.y, wr * 0.72, wr, 0, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      S.raf = requestAnimationFrame(frame);
    });
  }

  function VIBON() { try { return localStorage.getItem("mk.vib") === "1"; } catch (e) { return false; } }
  function settingsHtml() {
    var vb = VIBON();
    return '<div class="ttsline"><label>记忆库</label><button id="mkOpenSet" type="button" style="padding:6px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px">打开</button></div>' +
      '<div class="ttsline"><label>陀螺仪视差</label><button id="mkGyro" type="button" style="padding:6px 14px;border:1px solid ' + (GYRO.on ? "var(--accent)" : "var(--line)") + ';border-radius:8px;color:' + (GYRO.on ? "var(--accent)" : "var(--soft)") + ';background:transparent;font-size:13px">' + (GYRO.on ? "开" : "关") + '</button></div>' +
      '<div class="ttsline"><label>心跳震动</label><button id="mkVib" type="button" style="padding:6px 14px;border:1px solid ' + (vb ? "var(--accent)" : "var(--line)") + ';border-radius:8px;color:' + (vb ? "var(--accent)" : "var(--soft)") + ';background:transparent;font-size:13px">' + (vb ? "开" : "关") + '</button></div>' +
      '<div class="ttsline"><label>补置顶核心</label><button id="mkCoreFix" type="button" style="padding:6px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px">补齐</button></div>' +
      '<div class="ttsline"><label>补旧记忆来源</label><button id="mkBackfill" type="button" style="padding:6px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px">开始</button></div>';
  }
  function _oldSettingsHtml() {
    return '<div class="ttsline"><label>记忆库</label><button id="mkOpenSet" type="button" style="padding:6px 14px;border:1px solid var(--accent);border-radius:8px;color:var(--accent);background:transparent;font-size:13px">打开</button></div>';
  }

  try { injectCss(); } catch (e) {}
  try {
    document.addEventListener("click", function (e) {
      var gb = e.target && e.target.closest ? e.target.closest("#mkGyro") : null;
      if (gb) {
        GYRO.on = !GYRO.on;
        try { localStorage.setItem("mk.gyro", GYRO.on ? "1" : "0"); } catch (er) {}
        gb.textContent = GYRO.on ? "开" : "关";
        gb.style.borderColor = GYRO.on ? "var(--accent)" : "var(--line)";
        gb.style.color = GYRO.on ? "var(--accent)" : "var(--soft)";
        return;
      }
      var cf = e.target && e.target.closest ? e.target.closest("#mkCoreFix") : null;
      if (cf) {
        cf.disabled = true;
        load().then(function () {
          var r = ensureCore();
          cf.disabled = false;
          alert(r.ok ? ("\u5df2\u8865 " + r.added + " \u6761\u7f6e\u9876\u6838\u5fc3") : (r.msg || "\u6ca1\u6709\u9700\u8981\u8865\u7684"));
        });
        return;
      }
      var bf = e.target && e.target.closest ? e.target.closest("#mkBackfill") : null;
      if (bf) {
        bf.disabled = true;
        bf.textContent = "\u2026";
        load().then(function () { return backfillSrc(); }).then(function (r) {
          bf.disabled = false; bf.textContent = "\u5f00\u59cb";
          alert("\u5df2\u8865\u6765\u6e90 " + r.filled + " \u6761\uff0c\u4ecd\u6709 " + r.needFill + " \u6761\u5f85\u8865\u5168");
        }).catch(function (e2) {
          bf.disabled = false; bf.textContent = "\u5f00\u59cb";
          alert("\u5931\u8d25\uff1a" + ((e2 && e2.message) || e2));
        });
        return;
      }
      var b = e.target && e.target.closest ? e.target.closest("#mkVib") : null;
      if (!b) return;
      var v = !VIBON();
      try { localStorage.setItem("mk.vib", v ? "1" : "0"); } catch (er) {}
      b.textContent = v ? "开" : "关";
      b.style.borderColor = v ? "var(--accent)" : "var(--line)";
      b.style.color = v ? "var(--accent)" : "var(--soft)";
    });
  } catch (e) {}

  /* ============ 展开记忆：读详情 + 来源原文 ============ */
  function expand(id) {
    return loadHistory().then(function (hist) {
      var m = (LIST || []).filter(function (x) { return x.id === id; })[0];
      if (!m) return { ok: false, msg: "\u627e\u4e0d\u5230\u8fd9\u6761" };
      var ids = Array.isArray(m.src) ? m.src : [];
      var out = [];
      ids.forEach(function (sig) {
        for (var i = 0; i < hist.length; i++) {
          if (msgSig(hist[i]) === sig) { out.push(hist[i]); break; }
        }
      });
      return {
        ok: true, src: ids, needFill: !!m.needFill,
        revs: (m.revs || []).slice(-3),
        msgs: out.map(function (mm) { return { role: mm.role, t: mm.t, text: plainOfM(mm).slice(0, 400) }; })
      };
    });
  }
  /* ============ 补旧数据来源：按关键词/证据回聊天记录找原文 ============ */
  function backfillSrc() {
    return loadHistory().then(function (hist) {
      var filled = 0, miss = 0;
      (LIST || []).forEach(function (m) {
        if (!m || m.status === "superseded") return;
        if (Array.isArray(m.src) && m.src.length) return;
        var keys = String((m.title || "") + (m.body || "") + (m.evidence || "")).replace(/[\s\p{P}]/gu, "");
        var evk = String(m.evidence || "").replace(/[\s\p{P}]/gu, "").slice(0, 6);
        var hits = [];
        if (keys.length >= 3) {
          for (var i = 0; i < hist.length && hits.length < 4; i++) {
            var mm = hist[i];
            if (!mm || mm.note) continue;
            var txt = plainOfM(mm).replace(/[\s\p{P}]/gu, "");
            if (!txt) continue;
            var cnt = 0;
            for (var j = 0; j < keys.length - 2; j++) { if (txt.indexOf(keys.substr(j, 3)) >= 0) cnt++; }
            if (cnt >= 8 || (evk.length >= 4 && txt.indexOf(evk) >= 0)) hits.push(msgSig(mm));
          }
        }
        if (hits.length) { m.src = hits; delete m.needFill; filled++; }
        else { m.needFill = true; miss++; }
      });
      try { save(); } catch (e) {}
      return { ok: true, filled: filled, needFill: miss };
    });
  }
  /* ============ 每 30 条消息自动摘要成一条「事件」记忆 ============ */
  var eventBusy = false;
  function eventTidy(force) {
    if (eventBusy) return Promise.resolve({ ok: false, msg: "\u6b63\u5728\u6458\u8981" });
    eventBusy = true;
    return Promise.all([loadHistory(), loadMeta(), load()]).then(function (a) {
      var hist = a[0] || [];
      var lastSig = String(META.eventSig || "");
      var from = 0;
      if (lastSig) {
        for (var i = hist.length - 1; i >= 0; i--) { if (msgSig(hist[i]) === lastSig) { from = i + 1; break; } }
      }
      var slice = hist.slice(from).filter(function (m) { return m && !m.note && (m.role === "user" || m.role === "assistant"); });
      var need = force ? 4 : EVENT_EVERY;
      if (slice.length < need) return { ok: false, n: slice.length, need: need };
      if (slice.length > 80) slice = slice.slice(-80);
      var nm = names();
      var lines = [];
      slice.forEach(function (m) {
        var t = plainOfM(m);
        if (t) lines.push((m.role === "user" ? nm.me : nm.he) + "\uff1a" + t.slice(0, 200));
      });
      var sys = "\u4f60\u5728\u5e2e\u300c" + nm.he + "\u300d\u628a\u6700\u8fd1\u4e00\u6bb5\u5bf9\u8bdd\u6574\u7406\u6210\u4e00\u6761\u4e8b\u4ef6\u8bb0\u5fc6\u3002\u53ea\u8f93\u51fa\u4e00\u4e2a JSON \u5bf9\u8c61\uff0c\u4e0d\u8981\u591a\u4f59\u6587\u5b57\uff0c\u4e0d\u8981\u4ee3\u7801\u5757\u3002\u683c\u5f0f\uff1a{\"title\":\"\u4e0d\u8d85\u8fc7 12 \u5b57\u7684\u4e8b\u4ef6\u540d\",\"content\":\"2~5 \u53e5\uff0c\u5199\u6e05\u524d\u56e0\u3001\u7ecf\u8fc7\u3001\u7ed3\u679c\u548c\u5f53\u65f6\u7684\u60c5\u7eea\",\"date\":\"YYYY-MM-DD\",\"mood\":\"\u7b80\u77ed\u60c5\u7eea\",\"importance\":1\u52305}";
      return callModel([
        { role: "system", content: sys },
        { role: "user", content: "\u6700\u8fd1 " + lines.length + " \u6761\u6d88\u606f\uff1a\n" + lines.join("\n") }
      ]).then(function (txt) {
        var mt = String(txt).match(/\{[\s\S]*\}/);
        if (!mt) throw new Error("\u6a21\u578b\u6ca1\u6709\u8fd4\u56de JSON");
        var o = JSON.parse(mt[0]);
        var ev = {
          title: String(o.title || "\u4e00\u6bb5\u5bf9\u8bdd").slice(0, 12),
          body: String(o.content || o.body || "").slice(0, 400),
          owner: "shared", kind: "episode",
          score: Math.max(1, Math.min(5, +o.importance || 3)),
          date: o.date || todayStr(), mood: o.mood || "", source: "chat",
          src: slice.slice(-10).map(function (m) { return msgSig(m); })
        };
        if (!ev.body) throw new Error("\u6458\u8981\u5185\u5bb9\u4e3a\u7a7a");
        var r = add(ev);
        META.eventSig = msgSig(slice[slice.length - 1]);
        META.eventAt = Date.now();
        return saveMeta().then(function () { try { save(); } catch (e) {} return { ok: true, n: slice.length, title: ev.title, merged: !!(r && r.merged) }; });
      });
    }).catch(function (e) {
      return { ok: false, msg: String((e && e.message) || e) };
    }).then(function (r) { eventBusy = false; return r; });
  }
  /* ============ 让他自己记住：每条回复后自动提炼一次 ============ */
  var REM_BUSY = false, REM_LAST = 0;
  function rememberNow(force) {
    var cfgOn = true;
    try {
      if (window.CHAT_API && CHAT_API.settings) {
        var st = CHAT_API.settings() || {};
        if (st.autoMem === false) cfgOn = false;
      }
    } catch (e) {}
    if (!cfgOn) return Promise.resolve(0);
    /* 门槛（新增 ≥ minRounds）和每日上限（dailyCap）都在 ashTidy 里判断，
       不满足就直接返回，不调模型 */
    return tidy({ auto: true }).then(function (r) {
      return (r && r.added) || 0;
    }).catch(function () { return 0; });
  }
  function bgRun() {
    return rememberNow(true);
  }
  window.MEMORY = {
    rememberNow: rememberNow,
    bgRun: bgRun,
    load: load,
    warm: warm,
    readMem: readMem,
    readAll: readAll,
    noteTrim: noteTrim,
    resetIndex: resetIndex,
    rebuildIdx: rebuildIdx,
    idx: function () { return IDX; },
    setIdx: setIdx,
    list: function () { return readAll(); },
    add: function (o) { var r = add(o); save(); return r; },
    update: update,
    remove: function (id) { remove(id); save(); },
    togglePin: function (id) { var o = togglePin(id); save(); return o; },
    save: save,
    promptBlock: promptBlock,
    identPlan: identPlan,
    identApply: identApply,
    markPicked: markPicked,
    setCore: setCore,
    isDormant: isDormant,
    wake: wake,
    coreCount: coreCount,
    ensureCore: ensureCore,
    expand: expand,
    backfillSrc: backfillSrc,
    eventTidy: eventTidy,
    layerOf: layerOf,
    setTopic: function (t) { topic = String(t || ""); },
    migrate: function (m) { var n = migrate(m); if (n) save(); return n; },
    open: open,
    settingsHtml: settingsHtml,
    count: function () { return (LIST || []).length; },
    palette: function () { return buildPalette(); },
    tidy: tidy,
    scanDupes: scanDupes,
    mergeDupes: mergeDupes,
    extract: extract,
    autoRun: autoRun,
    onMessage: onMessage,
    onCallEnd: onCallEnd,
    dailyOnce: dailyOnce,
    lastAdd: function () {
      return { n: +META.ashLastAdd || 0, at: +META.ashLastAddAt || 0, day: META.ashDay || "", count: +META.ashCount || 0, cap: (cfg().dailyCap || 30) };
    },
    resetAshCursor: function () {
      return loadMeta().then(function () {
        META.ashCursor = 0; META.ashLastT = 0; META.ashLastSig = ""; META.ashCount = 0; META.ashLastAdd = 0; META.ashLastAddAt = 0; META.ashDay = todayStr();
        return saveMeta();
      });
    },
    ashTidy: ashTidy,
    cfg: cfg,
    loadCfg: loadCfg,
    setCfg: setCfg,
    backupOnce: backupOnce,
    sleepMaybe: sleepMaybe,
    sleepRun: sleepRun,
    pushPending: pushPending,
    rejected: function () { return REJECTED; },
    pending: function () { return PENDING || []; },
    refreshPending: function () { return loadPending(); },
    paletteTable: MEMORY_PALETTE,
    contrast: contrast
  };
})();