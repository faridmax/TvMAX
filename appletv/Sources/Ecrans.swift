import SwiftUI

// MARK: cartes

private let tons: [Color] = [0x7a4b3a, 0x3f5a66, 0x5b4a72, 0x4f6247, 0x7a623a, 0x6b3f50].map { Color(red: Double($0 >> 16) / 255, green: Double($0 >> 8 & 255) / 255, blue: Double($0 & 255) / 255) }
private func ton(_ s: String) -> Color { tons[Int(s.unicodeScalars.reduce(UInt32(7)) { $0 &* 31 &+ $1.value } % UInt32(tons.count))] }

struct Vignette: View {
    let video: Video
    var large = false
    var body: some View {
        let u = large ? video.vignette : video.affiche ?? video.vignette
        ton(video.titre)
            .overlay { Text(video.titre).font(.headline).multilineTextAlignment(.center).padding(20) }
            .overlay { if let u, let url = URL(string: u) { AsyncImage(url: url) { i in i.resizable().scaledToFill() } placeholder: { Color.clear } } }
            .overlay(alignment: .topTrailing) { if video.neuf { Circle().fill(.orange).frame(width: 18).padding(14).shadow(radius: 4) } }
            .overlay(alignment: .bottomLeading) {
                if video.avance > 0 { GeometryReader { g in Rectangle().fill(.orange).frame(width: g.size.width * video.avance, height: 8).frame(maxHeight: .infinity, alignment: .bottom) } }
            }
            .frame(width: large ? 400 : 240, height: large ? 225 : 360)
            .clipped()
    }
}

struct Affiche: View {
    let video: Video
    private var detail: String { video.serie ? "\(video.saisons.count) saison\(video.saisons.count > 1 ? "s" : "")" : video.annee.map(String.init) ?? (video.duree > 0 ? Texte.duree(video.duree) : "") }
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            NavigationLink(value: Route.fiche(video.id)) { Vignette(video: video) }.buttonStyle(.card)
                .accessibilityLabel([video.titre, detail, video.etat].liste(", ")).accessibilityIdentifier("affiche")
            VStack(alignment: .leading) { Text(video.titre).lineLimit(1); Text(detail).foregroundStyle(.secondary) }.font(.caption).accessibilityHidden(true)
        }.frame(width: 240)
    }
}

struct CarteLarge: View {
    @EnvironmentObject var biblio: Biblio
    let video: Video, titre, detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Button { biblio.lire(video) } label: { Vignette(video: video, large: true) }.buttonStyle(.card)
                .accessibilityLabel(["Lire " + titre, detail, video.etat].liste(", ")).accessibilityIdentifier("lire-carte")
            VStack(alignment: .leading) { Text(titre).lineLimit(1); Text(detail).lineLimit(1).foregroundStyle(.secondary) }.font(.caption).accessibilityHidden(true)
        }.frame(width: 400)
    }
}

struct Rangee<C: View>: View {
    let titre: String
    var tout: Route?
    @ViewBuilder let contenu: () -> C
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack { Text(titre).font(.title3.bold()).accessibilityAddTraits(.isHeader); Spacer(); if let tout { NavigationLink("Tout voir", value: tout).font(.caption).accessibilityLabel("Tout voir, " + titre) } }.padding(.trailing, 20)
            ScrollView(.horizontal) { LazyHStack(alignment: .top, spacing: 44) { contenu() }.padding(.vertical, 34) }.scrollClipDisabled()
        }.focusSection()
    }
}

// MARK: écrans

struct Accueil: View {
    @EnvironmentObject var biblio: Biblio
    @AppStorage("tri") private var tri = "titre"
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 30) {
                HStack {
                    Image("Logo").resizable().scaledToFit().frame(height: 64).accessibilityLabel("TvMAX")
                    Spacer()
                    Tri()
                    Button { biblio.actualiser() } label: { Image(systemName: "arrow.clockwise") }.accessibilityLabel("Actualiser")
                }.focusSection()
                if biblio.tout.isEmpty { Text("Aucune vidéo n’a été trouvée sur les disques de la Freebox.").foregroundStyle(.secondary) }
                let reprise = biblio.aReprendre
                if !reprise.isEmpty { Rangee(titre: "Reprendre") { ForEach(reprise) { v in CarteLarge(video: v, titre: v.titre, detail: v.type == "episode" ? v.numero : v.annee.map(String.init) ?? "") } } }
                if !biblio.tout.isEmpty { Rangee(titre: "Sélection du jour", tout: .liste("Toutes les vidéos", .tout)) { ForEach(biblio.selection) { Affiche(video: $0) } } }
                if !biblio.films.isEmpty { Rangee(titre: "Films", tout: .liste("Films", .films)) { ForEach(Biblio.trier(biblio.films, tri).prefix(24)) { Affiche(video: $0) } } }
                if !biblio.series.isEmpty { Rangee(titre: "Séries", tout: .liste("Séries", .series)) { ForEach(Biblio.trier(biblio.series, tri).prefix(24)) { Affiche(video: $0) } } }
            }
        }.scrollClipDisabled()
    }
}

struct Tri: View {
    @AppStorage("tri") private var tri = "titre"
    var body: some View {
        Menu { Picker("Trier par", selection: $tri) { Text("Titre").tag("titre"); Text("Année").tag("annee"); Text("Note").tag("note") } } label: { Image(systemName: "arrow.up.arrow.down") }.accessibilityLabel("Trier")
    }
}

struct Grille: View {
    let videos: [Video]
    var body: some View { LazyVGrid(columns: Array(repeating: GridItem(.fixed(240), spacing: 48, alignment: .top), count: 6), alignment: .leading, spacing: 56) { ForEach(videos) { Affiche(video: $0) } }.padding(.vertical, 30) }
}

struct Liste: View {
    @EnvironmentObject var biblio: Biblio
    @AppStorage("tri") private var tri = "titre"
    let titre: String, genre: Genre
    var body: some View {
        ScrollView {
            HStack { Text(titre).font(.title2.bold()); Spacer(); Tri() }.focusSection()
            Grille(videos: Biblio.trier(genre == .films ? biblio.films : genre == .series ? biblio.series : biblio.tout, tri))
        }.scrollClipDisabled()
    }
}

struct Recherche: View {
    @EnvironmentObject var biblio: Biblio
    @State private var texte = ""
    private var trouves: [Video] {
        let q = Texte.simple(texte)
        return q.isEmpty ? [] : Array(biblio.tout.filter { v in Texte.simple(v.titre).contains(q) || v.acteurs.contains { Texte.simple($0).contains(q) } }.prefix(60))
    }
    var body: some View {
        ScrollView {
            if trouves.isEmpty && !texte.isEmpty { Text("Aucun titre ne correspond").foregroundStyle(.secondary).padding(60) }
            Grille(videos: trouves)
        }.searchable(text: $texte, prompt: "Titre ou acteur")
    }
}

struct Dossiers: View {
    @EnvironmentObject var biblio: Biblio
    let chemin: String
    var body: some View {
        let tous = biblio.films + biblio.episodes
        let prefixe = chemin.isEmpty ? "" : chemin + "/"
        let sous = Dictionary(grouping: tous.filter { $0.dossier != chemin && $0.dossier.hasPrefix(prefixe) }) { String($0.dossier.dropFirst(prefixe.count).prefix { $0 != "/" }) }
        List {
            ForEach(sous.keys.sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { n in
                NavigationLink(value: Route.dossier(prefixe + n)) { HStack { Label(n, systemImage: "folder"); Spacer(); Text("\(sous[n]!.count) vidéo\(sous[n]!.count > 1 ? "s" : "")").foregroundStyle(.secondary) } }
            }
            ForEach(tous.filter { $0.dossier == chemin }.sorted { $0.fichier.localizedStandardCompare($1.fichier) == .orderedAscending }) { v in
                NavigationLink(value: Route.fiche(v.id)) { HStack { Text(v.fichier).lineLimit(1); Spacer(); Text([v.duree > 0 ? Texte.duree(v.duree) : "", v.taille > 0 ? Texte.taille(v.taille) : ""].liste()).foregroundStyle(.secondary) } }
            }
        }.navigationTitle(chemin.split(separator: "/").last.map(String.init) ?? "Dossiers")
    }
}

struct Fiche: View {
    @EnvironmentObject var biblio: Biblio
    let id: String
    @State private var saison: Int?

    var body: some View {
        if let v = biblio.video(id) { contenu(v).onAppear { biblio.preparer(v.courant) } } else { Text("Cette vidéo n’est plus sur la Freebox.") }
    }

    @ViewBuilder private func contenu(_ v: Video) -> some View {
        let c = v.courant, vu = v.serie ? v.nonVus == 0 : v.vu
        ZStack(alignment: .topTrailing) {
            if let f = v.fond, let u = URL(string: f) {
                AsyncImage(url: u) { $0.resizable().scaledToFill() } placeholder: { Color.clear }.frame(width: 1920, height: 1080).clipped()
                    .overlay(LinearGradient(colors: [.black.opacity(0.9), .black.opacity(0.35)], startPoint: .leading, endPoint: .trailing)).ignoresSafeArea().accessibilityHidden(true)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    VStack(alignment: .leading, spacing: 18) {
                        Text(v.titre).font(.title.bold()).accessibilityAddTraits(.isHeader)
                        Text([v.type == "episode" ? v.numero : v.annee.map(String.init) ?? "", v.duree > 0 ? Texte.duree(v.duree) : "", v.qualite, v.hdr ?? "", v.note.map { "★ " + String(format: "%.1f", $0).replacingOccurrences(of: ".", with: ",") } ?? "", v.genres.joined(separator: ", ")].liste("  ·  ")).foregroundStyle(.secondary)
                        if !v.resume.isEmpty { Text(v.resume).lineLimit(6) }
                        if !v.acteurs.isEmpty { Text("Avec " + v.acteurs.joined(separator: ", ")).font(.caption).foregroundStyle(.secondary) }
                    }.frame(maxWidth: 1100, alignment: .leading).padding(.top, 60)
                    HStack(spacing: 28) {
                        Button((c.position > 0 ? "Reprendre à " + Texte.temps(c.position) : "Lire") + (v.serie ? " · S\(c.saison ?? 0) É\(c.episode ?? 0)" : "")) { biblio.lire(c) }.accessibilityHint(v.resume).accessibilityIdentifier("lire")
                        if c.position > 0 { Button("Depuis le début") { biblio.lire(c, depuis: 0) } }
                        Button(vu ? "Marquer non vu" : "Marquer vu") { biblio.marquer(v, vu: !vu) }
                    }.focusSection()
                    if let e = v.episodes {
                        let s = saison ?? c.saison ?? 0
                        if v.saisons.count > 1 {
                            ScrollView(.horizontal) { HStack(spacing: 24) { ForEach(v.saisons, id: \.self) { n in Button { saison = n } label: { Text(n == 0 ? "Épisodes spéciaux" : "Saison \(n)").underline(n == s) }.accessibilityAddTraits(n == s ? .isSelected : []) } }.padding(.vertical, 20) }.scrollClipDisabled().focusSection()
                        }
                        ScrollView(.horizontal) {
                            LazyHStack(alignment: .top, spacing: 44) { ForEach(e.filter { ($0.saison ?? 0) == s }) { x in CarteLarge(video: x, titre: "\(x.episode ?? 0). " + (x.nomEpisode ?? "Épisode \(x.episode ?? 0)"), detail: [x.duree > 0 ? Texte.duree(x.duree) : "", x.qualite].liste()) } }.padding(.vertical, 30)
                        }.scrollClipDisabled().focusSection()
                    } else { technique(v) }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.scrollClipDisabled()
        }
    }

    private func technique(_ v: Video) -> some View {
        let l: [(String, String)] = [
            ("Fichier", v.fichier), ("Dossier", v.dossier), ("Format", [v.conteneur, v.taille > 0 ? Texte.taille(v.taille) : ""].liste()),
            ("Vidéo", v.video.map { x in [x.codec ?? "", (x.l ?? 0) > 0 ? "\(x.l!) × \(x.h ?? 0)" : "", v.hdr ?? ""].liste() } ?? ""),
            ("Audio", v.audio.map { [$0.langue, $0.codec, $0.canaux].liste(" ") }.joined(separator: ", ")),
            ("Sous-titres", (v.sousTitres.map { $0.langue + " " + $0.codec + ($0.force ? " forcés" : "") } + v.externes.map { $0.nom + " (fichier)" }).joined(separator: ", "))
        ].filter { !$0.1.isEmpty }
        return Grid(alignment: .topLeading, horizontalSpacing: 30, verticalSpacing: 10) { ForEach(l, id: \.0) { a in GridRow { Text(a.0).bold(); Text(a.1).foregroundStyle(.secondary) } } }.font(.caption).focusable().accessibilityElement(children: .combine)
    }
}

// MARK: réglages

struct Reglages: View {
    @EnvironmentObject var biblio: Biblio
    @AppStorage("audio") private var audio = "Français"
    @AppStorage("stTaille") private var taille = 48
    @AppStorage("stCouleur") private var couleur = 0xffffff
    @AppStorage("stFond") private var fond = 0
    @AppStorage("stActifs") private var actifs = false
    @AppStorage("masquer") private var masquer = 5
    @AppStorage("enchainer") private var enchainer = true
    @State private var cle = ""
    var body: some View {
        Form {
            Section("Lecture") {
                Picker("Langue audio préférée", selection: $audio) { ForEach(["Français", "Anglais", "Espagnol", "Allemand", "Italien", "Japonais"], id: \.self) { Text($0).tag($0) } }
                Picker("Masquer les commandes après", selection: $masquer) { Text("5 secondes").tag(5); Text("10 secondes").tag(10); Text("20 secondes").tag(20); Text("Jamais, touche Retour").tag(0) }
                Toggle("Enchaîner les épisodes", isOn: $enchainer)
            }
            Section("Sous-titres") {
                Toggle("Afficher par défaut", isOn: $actifs)
                Picker("Taille", selection: $taille) { Text("Petite").tag(36); Text("Moyenne").tag(48); Text("Grande").tag(60); Text("Très grande").tag(74) }
                Picker("Couleur", selection: $couleur) { Text("Blanc").tag(0xffffff); Text("Jaune").tag(0xffee32); Text("Cyan").tag(0x5ff4ff); Text("Vert").tag(0x7dff7a) }
                Picker("Fond", selection: $fond) { Text("Aucun").tag(0); Text("Semi-transparent").tag(153); Text("Noir").tag(255) }
            }
            Section {
                TextField("Clé TMDB", text: $cle).autocorrectionDisabled()
                Button("Enregistrer la clé") { biblio.poserCle(cle) }
            } header: { Text("Affiches et résumés") } footer: { Text("Créez une clé API gratuite sur themoviedb.org. L’iPhone peut servir de clavier pour la coller. Les titres de vos vidéos sont alors envoyés à TMDB. Ce produit utilise l’API TMDB mais n’est ni approuvé ni certifié par TMDB.") }
            Section("Source") {
                LabeledContent("Freebox", value: biblio.source)
                Button("Chercher à nouveau la Freebox") { biblio.demarrer(); biblio.dire("Recherche en cours") }
            }
        }.onAppear { biblio.lireCle { cle = $0 } }
    }
}
