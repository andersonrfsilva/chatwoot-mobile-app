# Chatwoot XLinx build

Fork variant of the Chatwoot Android app, built without Firebase.

What it changes (all committed; no overlay needed):

- App name `Chatwoot XLinx`, package `com.chatwoot.app.test` (override with `XLINX_ANDROID_PACKAGE`).
- `EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1` (set by the build script): no Firebase app plugin, no ProGuard, FCM handlers skipped.
- A foreground service keeps a silent, non-dismissible "Chatwoot conectado" notification and shows
  conversation cards from ActionCable events while the app is backgrounded. On by default after sign-in;
  can be turned off in Settings.
- `XLINX_PNPM_STORE` (set by the script) adds the pnpm virtual store to Metro's `nodeModulesPaths`.

Build (needs Android SDK, JDK, and installed `node_modules`):

    scripts/xlinx/build-apk.sh

The script copies the tree to `~/.cache/cw-xlinx-build` (building under `/tmp` fails at `mergeReleaseResources`),
runs `expo prebuild` and `gradlew :app:assembleRelease` (arm64-v8a only) and writes
`~/.cache/cw-xlinx-build/Chatwoot-XLinx.apk`. Overrides: `XLINX_BUILD_DIR`, `XLINX_NODE_MODULES`, `XLINX_OUT`, `ANDROID_HOME`.

Install: `adb install -r ~/.cache/cw-xlinx-build/Chatwoot-XLinx.apk`
