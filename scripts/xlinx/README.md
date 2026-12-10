# Chatwoot XLinx build

Fork variant of the Chatwoot Android app, built without Firebase.

What it changes (all committed; no overlay needed):

- App name `Chatwoot XLinx`, package `com.chatwoot.app.test` (override with `XLINX_ANDROID_PACKAGE`).
- `EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1` (set by the build script): no Firebase app plugin, no ProGuard, FCM handlers skipped.
- A foreground service keeps a silent, non-dismissible "Chatwoot conectado" notification and shows
  conversation cards from ActionCable events while the app is backgrounded. On by default after sign-in;
  can be turned off in Settings.

Build (needs Android SDK and JDK):

    scripts/xlinx/build-apk.sh

Copies the checkout to `/tmp/chatwoot-xlinx-build` (override `XLINX_BUILD_DIR`), installs its own `node_modules`
there, runs `expo prebuild` and `gradlew :app:assembleRelease` (arm64-v8a only) and writes
`/tmp/chatwoot-xlinx-build/android/app/build/outputs/apk/release/app-release.apk`.

Install: `adb install -r /tmp/chatwoot-xlinx-build/android/app/build/outputs/apk/release/app-release.apk`
