// Web stub. On native, Capacitor.Plugins.HisBrowser is provided by the bridge.
const HisBrowser = {
  open: async () => ({ ok: false, reason: 'web' }),
  close: async () => ({ ok: false, reason: 'web' }),
  read: async () => ({ text: '', reason: 'web' }),
  cookie: async () => ({ cookie: '', reason: 'web' })
};
module.exports = { HisBrowser };
