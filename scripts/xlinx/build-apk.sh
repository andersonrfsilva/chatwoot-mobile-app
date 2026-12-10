#!/usr/bin/env bash
# Builds the "Chatwoot XLinx" release APK (arm64) in this checkout; android/ is generated and git/Syncthing-ignored.
# Env overrides: ANDROID_HOME, XLINX_ANDROID_PACKAGE.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
[ -x node_modules/.bin/expo ] || { echo "run: npx pnpm@10.11.0 install --frozen-lockfile" >&2; exit 1; }

export CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# Local watcher notifications instead of FCM; app.config.ts drops the Firebase plugin and ProGuard.
export EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1
export EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION="${EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION:-3.13.0}"

node_modules/.bin/expo prebuild --platform android --no-install --clean
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain --max-workers=4)
ls -la "$PWD/android/app/build/outputs/apk/release/app-release.apk"
