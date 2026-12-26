# 一日小记 · 个人同步版

手动填写开始时间、结束时间和事项。睡觉、玩手机、工作等可以点选，也可以直接输入名称。同一事项的时长会累加。跨午夜的记录会按自然日拆分统计。可在「每日」「每周」「每月」之间切换，点击「记录明细」修改或删除。周统计从周一开始。

## 开始使用

1. Mac 使用「一日小记同步版」。如果右上角已显示「云同步」，可以直接使用。同步版沿用原来 Mac 上的记录。请退出旧版后再打开同步版，之后一直使用同步版，避免旧版写入缺少同步信息的记录。
2. iPhone 在 [App Store](https://apps.apple.com/cn/app/scriptable/id1405459188) 安装并打开 Scriptable，用与 Mac 相同的 Apple 账户开启 [iCloud 云盘](https://support.apple.com/zh-cn/118443)，允许 Scriptable 使用 iCloud。
3. 若 Mac 右上角显示「连接手机」，选择「选择 Scriptable 文件夹」，在 iCloud 云盘中选取由 Scriptable 创建的文件夹，确认连接。这会将手机版脚本和记录放进自己的云盘。已连接时可跳过。若 macOS 询问是否允许一日小记同步版访问该文件夹，需要允许才能同步。
4. 在 iPhone 的 Scriptable 中轻点「一日小记」运行。首次使用时，等待 iCloud 下载脚本和记录。如果看不到脚本，请在「文件」应用中检查「iCloud 云盘」下的 Scriptable 文件夹，确认「一日小记.js」已下载，再回到 Scriptable。

## 确认同步

在一台设备上保存一条实际记录，另一台打开同一天的「记录明细」核对。无需在同一 Wi-Fi 下，也不用让 Mac 一直开机。

两端先保存到本机，启动、回到页面和保存后会尝试同步，页面可见时约每 15 秒检查一次。iCloud 传输时间另计。断网时可继续使用已下载的脚本，重新联网后打开应用让它合并。iPhone 在后台或脚本关闭时不会持续检查。

- 可点右上角的「同步」或「云同步」，选择「立即检查」。显示「等待另一台设备」时，请在另一端打开应用，确认账户和云盘设置。
- 若两端同时改了同一条记录，或分别加入互相重叠的时段，点「处理冲突」查看两个版本并选择保留哪一份。
- 在 Mac 点「数据管理」可以导出完整备份、从备份恢复或导出 CSV。恢复操作对记录的改动也会同步。
- Mac 中的「暂停本机同步」会断开这台 Mac，保留本机和云盘的已有数据。手机仍会使用自己的云盘。

## 文件与隐私

Mac 本机数据位于 `~/Library/Application Support/一日小记/`。手机还会在 Scriptable 的本机存储中保留数据。卸载 Scriptable 前请确认最新记录已同步到 Mac 并导出备份。

云盘的 Scriptable 文件夹中有 `一日小记.js` 和 `OneDaySync`。后者的 JSON 文件按设备分开保存，含可读的时间和事项。请使用自己的私人文件夹，不要共享、手动修改或删除这些文件。源码包不含个人数据。

## 开发

可用 VS Code 打开整个源码文件夹。使用 macOS 13 或更高版本、Xcode 命令行工具及 Python 3。Node.js 用于运行 JavaScript 测试。编译产物采用本机临时签名。

```sh
./test.sh
./build-mac.sh release
open "build/一日小记同步版.app"
```

`build/一日小记.js` 可独立在 Scriptable 内运行，也内嵌在 Mac 应用中。修改手机代码后可单独运行 `python3 phone/bundle.py`。如要更新云盘中现有的脚本，先将旧脚本改名备份，再放入新版脚本，保留 OneDaySync 文件夹。

```sh
./build-mac.sh test
open build/JournalTest.app
```

测试版数据在 `build/TestStore/`，试验同步请使用独立的临时目录。编译缓存位于 `.build/`。

| 文件 | 用途 |
| --- | --- |
| mac/main.swift、mac/JournalStore.swift、mac/JournalCSV.swift | Mac 窗口、本机保存、备份与导出 |
| mac/CloudFiles.swift、mac/link.js、mac/sync.js | iCloud 文件、同步调度与记录合并 |
| mac/index.html、mac/journal.js 和 CSS 文件 | 两端共用的录入界面、日历和统计 |
| phone/host.js、phone/mobile.css、phone/bundle.py | 手机文件读写、触屏样式和脚本打包 |
| icon/ | 图标及生成工具 |
| tests/ | 存储、统计、离线合并、脚本及通信测试 |
