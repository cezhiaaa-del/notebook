(function () {
  if (window.__lunelayShim) return;
  window.__lunelayShim = true;
  var pending = {};
  var seq = 0;
  function nativeCall(op, arg) {
    return new Promise(function (resolve, reject) {
      var id = String(++seq);
      pending[id] = { resolve: resolve, reject: reject };
      try {
        window.NativeFS.postMessage(JSON.stringify(Object.assign({ id: id, op: op }, arg || {})));
      } catch (e) {
        delete pending[id];
        reject(e);
      }
    });
  }
  window.__fsResolve = function (id, ok, value) {
    var p = pending[id];
    if (!p) return;
    delete pending[id];
    if (ok) p.resolve(value); else p.reject(new Error(String(value || 'native fs error')));
  };

  var Filesystem = {
    readFile: function (o) {
      return nativeCall('read', { path: o.path }).then(function (data) { return { data: data }; });
    },
    writeFile: function (o) {
      return nativeCall('write', { path: o.path, data: o.data }).then(function () { return {}; });
    },
    appendFile: function (o) {
      return nativeCall('append', { path: o.path, data: o.data }).then(function () { return {}; });
    },
    mkdir: function (o) {
      return nativeCall('mkdir', { path: o.path }).then(function () { return {}; });
    },
    readdir: function (o) {
      return nativeCall('readdir', { path: o.path }).then(function (files) { return { files: files || [] }; });
    },
    stat: function (o) {
      return nativeCall('stat', { path: o.path }).then(function (st) {
        if (!st) throw new Error('not found');
        return st;
      });
    },
    deleteFile: function (o) { return nativeCall('delete', { path: o.path }).then(function () { return {}; }); },
    remove: function (o) { return nativeCall('delete', { path: o.path }).then(function () { return {}; }); },
    rm: function (o) { return nativeCall('delete', { path: o.path }).then(function () { return {}; }); },
    rmdir: function (o) { return nativeCall('delete', { path: o.path }).then(function () { return {}; }); },
    getUri: function (o) { return Promise.resolve({ uri: o.path }); },
  };

  function fetchJson(url, opts) {
    return fetch(url, opts).then(function (r) {
      return r.text().then(function (txt) {
        var data = txt;
        try { data = JSON.parse(txt); } catch (e) {}
        var headers = {};
        try { r.headers.forEach(function (v, k) { headers[k] = v; }); } catch (e) {}
        return { data: data, status: r.status, headers: headers };
      });
    });
  }
  var CapacitorHttp = {
    get: function (o) { return fetchJson(o.url, { method: 'GET', headers: o.headers || {} }); },
    request: function (o) {
      var opts = { method: o.method || 'GET', headers: o.headers || {} };
      if (o.data !== undefined) {
        if (typeof o.data === 'string') opts.body = o.data;
        else opts.body = JSON.stringify(o.data);
      }
      return fetchJson(o.url, opts);
    },
  };
  CapacitorHttp.post = function (o) { return CapacitorHttp.request(Object.assign({}, o, { method: 'POST' })); };
  CapacitorHttp.put = function (o) { return CapacitorHttp.request(Object.assign({}, o, { method: 'PUT' })); };
  CapacitorHttp.delete = function (o) { return CapacitorHttp.request(Object.assign({}, o, { method: 'DELETE' })); };

  var noop = function () { return Promise.resolve({}); };
  var basePlugins = {
    Filesystem: Filesystem,
    CapacitorHttp: CapacitorHttp,
    SplashScreen: { hide: noop, show: noop },
    StatusBar: { setStyle: noop, setBackgroundColor: noop, show: noop, hide: noop },
    App: { addListener: function () {}, removeAllListeners: function () {} },
  };
  var Plugins = new Proxy(basePlugins, {
    get: function (t, p) {
      if (p in t) return t[p];
      var stub = new Proxy({}, { get: function () { return noop; } });
      t[p] = stub;
      return stub;
    },
  });
  window.Capacitor = window.Capacitor || {};
  window.Capacitor.Plugins = Plugins;
  window.Capacitor.isNativePlatform = function () { return true; };
  window.Capacitor.getPlatform = function () { return 'android'; };
  window.Capacitor.isPluginAvailable = function (name) { return !!basePlugins[name]; };
  window.Capacitor.convertFileSrc = function (p) { return p; };
  window.CapacitorNativeShim = true;
})();
