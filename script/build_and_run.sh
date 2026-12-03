#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-run}"
case "$MODE" in
  run|--debug|--logs|--telemetry|--verify) ;;
  *) echo "usage: $0 [--debug|--logs|--telemetry|--verify]" >&2; exit 2 ;;
esac

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="MotionTuner"
BUNDLE_ID="app.tianrong.motion-tuner"
BUILD_DIR="$ROOT_DIR/DerivedData"
APP_BUNDLE="$BUILD_DIR/Build/Products/Debug/$APP_NAME.app"
cd "$ROOT_DIR"

pkill -x "$APP_NAME" >/dev/null 2>&1 || true
xcodebuild -quiet -project MotionTuner.xcodeproj -scheme MotionTuner \
  -configuration Debug -destination 'platform=macOS' -derivedDataPath "$BUILD_DIR" build

case "$MODE" in
  run) /usr/bin/open -n "$APP_BUNDLE" ;;
  --debug) lldb -- "$APP_BUNDLE/Contents/MacOS/$APP_NAME" ;;
  --logs)
    /usr/bin/open -n "$APP_BUNDLE"
    /usr/bin/log stream --info --style compact --predicate "process == \"$APP_NAME\""
    ;;
  --telemetry)
    /usr/bin/open -n "$APP_BUNDLE"
    /usr/bin/log stream --info --style compact --predicate "subsystem == \"$BUNDLE_ID\""
    ;;
  --verify)
    /usr/bin/open -n "$APP_BUNDLE"
    sleep 2
    pgrep -x "$APP_NAME" >/dev/null
    echo "$APP_NAME launched successfully."
    ;;
esac
