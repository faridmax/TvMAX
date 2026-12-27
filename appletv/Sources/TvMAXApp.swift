import SwiftUI

@main
struct TvMAXApp: App {
    @StateObject private var biblio = Biblio()
    var body: some Scene {
        WindowGroup { Racine().environmentObject(biblio).preferredColorScheme(.dark) }
    }
}

struct Racine: View {
    @EnvironmentObject var biblio: Biblio
    @Environment(\.scenePhase) private var phase

    var body: some View {
        ZStack {
            Fond()
            switch biblio.etat {
            case .connexion: Attente(titre: "Connexion…", texte: "")
            case .absente:
                VStack(spacing: 40) {
                    Attente(titre: "Freebox introuvable", texte: biblio.panne.isEmpty ? "Vérifiez que la Freebox est allumée, que son partage multimédia (UPnP AV) est actif et que TvMAX a le droit d’accéder au réseau local." : biblio.panne)
                    Button("Chercher à nouveau") { biblio.demarrer() }
                }
            case .prete: Onglets()
            }
        }
        .overlay(alignment: .bottom) { Message(texte: biblio.message) }
        .fullScreenCover(item: $biblio.seance) { s in EcranLecteur(seance: s).id(s.id).environmentObject(biblio) }
        .onAppear { biblio.demarrer() }
        .onChange(of: phase) { _, p in if p == .active, biblio.etat == .absente { biblio.demarrer() } }
    }
}

struct Onglets: View {
    var body: some View {
        TabView {
            Pile { Accueil() }.tabItem { Text("Accueil") }
            Pile { Recherche() }.tabItem { Label("Recherche", systemImage: "magnifyingglass") }
            Pile { Dossiers(chemin: "") }.tabItem { Text("Dossiers") }
            Pile { Reglages() }.tabItem { Text("Réglages") }
        }
    }
}

enum Route: Hashable { case fiche(String), liste(String, Genre), dossier(String) }
enum Genre: Hashable { case films, series, tout }

struct Pile<C: View>: View {
    @ViewBuilder let contenu: () -> C
    var body: some View {
        NavigationStack {
            contenu().navigationDestination(for: Route.self) { r in
                ZStack {
                    Fond()
                    switch r {
                    case .fiche(let id): Fiche(id: id)
                    case .liste(let t, let g): Liste(titre: t, genre: g)
                    case .dossier(let c): Dossiers(chemin: c)
                    }
                }
            }
        }
    }
}

struct Fond: View {
    var body: some View {
        RadialGradient(colors: [Color(red: 0.36, green: 0.31, blue: 0.27), Color(red: 0.11, green: 0.10, blue: 0.09)], center: .topLeading, startRadius: 100, endRadius: 2100).ignoresSafeArea()
    }
}
struct Attente: View {
    let titre, texte: String
    var body: some View {
        VStack(spacing: 24) {
            Image("Logo").resizable().scaledToFit().frame(height: 120).accessibilityHidden(true)
            Text(titre).font(.title2.bold())
            if !texte.isEmpty { Text(texte).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 1000) }
        }
    }
}
struct Message: View {
    let texte: String
    var body: some View {
        if !texte.isEmpty { Text(texte).padding(.horizontal, 40).padding(.vertical, 20).background(.black.opacity(0.85), in: Capsule()).padding(.bottom, 40).transition(.opacity) }
    }
}
