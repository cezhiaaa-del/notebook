// Web stub. On native, Capacitor.Plugins.NcmIo is provided by the bridge.
const NcmIo = {
  ping: async () => ({ ok: false }),
  search: async () => ({ error: "web" }),
  lyric: async () => ({ error: "web" }),
  playUrl: async () => ({ error: "web" }),
  login: async () => ({ error: "web" }),
  cookie: async () => ({ cookie: "" })
};
module.exports = { NcmIo };
