#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
mkdir -p build
swiftc -swift-version 5 -parse-as-library MotionTuner/Models.swift MotionTuner/TunerEngine.swift \
  MotionTuner/AppModel.swift MotionTuner/TimelineView.swift MotionTuner/TimelinePointerView.swift \
  tools/test-pointer.swift -o build/test-pointer
if [[ "${1:-}" == "--preview" ]]; then
  QA_BUNDLE="$ROOT_DIR/build/PointerQA.app"
  mkdir -p "$QA_BUNDLE/Contents/MacOS" "$QA_BUNDLE/Contents/Resources"
  cp build/test-pointer "$QA_BUNDLE/Contents/MacOS/PointerQA"
  cp Core/TunerCore.js "$QA_BUNDLE/Contents/Resources/TunerCore.js"
  cat > "$QA_BUNDLE/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>PointerQA</string>
<key>CFBundleIdentifier</key><string>app.tianrong.motion-tuner.pointer-qa</string>
<key>CFBundleName</key><string>关键帧鼠标拖动验收</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
  codesign --force --sign - "$QA_BUNDLE"
  /usr/bin/open -n "$QA_BUNDLE" --args --preview
else
  ./build/test-pointer
fi
