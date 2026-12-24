'use strict';
const core = require('@capacitor/core');
const AutoUi = core.registerPlugin('AutoUi', {
  web: () => Promise.resolve({
    /* 网页端只是占位，全部返回未开启 */
    isEnabled: async () => ({ enabled: false }),
    listApps: async () => ({ list: [] }),
    openSettings: async () => ({ ok: false }),
    dump: async () => ({ ok: false, reason: 'not-native' }),
    click: async () => ({ ok: false, reason: 'not-native' }),
    clickText: async () => ({ ok: false, reason: 'not-native' }),
    input: async () => ({ ok: false, reason: 'not-native' }),
    swipe: async () => ({ ok: false, reason: 'not-native' }),
    back: async () => ({ ok: false, reason: 'not-native' }),
    home: async () => ({ ok: false, reason: 'not-native' }),
    launch: async () => ({ ok: false, reason: 'not-native' }),
    setWhitelist: async () => ({ ok: true }),
    getWhitelist: async () => ({ list: [] }),
    getLogs: async () => ({ list: [] }),
    clearLogs: async () => ({ ok: true }),
    stop: async () => ({ ok: true }),
    resume: async () => ({ ok: true }),
    isStopped: async () => ({ stopped: false }),
    riskyNow: async () => ({ risky: false }),
    allowRisky: async () => ({ ok: true }),
    note: async () => ({ ok: true })
  })
});
module.exports = { AutoUi };
