#!/usr/bin/env bash
# Builds the "Chatwoot XLinx" release APK (arm64) from an annotated release tag, never from the working tree:
# the tag is exported (git archive) into a fresh /tmp dir with its own node_modules
# (a symlinked node_modules from outside the copy breaks mergeReleaseResources).
# Usage: scripts/xlinx/build-apk.sh <tag>   (cut one with: ~/Desenvolvimento/_geral/release.sh tag .)
# Env overrides: XLINX_BUILD_DIR, ANDROID_HOME, XLINX_ANDROID_PACKAGE, RELEASE_SH.
set -euo pipefail

tag="${1:?usage: scripts/xlinx/build-apk.sh <annotated tag>}"
src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
dest="${XLINX_BUILD_DIR:-/tmp/chatwoot-xlinx-build}"
rm -rf "$dest"
"${RELEASE_SH:-$HOME/Desenvolvimento/_geral/release.sh}" export "$src" "$tag" "$dest" >/dev/null
printf '%s %s\n' "$tag" "$(git -C "$src" rev-parse "$tag^{commit}")" > "$dest/RELEASE"
cd "$dest"
npx -y pnpm@10.11.0 install --frozen-lockfile --prefer-offline

export CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 SENTRY_DISABLE_AUTO_UPLOAD=true
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
# Local watcher notifications instead of FCM; app.config.ts drops the Firebase plugin and ProGuard.
export EXPO_PUBLIC_CHATWOOT_TEST_NO_FCM=1
export EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION="${EXPO_PUBLIC_MINIMUM_CHATWOOT_VERSION:-3.13.0}"

node_modules/.bin/expo prebuild --platform android --no-install --clean
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain --max-workers=4)
apk="$dest/chatwoot-xlinx-$tag.apk"
cp android/app/build/outputs/apk/release/app-release.apk "$apk"
echo "$apk ($(cat RELEASE), sha256 $(sha256sum "$apk" | cut -d' ' -f1))"
