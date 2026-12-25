import CommonCrypto
import CryptoKit
import Foundation

/// 2FA codes (TOTP, RFC 6238), and the otpauth:// links sites show as QR
/// codes: the same as desktop Derp's (DerpCodes.sys.mjs), Derp for Android's
/// (Codes.kt) and the reference's (tests/formats.py); DerpTests checks them
/// against tests/vectors/formats.json.
enum Totp {
    private static let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")
    static let algorithms = ["SHA1", "SHA256", "SHA512"]

    struct Link: Equatable {
        let issuer: String
        let account: String
        let secret: String
        let digits: Int
        let period: Int
        let algorithm: String
    }

    /// A 2FA key as sites show it (spaces, dashes, lower case, padding or not), normalized; nil if it isn't one.
    static func base32Secret(_ text: String) -> String? {
        var clean = String(text.uppercased().filter { $0 != " " && $0 != "-" && $0 != "\t" })
        while clean.hasSuffix("=") { clean.removeLast() }
        guard !clean.isEmpty, clean.allSatisfy({ alphabet.contains($0) }) else { return nil }
        // (Lengths base32 can't end on, like Python's decoder.)
        guard ![1, 3, 6].contains(clean.count % 8) else { return nil }
        return decode(clean).count >= 10 ? clean : nil
    }

    static func decode(_ secret: String) -> Data {
        var out = Data()
        var buffer = 0, bits = 0
        for ch in secret {
            guard let value = alphabet.firstIndex(of: ch) else { continue }
            buffer = (buffer << 5) | value
            bits += 5
            if bits >= 8 {
                bits -= 8
                out.append(UInt8((buffer >> bits) & 0xFF))
            }
            buffer &= 0xFFFF
        }
        return out
    }

    /// The code for base32 [secret] at [at] (seconds).
    static func code(_ secret: String, at: Int64, digits: Int = 6, period: Int = 30, algorithm: String = "SHA1") -> String {
        let key = SymmetricKey(data: decode(secret))
        var counter = UInt64(at / Int64(period)).bigEndian
        let message = Data(bytes: &counter, count: 8)
        let hash: [UInt8]
        switch algorithm {
        case "SHA256": hash = Array(HMAC<SHA256>.authenticationCode(for: message, using: key))
        case "SHA512": hash = Array(HMAC<SHA512>.authenticationCode(for: message, using: key))
        default: hash = Array(HMAC<Insecure.SHA1>.authenticationCode(for: message, using: key))
        }
        let offset = Int(hash[hash.count - 1] & 0x0F)
        let number = (UInt32(hash[offset]) & 0x7F) << 24 | UInt32(hash[offset + 1]) << 16 | UInt32(hash[offset + 2]) << 8 | UInt32(hash[offset + 3])
        var mod: UInt32 = 1
        for _ in 0..<digits { mod *= 10 }
        let text = String(number % mod)
        return String(repeating: "0", count: max(0, digits - text.count)) + text
    }

    /// An otpauth://totp/… link, or nil.
    static func parseOtpauth(_ link: String) -> Link? {
        guard let url = URLComponents(string: link.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme?.lowercased() == "otpauth", url.percentEncodedHost?.lowercased() == "totp" else { return nil }
        var query: [String: String] = [:]
        for part in (url.percentEncodedQuery ?? "").split(whereSeparator: { $0 == "&" || $0 == ";" }) {
            let pieces = part.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            func form(_ s: Substring) -> String { s.replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? String(s) }
            let name = form(pieces[0])
            let value = pieces.count > 1 ? form(pieces[1]) : ""
            // (Like Python's parse_qsl: empty values are left out; the last one wins.)
            if !value.isEmpty { query[name] = value }
        }
        guard let secret = base32Secret(query["secret"] ?? "") else { return nil }
        var path = Substring(url.percentEncodedPath)
        while path.hasPrefix("/") { path = path.dropFirst() }
        let label = String(path).removingPercentEncoding ?? String(path)
        let (issuer, account): (String, String) = label.contains(":")
            ? (String(label[..<label.firstIndex(of: ":")!]), String(label[label.index(after: label.firstIndex(of: ":")!)...]))
            : ("", label)
        func number(_ name: String, _ fallback: Int) -> Int? {
            guard let text = query[name] else { return fallback }
            return text.allSatisfy(\.isASCII) && text.allSatisfy(\.isNumber) ? Int(text) : fallback
        }
        let algorithm = query["algorithm"]?.uppercased() ?? "SHA1"
        guard let digits = number("digits", 6), let period = number("period", 30),
              (6...8).contains(digits), (10...120).contains(period), algorithms.contains(algorithm) else { return nil }
        let trim = { (s: String) in s.trimmingCharacters(in: .whitespacesAndNewlines) }
        return Link(issuer: trim(query["issuer"] ?? issuer), account: trim(account), secret: secret, digits: digits, period: period, algorithm: algorithm)
    }
}

/// Your 2FA codes: a site, the account, and its key, which is kept in the
/// keychain (like passwords); the rest is in the Library's database.
final class Codes {
    struct Code: Equatable {
        var origin: String
        var account: String
        var issuer: String
        var secret: String
        var digits: Int
        var period: Int
        var algorithm: String

        var key: String { "\(origin)\n\(account)" }
    }

    struct Bad: Error { let message: String }

    private let db: Database

    init(library: Library) {
        db = library.db
        db.run("CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY, origin TEXT NOT NULL, account TEXT NOT NULL DEFAULT '', issuer TEXT NOT NULL DEFAULT '', " +
               "digits INTEGER NOT NULL, period INTEGER NOT NULL, algorithm TEXT NOT NULL, added INTEGER NOT NULL, UNIQUE (origin, account))")
    }

    /// Every code, its key opened (those whose key is there).
    func all() -> [Code] {
        db.rows("SELECT id, origin, account, issuer, digits, period, algorithm FROM codes ORDER BY added").compactMap { row in
            guard let id = row[0] as? String, let secret = Keychain.get("code." + id).flatMap({ String(data: $0, encoding: .utf8) }) else { return nil }
            return Code(origin: row[1] as? String ?? "", account: row[2] as? String ?? "", issuer: row[3] as? String ?? "", secret: secret,
                        digits: Int(row[4] as? Int64 ?? 6), period: Int(row[5] as? Int64 ?? 30), algorithm: row[6] as? String ?? "SHA1")
        }
    }

    /// Adds (or replaces) a code; throws if it isn't one.
    @discardableResult
    func put(_ code: Code) throws -> Code {
        guard let origin = Codes.site(code.origin) else { throw Bad(message: "That isn’t a website") }
        guard let secret = Totp.base32Secret(code.secret) else { throw Bad(message: "That isn’t a 2FA key") }
        let clean = Code(origin: origin, account: String(code.account.prefix(300)), issuer: String(code.issuer.prefix(300)), secret: secret,
                         digits: (6...8).contains(code.digits) ? code.digits : 6, period: (10...120).contains(code.period) ? code.period : 30,
                         algorithm: Totp.algorithms.contains(code.algorithm) ? code.algorithm : "SHA1")
        let existing = db.rows("SELECT id FROM codes WHERE origin = ? AND account = ?", [clean.origin, clean.account]).first?[0] as? String
        let id = existing ?? UUID().uuidString.lowercased()
        Keychain.set(Data(clean.secret.utf8), for: "code." + id)
        if existing != nil {
            db.run("UPDATE codes SET issuer = ?, digits = ?, period = ?, algorithm = ? WHERE id = ?", [clean.issuer, clean.digits, clean.period, clean.algorithm, id])
        } else {
            db.run("INSERT INTO codes (id, origin, account, issuer, digits, period, algorithm, added) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                   [id, clean.origin, clean.account, clean.issuer, clean.digits, clean.period, clean.algorithm, now()])
        }
        return clean
    }

    /// Adds a code for [origin] from what you pasted or scanned: a key, or an otpauth:// link.
    @discardableResult
    func add(origin: String, text: String, account: String = "") throws -> Code {
        let link = Totp.parseOtpauth(text)
        guard let secret = link?.secret ?? Totp.base32Secret(text) else { throw Bad(message: "That isn’t a 2FA key") }
        return try put(Code(origin: origin, account: account.isEmpty ? link?.account ?? "" : account, issuer: link?.issuer ?? "", secret: secret,
                            digits: link?.digits ?? 6, period: link?.period ?? 30, algorithm: link?.algorithm ?? "SHA1"))
    }

    func remove(origin: String, account: String) {
        for row in db.rows("SELECT id FROM codes WHERE origin = ? AND account = ?", [origin, account]) {
            if let id = row[0] as? String { Keychain.set(nil, for: "code." + id) }
        }
        db.run("DELETE FROM codes WHERE origin = ? AND account = ?", [origin, account])
    }

    /// The codes for now, without their keys: all of them, or the page at [url]'s site's.
    func now(url: String? = nil) -> [[String: Any]] {
        let seconds = Int64(Date().timeIntervalSince1970)
        return all().filter { url == nil || Codes.sameSite($0.origin, url!) }.map { c in
            ["origin": c.origin, "account": c.account, "issuer": c.issuer,
             "code": Totp.code(c.secret, at: seconds, digits: c.digits, period: c.period, algorithm: c.algorithm),
             "left": c.period - Int(seconds % Int64(c.period)), "period": c.period]
        }
    }

    /// A web address's origin (scheme, host and port), or nil.
    static func site(_ url: String) -> String? {
        guard let c = URLComponents(string: url.trimmingCharacters(in: .whitespaces)), let scheme = c.scheme?.lowercased(),
              scheme == "http" || scheme == "https", let host = c.host?.lowercased(), !host.isEmpty else { return nil }
        let port = c.port.flatMap { (scheme == "http" && $0 == 80) || (scheme == "https" && $0 == 443) ? nil : ":\($0)" } ?? ""
        return "\(scheme)://\(host)\(port)"
    }

    /// Whether a code for [origin] belongs on a page at [url]: the same site, or one of its own.
    static func sameSite(_ origin: String, _ url: String) -> Bool {
        func bare(_ s: String) -> String? {
            guard let host = URLComponents(string: s)?.host?.lowercased() else { return nil }
            return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        }
        guard let a = bare(origin), let b = bare(url) else { return false }
        return a == b || a.hasSuffix("." + b) || b.hasSuffix("." + a)
    }
}

/// A backup file: your bookmarks, passwords, 2FA codes and a few settings,
/// locked with a passphrase (PBKDF2-SHA256, then AES-256-GCM). The format is
/// the reference's (tests/formats.py), so any Derp restores any Derp's.
enum BackupFormat {
    static let iterations = 600_000
    static let minPassphrase = 8

    struct Bad: Error { let message: String }

    static func key(_ passphrase: String, salt: Data, iterations: Int) -> SymmetricKey {
        var key = [UInt8](repeating: 0, count: 32)
        let length = passphrase.utf8.count
        let saltBytes = [UInt8](salt)
        _ = passphrase.withCString { pw in
            CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pw, length, saltBytes, saltBytes.count,
                                 CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(iterations), &key, key.count)
        }
        return SymmetricKey(data: key)
    }

    static func seal(_ payload: [String: Any], passphrase: String, iterations: Int = iterations,
                     salt: Data = Data((0..<16).map { _ in UInt8.random(in: 0...255) }),
                     iv: Data = Data((0..<12).map { _ in UInt8.random(in: 0...255) })) throws -> String {
        let plain = try JSONSerialization.data(withJSONObject: payload)
        let sealed = try AES.GCM.seal(plain, using: key(passphrase, salt: salt, iterations: iterations), nonce: AES.GCM.Nonce(data: iv))
        let box: [String: Any] = [
            "derp": "backup", "v": 1,
            "kdf": ["name": "PBKDF2", "hash": "SHA-256", "iterations": iterations, "salt": salt.base64EncodedString()],
            "cipher": ["name": "AES-GCM", "iv": iv.base64EncodedString()],
            "data": (sealed.ciphertext + sealed.tag).base64EncodedString(),
        ]
        return String(decoding: try JSONSerialization.data(withJSONObject: box), as: UTF8.self)
    }

    /// What's in a backup; Bad if it isn't one, or the passphrase is wrong.
    static func open(_ text: String, passphrase: String) throws -> [String: Any] {
        guard let box = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
              box["derp"] as? String == "backup", (box["v"] as? NSNumber)?.intValue == 1,
              let kdf = box["kdf"] as? [String: Any], let cipher = box["cipher"] as? [String: Any],
              kdf["name"] as? String == "PBKDF2", cipher["name"] as? String == "AES-GCM",
              let iterations = (kdf["iterations"] as? NSNumber)?.intValue, (1000...10_000_000).contains(iterations),
              let salt = (kdf["salt"] as? String).flatMap({ Data(base64Encoded: $0) }),
              let iv = (cipher["iv"] as? String).flatMap({ Data(base64Encoded: $0) }),
              let data = (box["data"] as? String).flatMap({ Data(base64Encoded: $0) }), data.count >= 16,
              let nonce = try? AES.GCM.Nonce(data: iv) else {
            throw Bad(message: "That isn’t a Derp backup.")
        }
        guard let sealed = try? AES.GCM.SealedBox(nonce: nonce, ciphertext: data.dropLast(16), tag: data.suffix(16)),
              let plain = try? AES.GCM.open(sealed, using: key(passphrase, salt: salt, iterations: iterations)) else {
            throw Bad(message: "That passphrase doesn’t open this backup.")
        }
        guard let payload = (try? JSONSerialization.jsonObject(with: plain)) as? [String: Any] else { throw Bad(message: "That isn’t a Derp backup.") }
        return payload
    }
}

/// Making and restoring backups here.
final class Backup {
    private unowned let app: DerpApp

    init(app: DerpApp) { self.app = app }

    /// Everything a backup holds.
    func gather() -> [String: Any] {
        [
            "made": now(),
            "from": "ios",
            "bookmarks": app.library.allBookmarks().filter { Pairing.isWeb($0.0) }.map { ["url": $0.0, "title": $0.1] },
            "logins": app.logins.all().filter { Pairing.isWeb($0.origin) }.map {
                ["origin": $0.origin, "realm": $0.realm, "form": $0.form, "username": $0.username, "password": $0.password]
            },
            "codes": app.codes.all().map {
                ["origin": $0.origin, "account": $0.account, "issuer": $0.issuer, "secret": $0.secret, "digits": $0.digits, "period": $0.period, "algorithm": $0.algorithm] as [String: Any]
            },
            "settings": [
                "doodle": DoodleResults.current == .duckduckgo ? "duckduckgo" : "google",
                "doodleAI": DoodleResults.ai,
                "look": Look.current.rawValue.lowercased(),
            ] as [String: Any],
        ]
    }

    /// Adds what's missing and updates what changed; removes nothing. Returns how many of each.
    func restore(_ payload: [String: Any]) -> (bookmarks: Int, logins: Int, codes: Int) {
        let have = Set(app.library.allBookmarks().map { $0.0 })
        var marks: [Imports.Bookmark] = []
        var seen = Set<String>()
        for mark in payload["bookmarks"] as? [[String: Any]] ?? [] {
            guard let url = mark["url"] as? String, Pairing.isWeb(url), !have.contains(url), seen.insert(url).inserted else { continue }
            marks.append(Imports.Bookmark(url: url, title: String((mark["title"] as? String ?? "").prefix(1000))))
        }
        let bookmarks = app.library.importBookmarks(marks)
        var logins = 0
        let mine = Dictionary(app.logins.all().map { (Pairing.loginKey($0.origin, $0.realm, $0.username), $0.password) }, uniquingKeysWith: { _, b in b })
        for l in payload["logins"] as? [[String: Any]] ?? [] {
            guard let origin = Codes.site(l["origin"] as? String ?? ""), let password = l["password"] as? String, !password.isEmpty,
                  password.count <= 4096, let username = l["username"] as? String, username.count <= 4096 else { continue }
            let realm = String((l["realm"] as? String ?? "").prefix(1000))
            if mine[Pairing.loginKey(origin, realm, username)] == password { continue }
            app.logins.put(Logins.Synced(origin: origin, realm: realm, form: String((l["form"] as? String ?? "").prefix(1000)), username: username, password: password))
            logins += 1
        }
        var codes = 0
        let myCodes = Dictionary(app.codes.all().map { ($0.key, $0) }, uniquingKeysWith: { _, b in b })
        for c in payload["codes"] as? [[String: Any]] ?? [] {
            let code = Codes.Code(origin: c["origin"] as? String ?? "", account: String((c["account"] as? String ?? "").prefix(300)),
                                  issuer: String((c["issuer"] as? String ?? "").prefix(300)), secret: c["secret"] as? String ?? "",
                                  digits: (c["digits"] as? NSNumber)?.intValue ?? 6, period: (c["period"] as? NSNumber)?.intValue ?? 30,
                                  algorithm: c["algorithm"] as? String ?? "SHA1")
            if let site = Codes.site(code.origin), var same = myCodes["\(site)\n\(code.account)"] {
                same.origin = code.origin
                if same == code { continue }
            }
            if (try? app.codes.put(code)) != nil { codes += 1 }
        }
        let settings = payload["settings"] as? [String: Any] ?? [:]
        if let doodle = settings["doodle"] as? String, ["google", "duckduckgo"].contains(doodle) {
            DoodleResults.current = doodle == "duckduckgo" ? .duckduckgo : .google
        }
        if let ai = settings["doodleAI"] as? Bool { DoodleResults.ai = ai }
        if let look = (settings["look"] as? String).flatMap({ Look(rawValue: $0.uppercased()) }) { Look.current = look }
        return (bookmarks, logins, codes)
    }
}
