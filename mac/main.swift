import Cocoa
import WebKit
import UniformTypeIdentifiers
import Darwin

let appTitle = "一日小记"
let fm = FileManager.default
let app = NSApplication.shared

func errorFor(_ message: String) -> NSError {
    NSError(domain: "com.oneday.journal", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

final class DiaryWindow: NSWindow {
    override var canBecomeKey: Bool { true }
}

@MainActor
final class JournalApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply, NSWindowDelegate {
    private var dir: URL!
    private var web: WKWebView!
    private var window: NSWindow!
    private var store: JournalStore?
    private var cloud: CloudFiles!
    private var restoreToken: String?
    private var lockFile: Int32 = -1
    private var revision = UUID().uuidString
    private var opened = false
    private var pageURL: URL!
    private var panelActive = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenu()
        do {
            #if JOURNAL_TEST
            dir = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("TestStore",isDirectory:true)
            #else
            dir = try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent(appTitle,isDirectory:true)
            #endif
            try fm.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            lockFile = Darwin.open(dir.appendingPathComponent(".lock").path, O_CREAT|O_RDWR, 0o600)
            guard lockFile >= 0 else {throw errorFor("不能写入数据文件夹，请检查权限。")}
            guard flock(lockFile,LOCK_EX|LOCK_NB) == 0 else {throw errorFor("原版或另一个窗口正在使用这些记录。请先退出原版「一日小记」，再打开同步版。")}
            store = try JournalStore(directory:dir)
            cloud = try CloudFiles(directory:dir)
            guard let file = Bundle.main.url(forResource:"index",withExtension:"html") else {throw errorFor("应用资源不完整，请重新打开原版应用。")}
            pageURL = file
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            config.preferences.javaScriptCanOpenWindowsAutomatically = false
            config.userContentController.addScriptMessageHandler(self, contentWorld:.page, name:"diary")
            web = WKWebView(frame:.zero,configuration:config)
            web.navigationDelegate = self
            web.allowsBackForwardNavigationGestures = false
            web.allowsMagnification = false
            let screen = NSScreen.main?.visibleFrame.size ?? CGSize(width:1024,height:768)
            let size = NSSize(width:min(862,screen.width-30),height:min(862,screen.height-52))
            window = DiaryWindow(contentRect:NSRect(origin:.zero,size:size),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
            window.minSize = NSSize(width:590,height:530)
            window.title = "一日小记 · 同步版"
            window.titlebarSeparatorStyle = .none
            window.isReleasedWhenClosed = false
            window.center()
            window.setFrameAutosaveName("JournalMainWindow")
            window.contentView = web
            window.delegate = self
            window.makeKeyAndOrderFront(nil)
            app.activate(ignoringOtherApps:true)
            web.loadFileURL(file,allowingReadAccessTo:file.deletingLastPathComponent())
        } catch {
            app.activate(ignoringOtherApps:true)
            let alert = NSAlert()
            alert.messageText = "无法打开一日小记"
            alert.informativeText = error.localizedDescription
            alert.addButton(withTitle:"关闭")
            alert.runModal()
            app.terminate(nil)
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification:Notification) {
        if lockFile >= 0 {Darwin.close(lockFile)}
    }
    func applicationDidBecomeActive(_ notification: Notification) { send("refresh") }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {
        opened=false
        webView.loadFileURL(pageURL,allowingReadAccessTo:pageURL.deletingLastPathComponent())
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        if let url=action.request.url, url.isFileURL, url.standardizedFileURL.path == pageURL.path, action.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
        } else {decisionHandler(.cancel)}
    }

    private func makeMenu() {
        let main=NSMenu()
        func menu(_ title:String)->NSMenu {
            let item=NSMenuItem()
            main.addItem(item)
            let sub=NSMenu(title:title)
            item.submenu=sub
            return sub
        }
        func action(_ menu:NSMenu,_ label:String,_ token:String,_ key:String="") {
            let item=menu.addItem(withTitle:label,action:#selector(runCommand(_:)),keyEquivalent:key)
            item.target=self
            item.representedObject=token
        }
        let general=menu(appTitle)
        general.addItem(withTitle:"关于一日小记",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        general.addItem(.separator())
        general.addItem(withTitle:"隐藏一日小记",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        general.addItem(withTitle:"退出一日小记",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let file=menu("文件")
        action(file,"记一笔","new","n")
        action(file,"保存当前记录","save","s")
        file.addItem(.separator())
        action(file,"iPhone 与 iCloud 同步…","cloud")
        action(file,"导出完整备份…","backup")
        action(file,"从备份恢复…","restore")
        action(file,"导出记录表格（CSV）…","csv","e")
        action(file,"打开数据文件夹","folder")
        file.addItem(.separator())
        file.addItem(withTitle:"关闭窗口",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        let edit=menu("编辑")
        for (title,sel,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:title,action:Selector(sel),keyEquivalent:key)
        }
        let view=menu("显示")
        action(view,"每日","day","1")
        action(view,"每周","week","2")
        action(view,"每月","month","3")
        view.addItem(.separator())
        action(view,"回到今天","today","t")
        action(view,"上一个周期","prev","[")
        action(view,"下一个周期","next","]")
        let windows=menu("窗口")
        windows.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        windows.addItem(withTitle:"缩放",action:#selector(NSWindow.performZoom(_:)),keyEquivalent:"")
        app.windowsMenu=windows
        app.mainMenu=main
    }
    @objc func runCommand(_ item:NSMenuItem) {
        if let name=item.representedObject as? String {send(name)}
    }
    private func send(_ name:String) {
        guard let web=web, !panelActive else {return}
        web.callAsyncJavaScript("window.journalAction?.(name)",arguments:["name":name],in:nil,in:.page,completionHandler:nil)
    }
    private func payload(_ data:String, state:String)->[String:Any] {
        revision=UUID().uuidString
        opened=true
        return ["raw":data,"revision":revision,"state":state,"device":cloud.device,"enabled":cloud.enabled]
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame, message.webView === web, message.frameInfo.request.url?.standardizedFileURL.path == pageURL.path,
              let request=message.body as? [String:Any], let command=request["command"] as? String, let store=store, !panelActive else {
            replyHandler(nil,"当前操作不可用，请稍后重试。");return
        }
        do {
            switch command {
            case "load":
                let raw=try store.load()
                replyHandler(payload(raw,state:try store.loadSyncState()),nil)
            case "save":
                let restoring=restoreToken != nil && (request["restoreToken"] as? String)==restoreToken
                guard (opened && request["revision"] as? String == revision) || restoring,
                      let raw=request["raw"] as? String, let state=request["state"] as? String else {throw errorFor("记录已变动，请重新打开应用后再试。")}
                try store.commitSynced(raw,state:state,restoring:restoring)
                restoreToken=nil
                opened=true
                revision=UUID().uuidString
                replyHandler(revision,nil)
            case "connect":
                guard opened, let script=Bundle.main.url(forResource:"iPhone",withExtension:"js") else {throw errorFor("缺少手机版文件，请重新下载同步版。")}
                let panel=NSOpenPanel()
                panel.title="连接 iPhone"
                panel.message="选择 iCloud 云盘里的「Scriptable」文件夹，将一日小记脚本和时间记录同步到你自己的云盘。"
                panel.prompt="连接并同步"
                panel.allowsMultipleSelection=false
                panel.canChooseDirectories=true
                panel.canChooseFiles=false
                panel.canCreateDirectories=false
                if let target=CloudFiles.suggestedRoot() {panel.directoryURL=target}
                else {panel.directoryURL=fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Mobile Documents/com~apple~CloudDocs")}
                panelActive=true
                panel.beginSheetModal(for:window) { result in
                    self.panelActive=false
                    guard result == .OK, let folder=panel.url else {replyHandler(false,nil);return}
                    do {try self.cloud.connect(folder,script:script);replyHandler(true,nil)}
                    catch {replyHandler(nil,error.localizedDescription)}
                }
            case "disconnect":
                try cloud.disconnect()
                replyHandler(true,nil)
            case "pull":
                guard opened else {throw errorFor("请先读取本机记录。")}
                replyHandler(try cloud.pull(),nil)
            case "push":
                guard opened,let state=request["state"] as? String,try store.loadSyncState()==state else {throw errorFor("本机记录已改变，下次将自动重试。")}
                try cloud.push(state)
                replyHandler(true,nil)
            case "backup","csv":
                guard opened else {throw errorFor("请先恢复本机记录。")}
                let data=try JournalStore(directory:dir).load()
                let csv=command=="csv"
                let body=csv ? try JournalCSV.encode(data) : data
                let picker=NSSavePanel()
                picker.title=csv ? "导出全部记录" : "保存完整备份"
                picker.allowedContentTypes=csv ? [.commaSeparatedText] : [.json]
                let date=DateFormatter()
                date.locale=Locale(identifier:"en_US_POSIX")
                date.dateFormat="yyyy-MM-dd-HHmmss"
                picker.nameFieldStringValue=(csv ? "时间明细-" : "一日小记备份-")+date.string(from:Date())+(csv ? ".csv" : ".json")
                panelActive=true
                picker.beginSheetModal(for:window) { result in
                    self.panelActive=false
                    guard result == .OK, let dest=picker.url else {replyHandler(false,nil);return}
                    do {
                        let chosen=dest.resolvingSymlinksInPath().standardizedFileURL.path.lowercased()
                        let base=self.dir.resolvingSymlinksInPath().standardizedFileURL.path.lowercased()
                        guard !chosen.hasPrefix(base+"/") else {throw errorFor("请把备份存到应用数据文件夹以外的位置。")}
                        try Data(body.utf8).write(to:dest,options:.atomic)
                        replyHandler(true,nil)
                    } catch {replyHandler(nil,error.localizedDescription)}
                }
            case "restore":
                let picker=NSOpenPanel()
                picker.title="选择一日小记的 JSON 备份"
                picker.allowsMultipleSelection=false
                picker.canChooseDirectories=false
                picker.allowedContentTypes=[.json]
                panelActive=true
                picker.beginSheetModal(for:window) { result in
                    guard result == .OK, let url=picker.url else {self.panelActive=false;replyHandler(false,nil);return}
                    do {
                        guard let bytes=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize, bytes<32*1024*1024 else {throw errorFor("此文件过大，无法作为一日小记备份打开。")}
                        let raw=try store.validate(String(contentsOf:url,encoding:.utf8))
                        let count=try JournalCSV.rows(raw).count
                        let alert=NSAlert()
                        alert.alertStyle = .warning
                        alert.messageText="要恢复备份中的 \(count) 条记录吗？"
                        alert.informativeText="当前数据会先另存一份。恢复将替换已有记录，变更也会在下次同步时传到其他设备。"
                        alert.addButton(withTitle:"取消")
                        alert.addButton(withTitle:"恢复并替换")
                        alert.beginSheetModal(for:self.window) { response in
                            self.panelActive=false
                            guard response == .alertSecondButtonReturn else {replyHandler(false,nil);return}
                            let token=UUID().uuidString
                            self.restoreToken=token
                            replyHandler(["raw":raw,"restoreToken":token,"device":self.cloud.device,"enabled":self.cloud.enabled],nil)
                        }
                    } catch {self.panelActive=false;replyHandler(nil,error.localizedDescription)}
                }
            case "folder":
                replyHandler(NSWorkspace.shared.open(dir),nil)
            default: throw errorFor("未知操作。")
            }
        } catch {replyHandler(nil,error.localizedDescription)}
    }
}

MainActor.assumeIsolated {
    let delegate=JournalApp()
    app.setActivationPolicy(.regular)
    app.delegate=delegate
    withExtendedLifetime(delegate) {app.run()}
}
