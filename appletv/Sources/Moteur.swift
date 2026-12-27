import Foundation
import JavaScriptCore

/// Fait tourner la logique commune (`tv/js`) dans JavaScriptCore : Freebox, noms, en-têtes, affiches.
/// Tout le JavaScript s'exécute sur `file` ; les messages reviennent sur le fil principal.
final class Moteur: @unchecked Sendable {
    var recevoir: ((_ sujet: String, _ texte: String) -> Void)?

    private let file = DispatchQueue(label: "tvmax.moteur", qos: .userInitiated)
    private let scripts: URL
    private var js: JSContext!
    private let reseau: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.httpMaximumConnectionsPerHost = 4
        return URLSession(configuration: c)
    }()

    /// Listes volumineuses : tvOS limite les réglages à 500 Ko et peut vider ce dossier, qui se reconstruit seul.
    private let cache: URL
    private let reglages: UserDefaults
    private static let gros: Set<String> = ["salon.box.files", "salon.box.infos", "salon.box.meta"]

    init(scripts: URL, cache: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0], reglages: UserDefaults = .standard) {
        self.scripts = scripts; self.cache = cache; self.reglages = reglages
        file.async { self.preparer() }
    }

    func appeler(_ nom: String, _ args: Any...) {
        file.async { _ = self.js.objectForKeyedSubscript("TV")?.invokeMethod(nom, withArguments: args) }
    }
    func lire(_ nom: String, _ suite: @escaping (String) -> Void) {
        file.async { let v = self.js.objectForKeyedSubscript("TV")?.invokeMethod(nom, withArguments: [])?.toString() ?? ""; DispatchQueue.main.async { suite(v) } }
    }

    private func preparer() {
        js = JSContext()
        js.exceptionHandler = { _, e in NSLog("TvMAX JS : %@ (%@:%@)", e?.toString() ?? "?", e?.objectForKeyedSubscript("sourceURL")?.toString() ?? "", e?.objectForKeyedSubscript("line")?.toString() ?? "") }

        let journal: @convention(block) (String) -> Void = { NSLog("TvMAX : %@", $0) }
        let dire: @convention(block) (String, String) -> Void = { [weak self] s, t in DispatchQueue.main.async { self?.recevoir?(s, t) } }
        let lire: @convention(block) (String) -> Any = { [unowned self] k in self.valeur(k) as Any? ?? NSNull() }
        let ecrire: @convention(block) (String, String) -> Void = { [unowned self] k, v in
            if Self.gros.contains(k) { try? v.write(to: self.cache.appendingPathComponent(k + ".json"), atomically: true, encoding: .utf8) } else { self.reglages.set(v, forKey: k) }
        }
        let minuteur: @convention(block) (Int, Double) -> Void = { [weak self] id, ms in
            self?.file.asyncAfter(deadline: .now() + ms / 1000) { self?.js.objectForKeyedSubscript("__sonner")?.call(withArguments: [id]) }
        }
        let http: @convention(block) (Int, String, String, [String: String], JSValue, Double, Bool) -> Void = { [weak self] id, m, u, h, corps, delai, brut in
            self?.demander(id, m, u, h, corps.isString ? corps.toString() : nil, delai, brut)
        }
        let xml: @convention(block) (String) -> String = { ArbreXML.json($0) }
        for (nom, f) in [("__journal", journal as Any), ("__dire", dire), ("__lire", lire), ("__ecrire", ecrire), ("__minuteur", minuteur), ("__http", http), ("__xml", xml)] {
            js.setObject(f, forKeyedSubscript: nom as NSString)
        }
        for s in ["avant", "core", "names", "probe", "subs", "sources", "apres"] {
            let u = scripts.appendingPathComponent(s + ".js")
            guard let code = try? String(contentsOf: u, encoding: .utf8) else { NSLog("TvMAX : script absent %@", s); continue }
            js.evaluateScript(code, withSourceURL: u)
        }
    }

    private func valeur(_ k: String) -> String? {
        Self.gros.contains(k) ? try? String(contentsOf: cache.appendingPathComponent(k + ".json"), encoding: .utf8) : reglages.string(forKey: k)
    }

    private func demander(_ id: Int, _ methode: String, _ adresse: String, _ entetes: [String: String], _ corps: String?, _ delai: Double, _ brut: Bool) {
        guard let u = URL(string: adresse) else { return repondre(id, 0, [:], nil, brut) }
        var r = URLRequest(url: u, timeoutInterval: delai > 0 ? delai / 1000 : 25)
        r.httpMethod = methode; r.httpBody = corps?.data(using: .utf8)
        entetes.forEach { r.setValue($1, forHTTPHeaderField: $0) }
        reseau.dataTask(with: r) { [weak self] d, rep, _ in
            let h = rep as? HTTPURLResponse
            var e: [String: String] = [:]
            h?.allHeaderFields.forEach { e["\($0)".lowercased()] = "\($1)" }
            self?.file.async { self?.repondre(id, h?.statusCode ?? 0, e, d, brut) }
        }.resume()
    }

    private func repondre(_ id: Int, _ code: Int, _ entetes: [String: String], _ d: Data?, _ brut: Bool) {
        let d = d ?? Data()
        let corps: Any = brut ? (tampon(d) ?? NSNull()) : String(decoding: d, as: UTF8.self)
        js.objectForKeyedSubscript("__repondre")?.call(withArguments: [id, code, entetes, corps])
    }
    private func tampon(_ d: Data) -> JSValue? {
        let p = UnsafeMutableRawPointer.allocate(byteCount: max(1, d.count), alignment: 8)
        d.copyBytes(to: p.assumingMemoryBound(to: UInt8.self), count: d.count)
        let ref = JSObjectMakeArrayBufferWithBytesNoCopy(js.jsGlobalContextRef, p, d.count, { p, _ in p?.deallocate() }, nil, nil)
        return ref.map { JSValue(jsValueRef: $0, in: js) }
    }

    /// Adresses où chercher la Freebox : la passerelle du réseau de l'Apple TV, sinon l'adresse habituelle.
    static func adresses() -> [String] {
        var l: [String] = [], tete: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&tete) == 0 else { return ["192.168.1.254"] }
        defer { freeifaddrs(tete) }
        var p = tete
        while let i = p {
            p = i.pointee.ifa_next
            guard let a = i.pointee.ifa_addr, a.pointee.sa_family == UInt8(AF_INET), String(cString: i.pointee.ifa_name).hasPrefix("en") else { continue }
            var nom = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(a, socklen_t(a.pointee.sa_len), &nom, socklen_t(nom.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
            let o = String(cString: nom).split(separator: ".")
            if o.count == 4, o[0] != "169" { let base = o[0...2].joined(separator: "."); l += [base + ".254", base + ".1"] }
        }
        if !l.contains("192.168.1.254") { l.append("192.168.1.254") }
        return l
    }
}

/// Convertit un document XML en arbre JSON : n = nom, a = attributs, t = texte, c = enfants.
private final class ArbreXML: NSObject, XMLParserDelegate {
    private final class Noeud {
        let n: String, a: [String: String]; var t = "", c: [Noeud] = []
        init(_ n: String, _ a: [String: String]) { self.n = n; self.a = a }
        var objet: [String: Any] { ["n": n, "a": a, "t": t, "c": c.map(\.objet)] }
    }
    private var pile = [Noeud("#", [:])]
    static func json(_ s: String) -> String {
        let d = ArbreXML(), x = XMLParser(data: Data(s.utf8))
        x.delegate = d; x.parse()
        return (try? JSONSerialization.data(withJSONObject: d.pile[0].objet)).map { String(decoding: $0, as: UTF8.self) } ?? "{\"n\":\"#\"}"
    }
    func parser(_ parser: XMLParser, didStartElement n: String, namespaceURI: String?, qualifiedName: String?, attributes a: [String: String]) { let x = Noeud(n, a); pile[pile.count - 1].c.append(x); pile.append(x) }
    func parser(_ parser: XMLParser, didEndElement n: String, namespaceURI: String?, qualifiedName: String?) { if pile.count > 1 { pile.removeLast() } }
    func parser(_ parser: XMLParser, foundCharacters s: String) { pile[pile.count - 1].t += s }
    func parser(_ parser: XMLParser, foundCDATA d: Data) { pile[pile.count - 1].t += String(decoding: d, as: UTF8.self) }
}
