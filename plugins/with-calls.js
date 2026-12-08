// Native wiring for live video calls (README Phase 2). Runs on `npx expo prebuild` / EAS Build.
// iOS: PushKit VoIP pushes must be reported to CallKit natively, before JS runs, or iOS kills the app
//      (and stops delivering VoIP pushes). Used only for real calls, never for medicine reminders.
// Android: CallKeep's ConnectionService also needs the microphone foreground-service type so a call
//      keeps its audio when the patient leaves the app.
const { AndroidConfig, withAndroidManifest, withAppDelegate, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARK = '// @medicall-voip';

const extension = `
${MARK}: PushKit -> CallKit for incoming video calls (plugins/with-calls.js)
extension AppDelegate: PKPushRegistryDelegate {
  public func pushRegistry(_ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType) {
    RNVoipPushNotificationManager.didUpdate(credentials, forType: type.rawValue)
  }

  public func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
    RNVoipPushNotificationManager.didInvalidatePushToken(forType: type.rawValue)
  }

  public func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
                           for type: PKPushType, completion: @escaping () -> Void) {
    let data = payload.dictionaryPayload
    let uuid = (data["callId"] as? String ?? UUID().uuidString).lowercased()
    // the push body reaches JS as the payload of didDisplayIncomingCall (src/lib/calls.ts)
    RNCallKeep.reportNewIncomingCall(uuid, handle: "CareAlarm", handleType: "generic", hasVideo: true,
      localizedCallerName: data["callerName"] as? String ?? "CareAlarm", supportsHolding: false, supportsDTMF: false,
      supportsGrouping: false, supportsUngrouping: false, fromPushKit: true, payload: data, withCompletionHandler: completion)
  }
}
`;

const withVoipAppDelegate = (config) =>
  withAppDelegate(config, (c) => {
    let src = c.modResults.contents;
    if (c.modResults.language !== 'swift') throw new Error('with-calls: expected a Swift AppDelegate');
    if (src.includes(MARK)) return c;
    const launch = /(\n\s*)return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/;
    if (!launch.test(src)) throw new Error('with-calls: AppDelegate launch return not found; update the plugin');
    src = src.replace(launch, '$1RNVoipPushNotificationManager.voipRegistration() // VoIP pushes reach a killed app$&');
    c.modResults.contents = `import PushKit\nimport RNCallKeep\n${src}${extension}`;
    return c;
  });

// RNVoipPushNotification is not a Clang module, so Swift sees it through the bridging header.
const withVoipBridgingHeader = (config) =>
  withDangerousMod(config, ['ios', (c) => {
    const { platformProjectRoot, projectName } = c.modRequest;
    const file = path.join(platformProjectRoot, projectName, `${projectName}-Bridging-Header.h`);
    if (!fs.existsSync(file)) throw new Error(`with-calls: ${file} not found`);
    const line = '#import <RNVoipPushNotification/RNVoipPushNotificationManager.h>';
    const src = fs.readFileSync(file, 'utf8');
    if (!src.includes(line)) fs.writeFileSync(file, `${src.trimEnd()}\n${line}\n`);
    return c;
  }]);

const withCallServiceMicrophone = (config) =>
  withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.service ??= [];
    const name = 'io.wazo.callkeep.VoiceConnectionService';
    let service = app.service.find((s) => s.$['android:name'] === name);
    // mod order between plugins is not guaranteed; the callkeep plugin skips a service that already exists
    if (!service) {
      service = {
        $: { 'android:name': name, 'android:permission': 'android.permission.BIND_TELECOM_CONNECTION_SERVICE', 'android:exported': 'true' },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.telecom.ConnectionService' } }] }],
      };
      app.service.push(service);
    }
    service.$['android:foregroundServiceType'] = 'phoneCall|microphone';
    service.$['android:label'] = 'CareAlarm';
    // unused (calls arrive through the expo-notifications task): declare it first, non-exported, so the
    // callkeep plugin (which skips existing services) doesn't add it exported to other apps
    const headless = 'io.wazo.callkeep.RNCallKeepBackgroundMessagingService';
    const h = app.service.find((s) => s.$['android:name'] === headless);
    if (h) h.$['android:exported'] = 'false';
    else app.service.push({ $: { 'android:name': headless, 'android:exported': 'false' } });
    return c;
  });

module.exports = (config) => withCallServiceMicrophone(withVoipBridgingHeader(withVoipAppDelegate(config)));
