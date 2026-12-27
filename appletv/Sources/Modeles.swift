import Foundation

struct Piste: Decodable, Hashable { let langue, codec, canaux, nom: String; let force: Bool }
struct SousTitreExterne: Decodable, Hashable { let nom, url: String }
struct ImageVideo: Decodable, Hashable { let codec: String?; let l, h: Int? }

/// Film, épisode ou série, tel que l'envoie `js/apres.js`.
struct Video: Decodable, Identifiable, Hashable {
    let id, type, titre: String
    let annee, saison, episode: Int?
    let nomEpisode: String?
    let resume: String
    let note: Double?
    let genres, acteurs: [String]
    let affiche, vignette, fond: String?
    let dossier, fichier: String
    let url: String?
    var position: Double
    var vu: Bool
    var date: Double
    var duree: Double
    let taille: Double
    let conteneur, qualite: String
    let hdr: String?
    let video: ImageVideo?
    let audio, sousTitres: [Piste]
    let externes: [SousTitreExterne]
    var episodes: [Video]?

    static func == (a: Video, b: Video) -> Bool { a.id == b.id && a.position == b.position && a.vu == b.vu && a.duree == b.duree && a.titre == b.titre && a.affiche == b.affiche && a.fond == b.fond && a.resume == b.resume && a.nomEpisode == b.nomEpisode && a.audio == b.audio && a.episodes == b.episodes }
    func hash(into h: inout Hasher) { h.combine(id) }

    var serie: Bool { type == "show" }
    var nonVus: Int { (episodes ?? []).filter { !$0.vu }.count }
    var neuf: Bool { serie ? nonVus > 0 : !vu && position == 0 }
    var avance: Double { duree > 0 ? min(1, position / duree) : 0 }
    var saisons: [Int] { Array(Set((episodes ?? []).map { $0.saison ?? 0 })).sorted() }
    var numero: String { "S\(saison ?? 0) · É\(episode ?? 0)" + (nomEpisode.map { " – " + $0 } ?? "") }
    var etat: String { neuf ? "non vu" : avance > 0 ? "vu à \(Int((avance * 100).rounded())) %" : vu ? "vu" : "" }
    /// Épisode à lancer depuis la fiche d'une série.
    var courant: Video { episodes.flatMap { l in l.first { $0.position > 0 } ?? l.first { !$0.vu } ?? l.first } ?? self }
}
/// Textes affichés, découpés en petites étapes : le compilateur refuse les longues expressions dans les vues.
extension Video {
    var dureeTexte: String { duree > 0 ? Texte.duree(duree) : "" }
    var tailleTexte: String { taille > 0 ? Texte.taille(taille) : "" }
    var anneeTexte: String { annee.map { String($0) } ?? "" }
    var reperes: String { type == "episode" ? numero : anneeTexte }
    var sousTitreAffiche: String {
        if serie { let n = saisons.count; return n > 1 ? "\(n) saisons" : "\(n) saison" }
        return annee == nil ? dureeTexte : anneeTexte
    }
    var titreEpisode: String { let n = episode ?? 0; return "\(n). " + (nomEpisode ?? "Épisode \(n)") }
    var ligne: String {
        var l: [String] = [reperes, dureeTexte, qualite, hdr ?? ""]
        if let note { l.append("★ " + String(format: "%.1f", note).replacingOccurrences(of: ".", with: ",")) }
        l.append(genres.joined(separator: ", "))
        return l.liste("  ·  ")
    }
    var actionLire: String {
        let c = courant
        let debut: String = c.position > 0 ? "Reprendre à " + Texte.temps(c.position) : "Lire"
        return serie ? debut + " · S\(c.saison ?? 0) É\(c.episode ?? 0)" : debut
    }
    var technique: [(String, String)] {
        var image: [String] = []
        if let v = video { image.append(v.codec ?? ""); if let l = v.l, l > 0 { image.append("\(l) × \(v.h ?? 0)") } }
        image.append(hdr ?? "")
        let sons: [String] = audio.map { [$0.langue, $0.codec, $0.canaux].liste(" ") }
        var textes: [String] = sousTitres.map { [$0.langue, $0.codec, $0.force ? "forcés" : ""].liste(" ") }
        for e in externes { textes.append(e.nom + " (fichier)") }
        let l: [(String, String)] = [("Fichier", fichier), ("Dossier", dossier), ("Format", [conteneur, tailleTexte].liste()), ("Vidéo", image.liste()), ("Audio", sons.liste(", ")), ("Sous-titres", textes.liste(", "))]
        return l.filter { !$0.1.isEmpty }
    }
}
struct Bibliotheque: Decodable { var films: [Video]; var series: [Video] }

enum Texte {
    static func temps(_ s: Double) -> String {
        let s = Int(max(0, s)), h = s / 3600, m = s / 60 % 60, x = s % 60
        return h > 0 ? String(format: "%d:%02d:%02d", h, m, x) : String(format: "%d:%02d", m, x)
    }
    static func duree(_ s: Double) -> String { let m = Int((s / 60).rounded()); return m >= 60 ? String(format: "%d h %02d", m / 60, m % 60) : "\(m) min" }
    static func taille(_ o: Double) -> String { o > 1e9 ? String(format: "%.1f Go", o / 1e9).replacingOccurrences(of: ".", with: ",") : "\(max(1, Int(o / 1e6))) Mo" }
    static func simple(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "fr")).trimmingCharacters(in: .whitespaces) }
}
extension Array where Element == String { func liste(_ sep: String = " · ") -> String { filter { !$0.isEmpty }.joined(separator: sep) } }
