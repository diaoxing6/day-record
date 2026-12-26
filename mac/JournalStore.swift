import Foundation

/// The diary uses civil minutes, so changing time zones never moves a recorded interval.
final class JournalStore {
    private struct Problem: LocalizedError {
        let message: String
        init(_ text: String) { message = text }
        var errorDescription: String? { message }
    }

    private struct Journal: Decodable {
        let version: Int
        let entries: [Entry]
    }

    private struct Entry: Codable {
        let start: Int
        let length: Int
        let name: String

        init(from decoder: Decoder) throws {
            var row = try decoder.unkeyedContainer()
            start = try row.decode(Int.self)
            length = try row.decode(Int.self)
            name = try row.decode(String.self)
            guard row.isAtEnd else { throw Problem("记录格式不正确，每条记录需要开始时间、时长和事项名称。") }
        }

        func encode(to encoder: Encoder) throws {
            var row = encoder.unkeyedContainer()
            try row.encode(start)
            try row.encode(length)
            try row.encode(name)
        }
    }

    private let file: URL
    private let backups: URL
    private let fm = FileManager.default
    private let lock = NSLock()
    private var hasRead = false
    private var lastRead: Data?
    private let empty = #"{"version":1,"entries":[]}"#

    init(directory: URL) throws {
        file = directory.appendingPathComponent("journal.json")
        backups = directory.appendingPathComponent("Backups", isDirectory: true)
        do {
            try fm.createDirectory(at: directory, withIntermediateDirectories: true,
                                   attributes: [.posixPermissions: 0o700])
        } catch {
            throw Problem("无法创建记录文件夹，请检查文件夹权限和磁盘可用空间。")
        }
    }

    /// Used for imports as well as normal edits. Never silently drop an invalid entry.
    func validate(_ raw: String) throws -> String {
        guard let journal = try? JSONDecoder().decode(Journal.self, from: Data(raw.utf8)) else {
            throw Problem("无法读取记录，请选择「一日小记」导出的完整 JSON 备份。")
        }
        guard journal.version == 1 else { throw Problem("此备份的版本不受支持，请使用兼容的「一日小记」版本打开。") }
        // The supported range is [1900-01-01, 2100-01-01).
        let first = -36_816_480, end = 68_374_080
        var previousEnd = first
        let whitespace = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{feff}"))
        let disallowed = CharacterSet.newlines.union(CharacterSet(charactersIn: "\u{0}"..."\u{1f}"))
        for (index, entry) in journal.entries.enumerated() {
            guard (first..<end).contains(entry.start), (1..<1440).contains(entry.length),
                  entry.start + entry.length <= end else {
                throw Problem("第 \(index + 1) 条的日期或时长超出范围。")
            }
            guard entry.start >= previousEnd else {
                throw Problem("第 \(index + 1) 条与前面的记录重叠，或没有按开始时间排序。")
            }
            guard entry.name.utf16.count <= 24,
                  !entry.name.trimmingCharacters(in: whitespace).isEmpty,
                  entry.name.rangeOfCharacter(from: disallowed) == nil else {
                throw Problem("第 \(index + 1) 条的事项名称为空、过长或包含无效字符。")
            }
            previousEnd = entry.start + entry.length
        }
        if journal.entries.isEmpty { return empty }
        guard let data = try? JSONEncoder().encode(journal.entries) else { throw Problem("无法整理记录，请检查备份内容。") }
        return #"{"version":1,"entries":\#(String(decoding: data, as: UTF8.self))}"#
    }

    private func readFile() throws -> Data? {
        do { return try Data(contentsOf: file) }
        catch let error as CocoaError where error.code == .fileReadNoSuchFile { return nil }
        catch { throw Problem("无法打开本机记录，请检查数据文件夹和读取权限。") }
    }

    private func checked(_ data: Data?) throws -> String {
        guard let data else { return empty }
        guard let raw = String(data: data, encoding: .utf8), let ok = try? validate(raw) else {
            throw Problem("本机记录无法读取，原文件已保留。请从有效的备份恢复。")
        }
        return ok
    }

    func load() throws -> String {
        lock.lock()
        defer { lock.unlock() }
        let data = try readFile()
        let journal = try checked(data)
        lastRead = data
        hasRead = true
        return journal
    }

    // Commit the visible rows and sync metadata with the same atomic file write.
    func loadSyncState() throws -> String {
        lock.lock()
        defer {lock.unlock()}
        guard let bytes=lastRead else {return ""}
        struct Envelope: Decodable {let sync:String?}
        return try JSONDecoder().decode(Envelope.self,from:bytes).sync ?? ""
    }

    func commitSynced(_ raw:String, state:String, restoring:Bool=false) throws {
        guard !state.isEmpty, state.utf8.count<=32*1024*1024 else {throw Problem("本机同步数据大小异常。")}
        _=try commit(raw,restoring:restoring,state:state)
    }

    func save(_ raw: String) throws {
        _ = try commit(raw, restoring: false)
    }

    func restore(_ raw: String) throws -> String {
        try commit(raw, restoring: true)
    }

    private func commit(_ raw: String, restoring: Bool, state: String? = nil) throws -> String {
        let journal = try validate(raw)
        var incoming = Data(journal.utf8)
        if let state {
            incoming.removeLast()
            incoming.append(Data(#","sync":"#.utf8))
            incoming.append(try JSONEncoder().encode(state))
            incoming.append(125)
        }
        lock.lock()
        defer { lock.unlock() }

        let old = try readFile()
        if !restoring {
            if hasRead && old != lastRead {
                throw Problem("本机记录已在其他地方更改。为避免覆盖，请重新打开「一日小记」再试。")
            }
            if !hasRead { _ = try checked(old) }
        }
        if old != incoming {
            if let old {
                do { try snapshot(old, restoring: restoring) }
                catch { throw Problem("无法备份当前记录，原文件未改动。请检查数据文件夹权限和磁盘可用空间。") }
            }
            do { try incoming.write(to: file, options: .atomic) }
            catch { throw Problem("保存失败，原文件未改动。请检查数据文件夹权限和磁盘可用空间。") }
        }
        lastRead = incoming
        hasRead = true
        return journal
    }

    private func snapshot(_ data: Data, restoring: Bool) throws {
        try fm.createDirectory(at: backups, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd-HHmmss-SSS"
        let stamp = formatter.string(from: Date())
        if restoring {
            let name = "before-restore-\(stamp)-\(UUID().uuidString).json"
            try data.write(to: backups.appendingPathComponent(name), options: .atomic)
            prune(pattern: #"^before-restore-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}-[0-9]{3}-[A-F0-9-]{36}\.json$"#,
                  keeping: 5, newest: name)
        } else {
            let name = "daily-\(stamp.prefix(10)).json"
            let daily = backups.appendingPathComponent(name)
            if !fm.fileExists(atPath: daily.path) {
                try data.write(to: daily, options: .atomic)
                prune(pattern: #"^daily-[0-9]{4}-[0-9]{2}-[0-9]{2}\.json$"#, keeping: 14, newest: name)
            }
            try data.write(to: backups.appendingPathComponent("previous.json"), options: .atomic)
        }
    }

    // Only rotate our own snapshots. Never touch custom files in the backup folder.
    private func prune(pattern: String, keeping count: Int, newest: String) {
        guard let files = try? fm.contentsOfDirectory(atPath: backups.path) else { return }
        let others = files.filter {
            $0 != newest && $0.range(of: pattern, options: .regularExpression) != nil
        }.sorted(by: >)
        for name in others.dropFirst(count - 1) {
            let url = backups.appendingPathComponent(name)
            guard let info = try? url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey]),
                  info.isRegularFile == true, info.isSymbolicLink == false else { continue }
            try? fm.removeItem(at: url)
        }
    }
}
