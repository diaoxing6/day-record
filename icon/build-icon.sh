#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p Journal.iconset .cache
xcrun swiftc -module-cache-path "$PWD/.cache" Icon.swift -o .draw-icon
./.draw-icon
sips -g pixelHeight -g pixelWidth Journal.icns
