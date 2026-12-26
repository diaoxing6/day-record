import Foundation

#if !JOURNAL_TEST
#error("The local cloud fixture needs -D JOURNAL_TEST")
#endif

// All fixtures, including both device stores, live under a unique build directory.
let files = FileManager.default
let root = URL(fileURLWithPath: files.currentDirectoryPath, isDirectory: true)
    .appendingPathComponent(".build", isDirectory: true)
    .appendingPathComponent("cloud-tests-" + UUID().uuidString, isDirectory: true)
var assertions = 0

func check(_ value: @autoclosure () throws -> Bool, line: Int = #line) throws {
    guard try value() else { fatalError("Cloud assertion failed at line \(line)") }
    assertions += 1
}

func rejected<T>(_ body: () throws -> T, line: Int = #line) throws {
    do { _ = try body() }
    catch { try check(!error.localizedDescription.isEmpty, line: line); return }
    fatalError("Expected an error at line \(line)")
}

func folder(_ path: String) throws -> URL {
    let location = root.appendingPathComponent(path, isDirectory: true)
    try files.createDirectory(at: location, withIntermediateDirectories: true)
    return location
}

func text(_ file: URL) throws -> String {
    try String(contentsOf: file, encoding: .utf8)
}

func identity(_ file: URL) throws -> UInt64 {
    let attr = try files.attributesOfItem(atPath: file.path)
    return (attr[.systemFileNumber] as! NSNumber).uint64Value
}

func checkPull(_ client: CloudFiles, _ expected: [String], own: Bool, enabled: Bool = true, line: Int = #line) throws {
    let read = try client.pull()
    try check(read["enabled"] as? Bool == enabled, line: line)
    try check(read["own"] as? Bool == own, line: line)
    try check(read["peers"] as? Int == expected.count - (own ? 1 : 0), line: line)
    try check(read["waiting"] as? Bool == false, line: line)
    try check((read["snapshots"] as? [String])?.sorted() == expected.sorted(), line: line)
}

func exercise() throws {
    let mac = try folder("Mac")
    defer { try? files.removeItem(at: root) }
    let phone = try folder("Phone")
    let cloud = try folder("Scriptable")
    let script = root.appendingPathComponent("source.js")
    let installed = cloud.appendingPathComponent("一日小记.js")
    let unrelated = cloud.appendingPathComponent("其他脚本.js")
    let shared = cloud.appendingPathComponent("OneDaySync", isDirectory: true)
    let diary = mac.appendingPathComponent("journal.json")
    let backups = mac.appendingPathComponent("Backups", isDirectory: true)
    let previous = backups.appendingPathComponent("previous.json")
    let original = #"{"version":1,"entries":[[-30,450,"睡觉"]]}"#
    let phoneOnly = #"{"version":1,"entries":[[420,20,"玩手机"]]}"#
    let combined = #"{"version":1,"entries":[[-30,450,"睡觉"],[420,20,"玩手机"]]}"#
    let empty = #"{"version":1,"entries":[]}"#
    try original.write(to: diary, atomically: true, encoding: .utf8)
    try "// Test script".write(to: script, atomically: true, encoding: .utf8)
    try "// Do not replace".write(to: unrelated, atomically: true, encoding: .utf8)

    // Upgrading a legacy file preserves the visible records and snapshots the exact old file.
    let old = try JournalStore(directory: mac)
    try check(try old.load() == original)
    try check(try old.loadSyncState() == "")
    let macClient = try CloudFiles(directory: mac)
    let phoneClient = try CloudFiles(directory: phone)
    let m = macClient.device
    let p = phoneClient.device
    try check(m != p && UUID(uuidString: m) != nil && UUID(uuidString: p) != nil)
    let a = #"{"format":"one-day-sync/1","devices":[["\#(m)",1]],"records":[[0,1,0,1,[-30,450,"睡觉"]]]}"#
    let b = #"{"format":"one-day-sync/1","devices":[["\#(p)",1]],"records":[[0,1,0,1,[420,20,"玩手机"]]]}"#
    let both = #"{"format":"one-day-sync/1","devices":[["\#(m)",1],["\#(p)",1]],"records":[[0,1,0,1,[-30,450,"睡觉"]],[1,1,1,1,[420,20,"玩手机"]]]}"#
    try old.commitSynced(original, state: a)
    try check(try text(previous) == original)
    try check(try old.loadSyncState() == a)
    let migrated = try text(diary)
    let originalID = try identity(diary)
    let reopened = try JournalStore(directory: mac)
    try check(try reopened.load() == original)
    try check(try reopened.loadSyncState() == a)
    try check(try reopened.validate(migrated) == original)
    try reopened.commitSynced(original, state: a)
    try check(try identity(diary) == originalID)
    try check(try text(previous) == original)
    try rejected { try reopened.commitSynced(combined, state: "") }
    try rejected { try reopened.commitSynced(#"{"version":1,"entries":[[0,20,"x"],[10,20,"y"]]}"#, state: both) }
    try check(try text(diary) == migrated)
    try check(try reopened.loadSyncState() == a)

    // Connection and reconnection install only the requested script.
    try checkPull(macClient, [], own: false, enabled: false)
    try rejected { try macClient.push(a) }
    try macClient.connect(cloud, script: script)
    try check(try text(installed) == text(script))
    let scriptID = try identity(installed)
    try macClient.connect(cloud, script: script)
    try phoneClient.connect(cloud, script: script)
    try check(try identity(installed) == scriptID)
    try check(try text(unrelated) == "// Do not replace")
    let other = shared.appendingPathComponent("personal.json")
    try "kept".write(to: other, atomically: true, encoding: .utf8)
    let resumed = try CloudFiles(directory: mac)
    try check(resumed.enabled && resumed.device == m)
    try check(resumed.lastRoot?.standardizedFileURL.path == cloud.standardizedFileURL.path)
    try checkPull(resumed, [], own: false)
    try rejected { try resumed.push("") }

    // Both installations write distinct snapshots, even if one came online later.
    let mFile = shared.appendingPathComponent("device-\(m).json")
    let pFile = shared.appendingPathComponent("device-\(p).json")
    try resumed.push(a)
    let mID = try identity(mFile)
    try resumed.push(a)
    try check(try identity(mFile) == mID)
    try checkPull(resumed, [a], own: true)
    try checkPull(phoneClient, [a], own: false)
    let phoneStore = try JournalStore(directory: phone)
    try check(try phoneStore.load() == empty)
    try phoneStore.commitSynced(phoneOnly, state: b)
    try phoneClient.push(phoneStore.loadSyncState())
    try checkPull(resumed, [a,b], own: true)
    try checkPull(phoneClient, [a,b], own: true)
    try check(try text(mFile) == a)
    try check(try text(pFile) == b)

    // The separate sync.js suite tests merging. Here both sides persist its result.
    try reopened.commitSynced(combined, state: both)
    try rejected { try old.commitSynced(original, state: a) }
    try check(try text(previous) == migrated)
    try resumed.push(reopened.loadSyncState())
    try check(try text(pFile) == b)
    try checkPull(phoneClient, [both,b], own: true)
    try phoneStore.commitSynced(combined, state: both)
    try phoneClient.push(both)
    try checkPull(resumed, [both,both], own: true)
    for directory in [phone,mac] {
        let afterQuit = try JournalStore(directory: directory)
        try check(try afterQuit.load() == combined)
        try check(try afterQuit.loadSyncState() == both)
    }
    let prior = try text(diary)
    try reopened.commitSynced(original, state: a, restoring: true)
    let protected = try files.contentsOfDirectory(at: backups, includingPropertiesForKeys: nil)
        .filter { $0.lastPathComponent.hasPrefix("before-restore-") }
    try check(protected.count == 1)
    try check(try text(protected[0]) == prior)
    try check(try reopened.load() == original)
    try check(try reopened.loadSyncState() == a)

    // Lost folder, unrelated items, script name collision, and invalid device files.
    let parked = root.appendingPathComponent("Offline", isDirectory: true)
    try files.moveItem(at: cloud, to: parked)
    try rejected { try resumed.pull() }
    try rejected { try resumed.push(a) }
    try check(!files.fileExists(atPath: cloud.path))
    try files.moveItem(at: parked, to: cloud)
    try checkPull(resumed, [both,both], own: true)
    try resumed.disconnect()
    try resumed.disconnect()
    let disconnected = try CloudFiles(directory: mac)
    try check(disconnected.device == m && disconnected.lastRoot == nil)
    try checkPull(disconnected, [], own: false, enabled: false)
    try rejected { try disconnected.push(a) }
    try check(try text(mFile) == both)
    try check(try text(pFile) == both)
    try check(try text(unrelated) == "// Do not replace")
    try check(try text(other) == "kept")
    let conflict = try folder("Scriptable-copy")
    let existing = conflict.appendingPathComponent("一日小记.js")
    try "mine".write(to: existing, atomically: true, encoding: .utf8)
    try rejected { try disconnected.connect(conflict, script: script) }
    try check(!disconnected.enabled)
    try check(try text(existing) == "mine")
    try disconnected.connect(cloud, script: script)
    try checkPull(disconnected, [both,both], own: true)
    let link = shared.appendingPathComponent("device-link.json")
    try files.createSymbolicLink(at: link, withDestinationURL: other)
    try rejected { try disconnected.pull() }
    try check(try text(other) == "kept")
    print("Passed \(assertions) local cloud and migration assertions")
}

try exercise()
