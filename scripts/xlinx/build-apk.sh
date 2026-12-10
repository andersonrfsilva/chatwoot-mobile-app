#!/usr/bin/env bash
# Builds the "Chatwoot XLinx" release APK (arm64) from this checkout.
# Env overrides: XLINX_BUILD_DIR, XLINX_NODE_MODULES, XLINX_OUT, ANDROID_HOME, XLINX_ANDROID_PACKAGE.
set -euo pipefail

src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
# Build from a short path: under /tmp, mergeReleaseResources fails.
dest="${XLINX_BUILD_DIR:-$HOME/.cache/cw-xlinx-build}"
node_modules="$(realpath "${XLINX_NODE_MODULES:-$src/node_modules}")"
out="${XLINX_OUT:-$dest/Chatwoot-XLinx.apk}"

[ -d "$node_modules/.bin" ] || { echo "node_modules not found: $node_modules (set XLINX_NODE_MODULES)" >&2; exit 1; }
mkdir -p "$dest/tmp"
# Generated dirs (android/, node_modules) are not copied or deleted; prebuild --clean recreates android/.
rsync -a --delete --exclude=/.git --exclude=/node_modules --exclude=/android --exclude=/tmp "$src"/ "$dest"/
ln -sfn "$node_modules" "$dest/node_modules"
cd "$dest"

export CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true
export TMPDIR="$dest/tmp" ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# Local watcher notifications instead of FCM; app.config.ts drops the Firebase plugin and ProGuard.
export EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1
export EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION="${EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION:-3.13.0}"
# pnpm virtual store, so Metro and Node resolve transitive dependencies of the symlinked node_modules.
export XLINX_PNPM_STORE="$node_modules/.pnpm/node_modules"
export NODE_PATH="$XLINX_PNPM_STORE"

node_modules/.bin/expo prebuild --platform android --no-install --clean
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain --max-workers=4)
cp android/app/build/outputs/apk/release/app-release.apk "$out"
ls -la "$out"
