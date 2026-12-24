'use strict';
const core = require('@capacitor/core');
const NotifyIo = core.registerPlugin('NotifyIo', {
  web: () => Promise.resolve({
    checkPermission: async () => ({ granted: false }),
    requestPermission: async () => ({ granted: false }),
    notify: async () => ({}),
    getLaunchAction: async () => ({ page: '' })
  })
});
module.exports = { NotifyIo };
