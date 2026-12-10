# Chatwoot XLinx build

Fork variant of the Chatwoot Android app, built without Firebase.

What it changes (all committed; no overlay needed):

- App name `Chatwoot XLinx`, package `com.chatwoot.app.test` (override with `XLINX_ANDROID_PACKAGE`).
- `EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1` (set by the build script): no Firebase app plugin, no ProGuard, FCM handlers skipped.
- A foreground service keeps a silent, non-dismissible "Chatwoot conectado" notification and shows
  conversation cards from ActionCable events while the app is backgrounded. On by default after sign-in;
  can be turned off in Settings.

Build (needs Android SDK, JDK, and `npx pnpm@10.11.0 install --frozen-lockfile`):

    scripts/xlinx/build-apk.sh

Runs `expo prebuild` and `gradlew :app:assembleRelease` (arm64-v8a only) in this checkout and writes
`android/app/build/outputs/apk/release/app-release.apk`.

Install: `adb install -r android/app/build/outputs/apk/release/app-release.apk`
