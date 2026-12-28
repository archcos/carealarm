// Every phone-only module at once: any function does nothing, any component shows nothing, permissions are allowed.
const none = () => null;
const later = async () => null;
const known = {
  __esModule: true, CONSTANTS: { END_CALL_REASONS: {} }, addEventListener: () => ({ remove() {} }), setup: later,
  requestPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true, canScheduleExactAlarms: true }),
  getPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true, canScheduleExactAlarms: true, canUseFullScreenIntent: true, canPostNotifications: true }),
  getDevicePushTokenAsync: async () => ({ data: 'demo' }), getExpoPushTokenAsync: async () => ({ data: 'demo' }),
  getInitialEvents: async () => [], getAllScheduledAlarmsAsync: async () => [], getScheduledAlarmsAsync: async () => [],
};
const stub = new Proxy(known, { get: (o, k) => (k === 'default' ? stub : k in o ? o[k] : /^[A-Z_]+$/.test(String(k)) ? {} : String(k).endsWith('Async') ? later : /^[A-Z]/.test(String(k)) ? new Proxy(none, { get: (f, p) => (p in f ? f[p] : 0) }) : none) });
module.exports = stub;
