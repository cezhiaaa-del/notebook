'use strict';
const core = require('@capacitor/core');
const Whale = core.registerPlugin('Whale', {
  web: () => Promise.resolve({
    isPermitted: async () => ({ permitted: false, shown: false, state: 1 }),
    requestPermission: async () => ({ ok: false }),
    show: async () => ({ ok: false, reason: 'not-native' }),
    hide: async () => ({ ok: false }),
    setState: async () => ({ ok: false }),
    callStart: async () => ({ ok: false }),
    callStop: async () => ({ ok: false }),
    duck: async () => ({ ok: false }),
    setConfig: async () => ({ ok: false }),
    getConfig: async () => ({ sfxOn: false, vol: 0.7, chime: 'bo', chatty: 1, bubbleOtherApps: false, mode: 'tap' }),
    mode: async () => ({ ok: false }),
    say: async () => ({ ok: false }),
    bubble: async () => ({ ok: false }),
    react: async () => ({ ok: false }),
    bringApp: async () => ({ ok: false }),
    stopDrop: async () => ({ ok: false }),
    debugCircle: async () => ({ ok: false }),
    debugInfo: async () => ({})
  })
});
module.exports = { Whale };
