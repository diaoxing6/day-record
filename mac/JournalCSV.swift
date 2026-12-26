import Foundation
enum JournalCSV {
    static func rows(_ json:String) throws -> [[Any]] {
        let object=try JSONSerialization.jsonObject(with:Data(json.utf8))
        guard let dictionary=object as? [String:Any], let entries=dictionary["entries"] as? [[Any]] else {
            throw NSError(domain:"JournalCSV",code:1,userInfo:[NSLocalizedDescriptionKey:"记录格式无法识别。"])
        }
        return entries
    }
    static func encode(_ json:String) throws -> String {
        let f=DateFormatter()
        f.locale=Locale(identifier:"en_US_POSIX")
        f.timeZone=TimeZone(secondsFromGMT:0)
        f.dateFormat="yyyy-MM-dd HH:mm"
        var out=["\u{feff}开始时间,结束时间,事项,时长（分钟）"]
        for row in try rows(json) {
            guard row.count==3, let start=row[0] as? Int, let length=row[1] as? Int, let name=row[2] as? String else {
                throw NSError(domain:"JournalCSV",code:2,userInfo:[NSLocalizedDescriptionKey:"损坏的记录，已停止导出。"])
            }
            let a=f.string(from:Date(timeIntervalSince1970:Double(start)*60))
            let b=f.string(from:Date(timeIntervalSince1970:Double(start+length)*60))
            let escaped=name.replacingOccurrences(of:"\"",with:"\"\"")
            let safe=escaped.trimmingCharacters(in:.whitespacesAndNewlines).first.map{"=+-@＝＋－＠".contains($0)} == true ? "'"+escaped : escaped
            out.append("\(a),\(b),\"\(safe)\",\(length)")
        }
        return out.joined(separator:"\r\n")+"\r\n"
    }
}
