// Puts the mascot on Android's ringing screen and in its notification. Runs on `npx expo prebuild` / EAS Build.
// react-native-alarm-scheduler draws both itself and has no option for a picture, so its Kotlin source is
// extended here. The alarm's metadata.mood (src/lib/alarms.ts) picks the picture. iOS (AlarmKit) allows none.
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARK = '// @carealarm-mascot';

function insertBefore(file, anchor, code) {
  const src = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  if (src.includes(MARK)) return;
  if (src.split(anchor).length !== 2) throw new Error(`with-mascot: ${path.basename(file)} changed; update the plugin`);
  fs.writeFileSync(file, src.replace(anchor, () => `${code}${anchor}`));
}

module.exports = (config) =>
  withDangerousMod(config, ['android', (c) => {
    const { projectRoot, platformProjectRoot } = c.modRequest;
    const res = path.join(platformProjectRoot, 'app/src/main/res/drawable-nodpi');
    fs.mkdirSync(res, { recursive: true });
    for (const mood of ['ring', 'worried'])
      fs.copyFileSync(path.join(projectRoot, `assets/images/mascot/badge-${mood}.png`), path.join(res, `mochi_${mood}.png`));

    const lib = path.dirname(require.resolve('react-native-alarm-scheduler/package.json', { paths: [projectRoot] }));
    const src = path.join(lib, 'android/src/main/java/expo/modules/alarm');
    insertBefore(path.join(src, 'AlarmSchedulerOptions.kt'), 'internal fun JSONObject.optStringOrNull(', `${MARK}: 0 when the picture is missing, the alarm then rings without it
internal fun AlarmSchedulerOptions.mascot(context: android.content.Context): Int = context.resources.getIdentifier(
  if (metadata.optString("mood") == "worried") "mochi_worried" else "mochi_ring", "drawable", context.packageName
)

`);
    insertBefore(path.join(src, 'AlarmSchedulerNotifications.kt'), '    return builder.build()\n', `    ${MARK}
    options.mascot(context).takeIf { it != 0 }?.let { builder.setLargeIcon(Icon.createWithResource(context, it)) }

`);
    // weight: the picture only gets the space that is left, so large text never pushes the Answer button off the screen
    insertBefore(path.join(src, 'AlarmSchedulerRingActivity.kt'), `    root.addView(
      TextView(this).apply {
        text = SimpleDateFormat(`, `    ${MARK}
    resolved?.mascot(this)?.takeIf { it != 0 }?.let { picture ->
      root.addView(
        android.widget.ImageView(this).apply {
          setImageResource(picture)
          importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        },
        LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f).apply { bottomMargin = dp(16) }
      )
    }

`);
    return c;
  }]);
