#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="$PWD/.build"
cache="$out/SwiftModuleCache"
mkdir -p "$cache"
for suite in store csv; do
  case "$suite" in
    store) source_file=mac/JournalStore.swift ;;
    csv) source_file=mac/JournalCSV.swift ;;
  esac
  swiftc -swift-version 5 -module-cache-path "$cache" "$source_file" "tests/$suite/main.swift" -o "$out/test-$suite"
  "$out/test-$suite"
done
swiftc -swift-version 5 -D JOURNAL_TEST -module-cache-path "$cache" mac/CloudFiles.swift mac/JournalStore.swift tests/cloud/main.swift -o "$out/cloud-tests"
"$out/cloud-tests"
if command -v node >/dev/null 2>&1; then
  node --check mac/journal.js
  node tests/periods.cjs
  node tests/sync.cjs
  node tests/phone.cjs
  node tests/link.cjs
else
  echo '已跳过 JavaScript 检查和日期统计测试，运行这些测试需要 Node.js。'
fi
