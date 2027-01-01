# Preview build: last known working settings

The preview build is the standalone Android app. It does not need `npx expo start`.

**Status: worked** (confirmed on 2026-12-11). If a later preview build breaks, compare it with this one.

| | |
| --- | --- |
| Build | [5f75fdc6](https://expo.dev/accounts/archcoshi/projects/carealarm/builds/5f75fdc6-d33a-4eb1-a780-9ba918996a33) (download expires 2026-12-24) |
| Built | 2026-12-11, 6:57 AM to 7:20 AM Philippine time |
| Code | commit `95edfc4` **plus changes that were not committed yet**, so that commit alone does not reproduce it |
| App | `com.archcoshi.carealarm` 1.0.0 (1), 76 MB |

## Build it again

```powershell
npx eas-cli@latest build -p android --profile preview
```

## Settings that matter

| Setting | Value | Where | Why |
| --- | --- | --- | --- |
| Code shrinking (R8) | **off**: `"enableMinifyInReleaseBuilds": false` | [app.json](app.json), `expo-build-properties` | Expo 58 turns it on, and the app then crashed on opening: R8 removed the constructor of `WorkDatabase_Impl`. The keep rule in `extraProguardRules` fixes that (checked on an emulator, 2027-01-01, up to the login screen). Test with `--profile preview-r8` before turning it on for production: login, an alarm on a locked phone, a missed-dose alert, a video call |
| Build command | `:app:assembleRelease -PreactNativeArchitectures=arm64-v8a` | [eas.json](eas.json), `preview` | Makes an APK for 64-bit phones only. Larger APKs failed to install with "package appears to be invalid" |
| Distribution | `internal` | [eas.json](eas.json) | Gives a download link instead of a store file |
| Environment | `preview` | [eas.json](eas.json) | Loads the variables below |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | set | Expo, `preview` environment | `.env.local` is not uploaded |
| Firebase | `./google-services.json` | [app.json](app.json), `android.googleServicesFile` | Missed-dose alerts and incoming calls |
| Signing | Expo's keystore, `Lwn6820IEK` | Expo credentials | A different key cannot install over the app already on a phone |

Versions: Expo SDK 58, React Native 0.88.1, Node 22.23.5, JDK 17, NDK 27.1.12297006, compile SDK 37, target SDK 36, min SDK 24 (Android 7).

## Before each preview build

- `metro.config.js` and `.preview-stub.js` must **not** be in the project. They are temporary, for viewing the app in a web browser, and replace video calls, notifications and background sync with empty code.
- Run any new `supabase/add-*.sql` file on the live database first.
