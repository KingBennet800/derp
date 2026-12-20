import WebKit

/// Page memory (desktop Derp's memory.js, in every web page, with
/// memory-host.js as its host): for each page, when you last looked, a short
/// hash of each paragraph (never the text) and how far you'd read, so it can
/// show what's new since you last looked and offer to pick up where you left
/// off. On this device only, never for private tabs; at most 500 pages, the
/// longest unvisited going first. Clearing browsing data clears it.
final class PageMemory: NSObject, WKScriptMessageHandlerWithReply {
    private static let pages = 500
    private unowned let app: DerpApp
    private let file: URL
    private let queue = DispatchQueue(label: "derp.memory")
    private var records: [String: Any]?
    private var writing = false

    init(app: DerpApp, directory: URL) {
        self.app = app
        file = directory.appendingPathComponent("page-memory.json")
    }

    /// Page memory on (what's new, where you left off): ⋯ → Page memory.
    var enabled: Bool {
        get { Prefs.bool("pageMemory", true) }
        set { Prefs.set("pageMemory", newValue) }
    }

    func clear() {
        queue.async {
            self.records = [:]
            try? FileManager.default.removeItem(at: self.file)
        }
    }

    // On the queue.
    private func load() -> [String: Any] {
        if let records { return records }
        let read = (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        records = read
        return read
    }

    // On the queue: written a few seconds on, once for a burst of changes.
    private func writeSoon() {
        guard !writing else { return }
        writing = true
        queue.asyncAfter(deadline: .now() + 3) {
            self.writing = false
            if let data = try? JSONSerialization.data(withJSONObject: self.load()) {
                try? data.write(to: self.file, options: .atomic)
            }
        }
    }

    // Derp's scripts in web pages (memory-host.js), in Derp's own world; only
    // pages' top frames, never private tabs.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let body = message.body as? [String: Any] ?? [:]
        let type = body["type"] as? String ?? ""
        // 2FA codes (fill-code.js): the page's own site's, private tabs too.
        if type == "codes" {
            guard message.frameInfo.isMainFrame, ["http", "https"].contains(message.frameInfo.securityOrigin.protocol),
                  let url = message.webView?.url?.absoluteString else { return replyHandler([Any](), nil) }
            return replyHandler(app.codes.now(url: url), nil)
        }
        guard message.frameInfo.isMainFrame, ["http", "https"].contains(message.frameInfo.securityOrigin.protocol),
              let webView = message.webView, let (_, tab) = app.find(webView), !tab.isPrivate else {
            let off: Any? = type == "settings" ? ["memory": false] : nil
            return replyHandler(off, nil)
        }
        switch type {
        case "settings":
            replyHandler(["memory": enabled], nil)
        case "get":
            guard let key = body["key"] as? String else { return replyHandler(nil, nil) }
            queue.async {
                let record = self.load()[key]
                DispatchQueue.main.async { replyHandler(record ?? NSNull(), nil) }
            }
        case "set":
            replyHandler(nil, nil)
            guard enabled, let key = body["key"] as? String, key.hasPrefix("page "), key.count <= 4096,
                  let record = body["value"] as? [String: Any], JSONSerialization.isValidJSONObject(record) else { return }
            queue.async {
                var all = self.load()
                all[key] = record
                if all.count > PageMemory.pages {
                    let seen = { (key: String) in ((all[key] as? [String: Any])?["seen"] as? NSNumber)?.doubleValue ?? 0 }
                    for old in all.keys.sorted(by: { seen($0) < seen($1) }).prefix(all.count - PageMemory.pages) {
                        all.removeValue(forKey: old)
                    }
                }
                self.records = all
                self.writeSoon()
            }
        case "spot":
            tab.read = Pairing.readOf(body["spot"])
            tab.readURL = body["url"] as? String ?? ""
            replyHandler(nil, nil)
        default:
            replyHandler(nil, nil)
        }
    }
}
