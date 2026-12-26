#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-release}" in
  release|test) ;;
  *) echo "用法：./build-mac.sh [release|test]" >&2; exit 2 ;;
esac
src="$PWD/mac"
out="$PWD/.build"
cache="$out/SwiftModuleCache"
mkdir -p "$cache" "$out"
python3 "$PWD/phone/bundle.py"
if [ "${1:-release}" = test ]; then
  dest="$PWD/build/JournalTest.app"
  archs=("$(uname -m)")
  args=(-D JOURNAL_TEST -Onone)
else
  dest="$PWD/build/一日小记同步版.app"
  archs=(arm64 x86_64)
  args=(-O)
fi
contents="$dest/Contents"
mkdir -p "$contents/Resources/zh-Hans.lproj" "$contents/MacOS"
cp "$src/Info.plist" "$contents/"
if [ "${1:-release}" = test ]; then
  plutil -replace CFBundleIdentifier -string local.oneday.TimeJournal.Test "$contents/Info.plist"
  plutil -replace CFBundleDisplayName -string '一日小记测试' "$contents/Info.plist"
  plutil -replace CFBundleName -string '一日小记测试' "$contents/Info.plist"
fi
plutil -lint "$contents/Info.plist"
cp "$src/"{index.html,journal.css,journal.js,sync.js,link.js,sync.css} "$PWD/icon/Journal.icns" "$contents/Resources/"
cp "$PWD/build/一日小记.js" "$contents/Resources/iPhone.js"
targets=()
for cpu in "${archs[@]}"; do
  binary="$out/${1:-release}-$cpu"
  swiftc -swift-version 5 -module-cache-path "$cache" -target "$cpu-apple-macosx13.0" "${args[@]}" "$src/"*.swift -o "$binary"
  targets+=("$binary")
done
lipo -create "${targets[@]}" -output "$contents/MacOS/DayJournal"
chmod 755 "$contents/MacOS/DayJournal"
codesign --force --sign - --timestamp=none "$dest"
codesign --verify --strict --verbose=2 "$dest"
file "$contents/MacOS/DayJournal"
echo "已生成 $dest"
