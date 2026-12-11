# Chatwoot XLinx build

Fork variant of the Chatwoot Android app, built without Firebase.

What it changes (all committed; no overlay needed):

- App name `Chatwoot XLinx`, package `com.chatwoot.app.test` (override with `XLINX_ANDROID_PACKAGE`).
- `EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1` (set by the build script): no Firebase app plugin, no ProGuard, FCM handlers skipped.
- A foreground service keeps a silent, non-dismissible "Chatwoot conectado" notification and shows
  conversation cards from ActionCable events while the app is backgrounded. On by default after sign-in;
  can be turned off in Settings.

Build (needs Android SDK and JDK), only from an annotated tag on the current branch:

    ~/Desenvolvimento/_geral/release.sh tag .      # prints the tag, e.g. v2026.12.10
    scripts/xlinx/build-apk.sh <tag>

Exports the tag (`git archive`; lightweight or off-branch tags are refused) into a fresh `/tmp/chatwoot-xlinx-build`
(override `XLINX_BUILD_DIR`), installs its own `node_modules` there, runs `expo prebuild` and
`gradlew :app:assembleRelease` (arm64-v8a only), and writes
`/tmp/chatwoot-xlinx-build/chatwoot-xlinx-<tag>.apk`. The tag and commit are in `/tmp/chatwoot-xlinx-build/RELEASE`;
the script prints them with the APK's sha256.

Install: `adb install -r /tmp/chatwoot-xlinx-build/chatwoot-xlinx-<tag>.apk`. Over the Tailscale relay a streamed install
fails; push first: `adb push <apk> /data/local/tmp/cw.apk && adb shell pm install -r /data/local/tmp/cw.apk`.

Persisted Redux state survives upgrades with the old shape (`ROOT_PERSIST_VERSION` unchanged). A field added to a
persisted slice is `undefined` after the upgrade until it is written: guard it (`state.x ??= {}`) or bump the version.
A crash there shows only the app's "Something went wrong" screen; the stack is in `adb logcat ReactNativeJS:E`.
