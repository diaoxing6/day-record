import Foundation

var checks = 0
func check(_ value: @autoclosure () throws -> Bool, line: Int = #line) throws {
    if try !value() { fatalError("Line \(line) failed") }
    checks += 1
}
func reject<T>(_ run: () throws -> T, line: Int = #line) throws {
    do { _ = try run() }
    catch { try check(!error.localizedDescription.isEmpty, line: line); return }
    fatalError("Expected rejection on line \(line)")
}

let fm = FileManager.default
let root = URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent(".build/store-tests")
    .appendingPathComponent(UUID().uuidString)
let file = root.appendingPathComponent("journal.json")
let backups = root.appendingPathComponent("Backups")
let previous = backups.appendingPathComponent("previous.json")
let store = try JournalStore(directory: root)
let empty = #"{"version":1,"entries":[]}"#
func payload(_ rows: String) -> String { #"{"version":1,"entries":[\#(rows)]}"# }
let first = payload(#"[-30,450,"睡觉"],[420,30,"玩手机"]"#)
let second = payload(#"[-30,450,"睡觉"],[420,30,"玩手机"],[450,10,"学习 📚"]"#)
let third = payload(#"[-36816480,1439,"运动"],[68374079,1,"保留边界"]"#)
func filenames() throws -> [String] { try fm.contentsOfDirectory(atPath: backups.path) }

try check(try store.load() == empty)
try store.save(first)
try check(try JournalStore(directory: root).load() == first)
try store.save(second)
try check(try String(contentsOf: previous, encoding: .utf8) == first)
try store.save(third)
try check(try String(contentsOf: previous, encoding: .utf8) == second)
try check(try store.load() == third)
let daily = try filenames().first { $0.hasPrefix("daily-") }!
try check(try String(contentsOf: backups.appendingPathComponent(daily), encoding: .utf8) == first)
let invalid = [
    "", "invalid", "[]", "{}", "{\"version\":2,\"entries\":[]}", "{\"entries\":[]}",
    "{\"version\":true,\"entries\":[]}", "{\"version\":1,\"entries\":null}",
    payload("[0,1,5]"), payload("[0,1,\"\"]"), payload("[0,1,\"  \"]"), payload("[0,1,\"\\n\"]"),
    payload("[0,1,\"\\u0000name\"]"), payload("[0,1,\"a\\nb\"]"), payload("[0,1,\"\\ufeff\"]"),
    payload("[true,1,\"name\"]"), payload("[1,true,\"name\"]"), payload("[1.2,1,\"name\"]"),
    payload("[0,0,\"a\"]"), payload("[0,1440,\"a\"]"), payload("[0,-1,\"a\"]"),
    payload("[0,1,\"a\",3]"), payload("[0,1]"),
    payload("[0,30,\"a\"],[29,1,\"b\"]"), payload("[10,1,\"a\"],[0,2,\"b\"]"),
    payload("[-36816481,1,\"a\"]"), payload("[68374079,2,\"a\"]"),
    payload("[9223372036854775807,10,\"a\"]"), payload("[0,9223372036854775807,\"a\"]"),
    payload("[0,1,\"\(String(repeating:"😀",count:13))\"]")
]
for item in invalid {
    try reject { try store.save(item) }
    try reject { try store.restore(item) }
    try check(try store.load() == third)
}
try check(try store.validate(payload("[0,1,\"\(String(repeating:"😀",count:12))\"]")).contains("😀"))
try check(try store.restore(first) == first)
let restored = try filenames().first { $0.hasPrefix("before-restore-") }!
try check(try String(contentsOf: backups.appendingPathComponent(restored), encoding: .utf8) == third)
try check(try store.load() == first)

let stale = try JournalStore(directory: root)
try check(try stale.load() == first)
try store.save(second)
try reject { try stale.save(third) }
try check(try store.load() == second)

let bad = Data([0xff, 0xfe, 0xb3])
try bad.write(to: file, options: .atomic)
try reject { try store.load() }
try reject { try store.save(second) }
try reject { try JournalStore(directory: root).save(first) }
try check(try Data(contentsOf: file) == bad)
try check(try store.restore(first) == first)
let preserved = try filenames().filter { $0.hasPrefix("before-restore-") }.map { try Data(contentsOf: backups.appendingPathComponent($0)) }
try check(preserved.contains(bad))

try "custom".write(to: backups.appendingPathComponent("notes.json"), atomically: true, encoding: .utf8)
for i in 1...18 {
    let filename = String(format: "daily-1999-12-%02d.json", i)
    try first.write(to: backups.appendingPathComponent(filename), atomically: true, encoding: .utf8)
}
try fm.moveItem(at: backups.appendingPathComponent(daily), to: backups.appendingPathComponent("personal.json"))
try store.save(second)
try check(try filenames().filter { $0.hasPrefix("daily-") }.count == 14)
for i in 1...8 { _ = try store.restore(i%2==0 ? first : second) }
try check(try filenames().filter { $0.hasPrefix("before-restore-") }.count == 5)
try check(try filenames().contains("notes.json"))
try check(try filenames().contains("personal.json"))
let large = payload((0..<12000).map { "[\($0*60),60,\"长时间记录\"]" }.joined(separator:","))
try store.save(large)
try check(try JournalStore(directory: root).load() == large)

try fm.moveItem(at: backups, to: root.appendingPathComponent("moved"))
try first.write(to: backups, atomically: true, encoding: .utf8)
try reject { try store.save(second) }
try reject { try store.restore(second) }
try check(try store.load() == large)
try fm.removeItem(at: root)
print("Passed \(checks) storage assertions")
