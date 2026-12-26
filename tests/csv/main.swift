import Foundation
let sample = #"{"version":1,"entries":[[29969250,480,"睡觉"],[29969730,30,"玩手机"],[29969760,30,"=测试,数据"]]}"#
let text = try JournalCSV.encode(sample)
print(text)
precondition(text.contains("2026-12-24 23:30,2026-12-25 07:30,\"睡觉\",480"))
precondition(text.contains("\"'=测试,数据\""))
