#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
mkdir -p build
swiftc -swift-version 5 -parse-as-library MotionTuner/Models.swift MotionTuner/TunerEngine.swift \
  MotionTuner/AppModel.swift tools/test-model.swift -o build/test-model
./build/test-model
