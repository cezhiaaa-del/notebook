// Web stub. On native, Capacitor.Plugins.AvatarIo is provided by the bridge.
const AvatarIo = {
  pick: async () => ({ error: "web", step: "pick" }),
  list: async () => ({ items: [] }),
  read: async () => ({ error: "web", step: "read" }),
  remove: async () => ({ ok: false }),
  logPath: async () => ({ path: "" })
};
module.exports = { AvatarIo };
