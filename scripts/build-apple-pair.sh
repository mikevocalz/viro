#!/usr/bin/env bash
# Build the iOS bridge and both Apple renderers in disposable sibling checkouts.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${GITHUB_ACTIONS:-}" != "true" ]]; then
  echo "Run this workflow in GitHub Actions. It replaces tracked binaries in a disposable checkout." >&2
  exit 1
fi
: "${VIROCORE_COMMIT:?Set VIROCORE_COMMIT to the pinned 40-character source SHA}"
[[ "$(git -C ../virocore rev-parse HEAD)" = "$VIROCORE_COMMIT" ]]
for repo in . ../virocore; do
  if [[ -n "$(git -C "$repo" status --porcelain)" ]]; then
    echo "Use clean, dedicated build checkouts for Viro and ViroCore" >&2
    exit 1
  fi
done
for sdk in iphoneos iphonesimulator xros xrsimulator; do
  xcrun --sdk "$sdk" --show-sdk-path
done
for sdk in xros xrsimulator; do
  for library in freetype/libfreetype bullet/libBulletCollision bullet/libBulletDynamics bullet/libLinearMath reactvisioncca/libreactvisioncca; do
    test -s "../virocore/ios/Libraries/${library%/*}/$sdk/${library#*/}.a"
  done
done

# Starting with the old slices present would let a skipped Xcode stage pass.
# Only move the outputs in the dedicated build environment, after preflight.
backup="$(mktemp -d)"
mv ios/dist/lib/ViroReact.xcframework "$backup/ViroReact.xcframework"
mv ios/dist/ViroRenderer/ViroKit.xcframework "$backup/ViroKit.xcframework"
(cd ../virocore/ios && pod install)
bash ../virocore/scripts/build_ios_framework.sh
ditto ../virocore/ios/dist/ViroKit.xcframework ios/dist/ViroRenderer/ViroKit.xcframework
cp ../virocore/ios/dist/ViroKit.podspec ios/dist/ViroRenderer/
# The bridge checkout can carry an older RN pod graph after an SDK update.
# Resolve against the exact npm-ci version in this disposable checkout.
rn_version="$(node -p "require('react-native/package.json').version")"
if [[ -f ios/Podfile.lock ]] && ! grep -Fq "  - React-Core ($rn_version):" ios/Podfile.lock; then
  mv ios/Podfile.lock "$backup/Podfile.lock"
fi
(cd ios && pod install)
grep -Fq "  - React-Core ($rn_version):" ios/Podfile.lock
for sdk in iphoneos iphonesimulator; do
  xcodebuild -workspace ios/ViroReact.xcworkspace -scheme ViroReact \
    -configuration Release -sdk "$sdk" -derivedDataPath "$backup/derived" \
    ARCHS=arm64 ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO build
done
bash scripts/check-ios-bridge.sh
bash ../virocore/ios/build_visionos.sh Release
for slice in ios-arm64 ios-arm64-simulator; do
  xcrun lipo "ios/dist/ViroRenderer/ViroKit.xcframework/$slice/ViroKit.framework/ViroKit" -verify_arch arm64
  xcrun lipo "ios/dist/lib/ViroReact.xcframework/$slice/libViroReact.a" -verify_arch arm64
done
for slice in xros-arm64 xros-arm64_x86_64-simulator; do
  framework="ios/dist/ViroRendererVisionOS/ViroKit.xcframework/$slice"
  xcrun lipo "$framework/libViroKitVisionOS.a" -verify_arch arm64
  test -s "$framework/Headers/ViroKit/ViroKit.h"
done
test -s ios/dist/ViroRendererVisionOS/ViroShadersSource.txt
