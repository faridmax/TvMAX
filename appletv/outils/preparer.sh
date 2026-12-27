#!/bin/bash
# Télécharge VLC pour tvOS et XcodeGen, puis crée TvMAX.xcodeproj. À lancer sur un Mac avec Xcode.
set -euo pipefail
cd "$(dirname "$0")/.."
VLC=TVVLCKit-3.7.3-319ed2c0-79128878.tar.xz
mkdir -p Frameworks .outils
if [ ! -d Frameworks/TVVLCKit.xcframework ]; then
  curl -fsSL --retry 3 -o .outils/vlc.tar.xz "https://download.videolan.org/pub/cocoapods/prod/$VLC"
  tar -xJf .outils/vlc.tar.xz -C .outils
  mv "$(find .outils -name TVVLCKit.xcframework -type d | head -1)" Frameworks/
fi
if [ ! -d .outils/xcodegen ]; then
  curl -fsSL --retry 3 -o .outils/xcodegen.zip https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
  unzip -q .outils/xcodegen.zip -d .outils
fi
[ -d Assets.xcassets ] || xcrun --sdk macosx swift outils/icones.swift
.outils/xcodegen/bin/xcodegen generate
