import SwiftUI
import UIKit

/// Une lecture demandée : la vidéo, la suite à enchaîner et la position de départ.
struct Seance: Identifiable { let id = UUID(); let video: Video; let suite: [Video]; let depart: Double }

@MainActor
final class Biblio: ObservableObject {
    enum Etat { case connexion, absente, prete }
    @Published private(set) var etat = Etat.connexion
    @Published private(set) var films: [Video] = []
    @Published private(set) var series: [Video] = []
    @Published private(set) var source = ""
    @Published private(set) var panne = ""
    @Published private(set) var message = ""
    @Published var seance: Seance?

    private let moteur = Moteur(scripts: Bundle.main.resourceURL!)
    private var effacer: Task<Void, Never>?
    private var enAttente: Bibliotheque?

    init() { moteur.recevoir = { [weak self] s, t in MainActor.assumeIsolated { self?.recevoir(s, t) } } }

    func demarrer() {
        if films.isEmpty && series.isEmpty { etat = .connexion }
        panne = ""
        // Adresse imposée pour les essais automatiques
        let essai = ProcessInfo.processInfo.environment["TVMAX_FREEBOX"]
        moteur.appeler("demarrer", essai.map { [$0] } ?? Moteur.adresses())
    }
    func actualiser() { moteur.appeler("actualiser"); dire("Actualisation en cours") }

    private func recevoir(_ sujet: String, _ t: String) {
        switch sujet {
        case "bibliotheque":
            do {
                let b = try JSONDecoder().decode(Bibliotheque.self, from: Data(t.utf8))
                if seance == nil { poser(b) } else { enAttente = b } // ne rien redessiner sous une lecture
            } catch { NSLog("TvMAX : bibliothèque illisible %@", "\(error)") }
        case "fiche": if let v = try? JSONDecoder().decode(Video.self, from: Data(t.utf8)) { changer(v.id) { $0 = v } }
        case "source": source = t
        case "message": dire(t)
        case "panne": if films.isEmpty && series.isEmpty { panne = t; etat = .absente } else { dire(t) }
        case "absente": if films.isEmpty && series.isEmpty { etat = .absente } else { dire("La Freebox ne répond pas") }
        default: break
        }
    }
    private func poser(_ b: Bibliotheque) { films = b.films; series = b.series; etat = .prete }

    func dire(_ t: String) {
        withAnimation { message = t }
        UIAccessibility.post(notification: .announcement, argument: t)
        effacer?.cancel()
        effacer = Task { try? await Task.sleep(for: .seconds(5)); if !Task.isCancelled { withAnimation { message = "" } } }
    }

    // MARK: recherche et tris
    var tout: [Video] { films + series }
    func video(_ id: String) -> Video? { films.first { $0.id == id } ?? series.first { $0.id == id } ?? episodes.first { $0.id == id } }
    var episodes: [Video] { series.flatMap { $0.episodes ?? [] } }
    func suite(_ v: Video) -> [Video] { series.first { $0.episodes?.contains { $0.id == v.id } ?? false }?.episodes ?? [v] }

    static func trier(_ l: [Video], _ cle: String) -> [Video] {
        switch cle {
        case "annee": return l.sorted { ($0.annee ?? 0, $1.titre) > ($1.annee ?? 0, $0.titre) }
        case "note": return l.sorted { ($0.note ?? 0, $1.titre) > ($1.note ?? 0, $0.titre) }
        default: return l.sorted { $0.titre.localizedStandardCompare($1.titre) == .orderedAscending }
        }
    }
    /// Même sélection toute la journée.
    var selection: [Video] {
        let d = Calendar.current.dateComponents([.year, .month, .day], from: Date())
        let graine = UInt32(d.year! * 400 + d.month! * 31 + d.day!)
        return tout.map { v in (v.id.utf8.reduce(graine) { $0 &* 31 &+ UInt32($1) }, v) }.sorted { $0.0 < $1.0 }.prefix(16).map(\.1)
    }
    var aReprendre: [Video] {
        var l = films.filter { $0.position > 0 }
        for s in series {
            guard let e = s.episodes, let i = e.indices.filter({ e[$0].date > 0 }).max(by: { e[$0].date < e[$1].date }) else { continue }
            if e[i].position > 0 { l.append(e[i]) } else if e[i].vu, i + 1 < e.count, !e[i + 1].vu { var v = e[i + 1]; v.date = e[i].date; l.append(v) }
        }
        return Array(l.sorted { $0.date > $1.date }.prefix(20))
    }

    // MARK: lecture et progression
    func preparer(_ v: Video) { moteur.appeler("preparer", v.id) }
    func lire(_ v: Video, depuis: Double? = nil) {
        moteur.appeler("lecture", true)
        seance = Seance(video: video(v.id) ?? v, suite: suite(v), depart: depuis ?? v.position)
    }
    func fermer() {
        seance = nil; moteur.appeler("lecture", false)
        if let b = enAttente { enAttente = nil; poser(b); moteur.appeler("actualiser") }
    }
    func progres(_ v: Video, _ pos: Double, _ duree: Double) {
        moteur.appeler("progres", v.id, pos, duree)
        changer(v.id) { x in
            if x.duree == 0 { x.duree = duree }
            if x.duree > 0, pos / x.duree > 0.93 { x.position = 0; x.vu = true } else { x.position = pos.rounded() }
            x.date = Date().timeIntervalSince1970 * 1000
        }
    }
    func marquer(_ v: Video, vu: Bool) {
        for x in v.episodes ?? [v] {
            moteur.appeler("marquer", x.id, vu)
            changer(x.id) { $0.vu = vu; $0.position = 0; $0.date = Date().timeIntervalSince1970 * 1000 }
        }
    }
    private func changer(_ id: String, _ f: (inout Video) -> Void) {
        if let i = films.firstIndex(where: { $0.id == id }) { return f(&films[i]) }
        for s in series.indices { if let e = series[s].episodes?.firstIndex(where: { $0.id == id }) { return f(&series[s].episodes![e]) } }
    }

    // MARK: affiches
    func lireCle(_ f: @escaping (String) -> Void) { moteur.lire("cle", f) }
    func poserCle(_ k: String) { moteur.appeler("poserCle", k.trimmingCharacters(in: .whitespacesAndNewlines)) }
}
