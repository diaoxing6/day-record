import Foundation

/// Only the user's chosen Scriptable directory is used. Device files are separate,
/// so offline writes from different devices cannot replace each other's files.
final class CloudFiles {
    private let fm = FileManager.default
    private let configURL: URL
    private(set) var device: String
    private var root: URL?
    private var identity: Data?
    private struct Settings: Codable { var device:String; var path:String?; var identity:Data? }
    var enabled: Bool { root != nil }
    var lastRoot: URL? {root}
    private static func issue(_ message:String)->NSError {
        NSError(domain:"OneDay.Cloud",code:1,userInfo:[NSLocalizedDescriptionKey:message])
    }
    private static func account() -> Data? {
        #if !JOURNAL_TEST
        if let token=FileManager.default.ubiquityIdentityToken {
            return try? NSKeyedArchiver.archivedData(withRootObject:token,requiringSecureCoding:false)
        }
        #endif
        return nil
    }
    init(directory:URL) throws {
        configURL=directory.appendingPathComponent("sync-settings.json")
        if fm.fileExists(atPath:configURL.path) {
            let data=try Data(contentsOf:configURL)
            let config=try JSONDecoder().decode(Settings.self,from:data)
            guard UUID(uuidString:config.device) != nil else {throw Self.issue("同步设备信息无效。")}
            device=config.device
            if let location=config.path {root=URL(fileURLWithPath:location,isDirectory:true)}
            identity=config.identity
        } else {
            device=UUID().uuidString
            try persist(folder:nil)
        }
    }
    private func persist(folder:URL?) throws {
        let token=folder == nil ? nil : Self.account()
        let config=Settings(device:device,path:folder?.path,identity:token)
        try JSONEncoder().encode(config).write(to:configURL,options:.atomic)
        root=folder
        identity=token
    }
    static func isScriptable(_ url:URL) -> Bool {
        let path=url.standardizedFileURL.resolvingSymlinksInPath()
        let parent=path.deletingLastPathComponent().lastPathComponent.lowercased()
        let name=path.lastPathComponent.lowercased()
        let expected=(name=="documents" && parent.contains("scriptable")) || name=="scriptable"
        let mobile=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents").resolvingSymlinksInPath().path
        let cloud=path.path.hasPrefix(mobile+"/") || (try? path.resourceValues(forKeys:[.isUbiquitousItemKey]).isUbiquitousItem)==true
        return expected && cloud
    }
    static func suggestedRoot() -> URL? {
        let mobile=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents",isDirectory:true)
        let items=(try? FileManager.default.contentsOfDirectory(at:mobile,includingPropertiesForKeys:nil)) ?? []
        return items.filter{$0.lastPathComponent.lowercased().hasSuffix("~scriptable")}.map{$0.appendingPathComponent("Documents",isDirectory:true)}.first{FileManager.default.fileExists(atPath:$0.path)}
    }
    func connect(_ url:URL, script:URL) throws {
        let selected=url.resolvingSymlinksInPath().standardizedFileURL
        #if !JOURNAL_TEST
        guard Self.isScriptable(selected) else {throw Self.issue("请选择 iCloud 云盘中由 Scriptable 创建的「Scriptable」文件夹。")}
        #endif
        let target=selected.appendingPathComponent("一日小记.js")
        let source=try Data(contentsOf:script)
        if fm.fileExists(atPath:target.path) {
            guard (try? target.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink) != true,
                  try Data(contentsOf:target)==source else {throw Self.issue("文件夹里已经有另一份「一日小记.js」。请将旧脚本改名留存，再连接。")}
        } else {
            try source.write(to:target,options:.withoutOverwriting)
        }
        _=try checkedFolder(selected,create:true)
        try persist(folder:selected)
    }
    func disconnect() throws {try persist(folder:nil)}
    private func checkedFolder(_ selection:URL,create:Bool) throws -> URL {
        #if !JOURNAL_TEST
        guard Self.isScriptable(selection) else {throw Self.issue("iCloud 文件夹已变动，请重新连接。")}
        #endif
        guard fm.fileExists(atPath:selection.path) else {throw Self.issue("iCloud 文件夹暂时不可用，记录已保留在本机。")}
        let folder=selection.appendingPathComponent("OneDaySync",isDirectory:true)
        if create && !fm.fileExists(atPath:folder.path) {try fm.createDirectory(at:folder,withIntermediateDirectories:false)}
        let flags=try folder.resourceValues(forKeys:[.isDirectoryKey,.isSymbolicLinkKey])
        guard flags.isDirectory==true && flags.isSymbolicLink != true else {throw Self.issue("OneDaySync 文件夹不可用。")}
        return folder
    }
    private func location() throws -> URL {
        guard let folder=root else {throw Self.issue("尚未连接 iCloud 云盘。")}
        if let id=identity, id != Self.account() {throw Self.issue("iCloud 账户不可用或已变更，已暂停同步。请检查账户后重新连接。")}
        return try checkedFolder(folder,create:false)
    }
    func pull() throws -> [String:Any] {
        guard enabled else {return ["enabled":false,"snapshots":[String](),"waiting":false,"peers":0,"own":false]}
        let dir=try location()
        var snapshots=[String](), waiting=false, peers=0, own=false, size=0
        let files=try fm.contentsOfDirectory(at:dir,includingPropertiesForKeys:nil)
        for file in files {
            let name=file.lastPathComponent
            if name.hasPrefix(".device-") && name.hasSuffix(".json.icloud") {
                try? fm.startDownloadingUbiquitousItem(at:file)
                waiting=true
                continue
            }
            guard name.range(of:#"^device-[A-Za-z0-9-]{1,128}\.json$"#,options:.regularExpression) != nil else {continue}
            let flags=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.ubiquitousItemDownloadingStatusKey,.fileSizeKey,.ubiquitousItemHasUnresolvedConflictsKey])
            guard flags.isSymbolicLink != true, flags.isRegularFile==true else {throw Self.issue("同步文件类型无效，请检查 OneDaySync。")}
            if flags.ubiquitousItemHasUnresolvedConflicts==true {throw Self.issue("云盘中有同名冲突文件，已暂停本轮合并。")}
            if let status=flags.ubiquitousItemDownloadingStatus, status != .current {
                try? fm.startDownloadingUbiquitousItem(at:file)
                waiting=true
                if status == .notDownloaded {continue}
            }
            size+=flags.fileSize ?? 0
            guard size<=64*1024*1024,snapshots.count<128 else {throw Self.issue("同步文件过多或过大，本轮未合并。")}
            let data=try String(contentsOf:file,encoding:.utf8)
            if name=="device-"+device+".json" {own=true} else {peers+=1}
            snapshots.append(data)
        }
        return ["enabled":true,"snapshots":snapshots,"waiting":waiting,"peers":peers,"own":own]
    }
    func push(_ state:String) throws {
        let dir=try location()
        let file=dir.appendingPathComponent("device-"+device+".json")
        guard !state.isEmpty,state.utf8.count<=32*1024*1024 else {throw Self.issue("本机同步文件大小异常。")}
        if fm.fileExists(atPath:file.path) {
            let flags=try file.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.ubiquitousItemDownloadingStatusKey,.ubiquitousItemHasUnresolvedConflictsKey])
            guard flags.isRegularFile==true,flags.isSymbolicLink != true,flags.ubiquitousItemHasUnresolvedConflicts != true else {throw Self.issue("本机对应的云端文件异常，未覆盖。")}
            if let status=flags.ubiquitousItemDownloadingStatus,status != .current {throw Self.issue("正在下载 iCloud 文件，请稍候。")}
            if try Data(contentsOf:file)==Data(state.utf8) {return}
        }
        try Data(state.utf8).write(to:file,options:.atomic)
    }
}
