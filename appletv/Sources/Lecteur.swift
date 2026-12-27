import SwiftUI
import TVVLCKit

/// Lecture par VLC : MKV, AVI, DTS et sous-titres en image compris.
@MainActor
final class Lecteur: NSObject, ObservableObject {
    enum Format: String { case entiere = "Image entière", agrandie = "Image agrandie", etiree = "Image étirée" }
    enum SousTitre: Hashable { case aucun, interne(Int), externe(Int) }

    @Published private(set) var temps = 0.0
    @Published private(set) var duree = 0.0
    @Published private(set) var lit = false
    @Published private(set) var charge = true
    @Published private(set) var cible: Double?
    @Published private(set) var audio = 0
    @Published private(set) var sousTitre = SousTitre.aucun
    @Published private(set) var retard = 0
    @Published private(set) var format = Format.entiere

    let video: Video
    let ecran = UIView()
    var fini: () -> Void = {}
    var echec: () -> Void = {}
    var garder: (_ position: Double, _ duree: Double) -> Void = { _, _ in }

    private let vlc: VLCMediaPlayer
    private var garde = 0.0, pistesPosees = false, termine = false
    private var saut: Task<Void, Never>?
    private var ajoutes: [Int: Int32] = [:]
    private var veille: NSObjectProtocol?

    init(_ v: Video, depart: Double) {
        video = v; duree = v.duree; temps = depart; garde = depart
        let r = UserDefaults.standard
        let taille = r.object(forKey: "stTaille") as? Int ?? 48, couleur = r.object(forKey: "stCouleur") as? Int ?? 0xffffff
        vlc = VLCMediaPlayer(options: ["--freetype-rel-fontsize=\(1080 / taille)", "--freetype-color=\(couleur)", "--freetype-background-color=0", "--freetype-background-opacity=\(r.integer(forKey: "stFond"))", "--subsdec-encoding=Windows-1252", "--network-caching=2000"])
        super.init()
        let voulue = r.string(forKey: "audio") ?? "Français"
        audio = v.audio.firstIndex { $0.langue == voulue } ?? 0
        if r.bool(forKey: "stActifs") {
            if !v.externes.isEmpty { sousTitre = .externe(v.externes.firstIndex { $0.nom.range(of: #"(^|[ ._-])(fr|fre|fra|french|vf)([ ._-]|$)"#, options: [.regularExpression, .caseInsensitive]) != nil } ?? 0) }
            else if let i = v.sousTitres.firstIndex(where: { $0.langue == "Français" && !$0.force }) { sousTitre = .interne(i) }
        }
        ecran.backgroundColor = .black
        vlc.drawable = ecran
        vlc.delegate = self
        guard let u = v.url.flatMap(URL.init(string:)) else { return }
        let m = VLCMedia(url: u)
        if depart > 0 { m.addOption(":start-time=\(depart)") }
        vlc.media = m
        // L'app passe en arrière-plan : pause et position gardée
        veille = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.pause() } }
    }

    func demarrer() { UIApplication.shared.isIdleTimerDisabled = true; vlc.play() }
    func fermer() {
        guard !termine else { return }
        termine = true; saut?.cancel(); enregistrer(force: true)
        if let veille { NotificationCenter.default.removeObserver(veille) }
        vlc.delegate = nil; vlc.stop(); vlc.drawable = nil
        UIApplication.shared.isIdleTimerDisabled = false
    }
    func pause() { if vlc.isPlaying { vlc.pause(); enregistrer(force: true) } }
    func basculer() { if vlc.isPlaying { pause() } else { vlc.play() } }

    /// Les appuis rapprochés s'additionnent avant de déplacer la lecture.
    func sauter(_ s: Double) {
        let but = max(0, min(duree > 0 ? duree - 3 : .infinity, (cible ?? temps) + s))
        cible = but; saut?.cancel()
        saut = Task {
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled else { return }
            vlc.time = VLCTime(int: Int32(but * 1000)); temps = but; cible = nil
            UIAccessibility.post(notification: .announcement, argument: Texte.temps(but))
        }
    }

    private static func pistes(_ l: [Any]) -> [Int32] { l.compactMap { ($0 as? NSNumber)?.int32Value }.filter { $0 >= 0 } }
    var nomsAudio: [String] {
        if !video.audio.isEmpty { return video.audio.map { [$0.nom, $0.langue, $0.codec, $0.canaux].liste() } }
        return zip(vlc.audioTrackIndexes, vlc.audioTrackNames).filter { (($0.0 as? NSNumber)?.intValue ?? -1) >= 0 }.map { "\($0.1)" }
    }
    func choisirAudio(_ i: Int) { let l = Self.pistes(vlc.audioTrackIndexes); audio = i; if l.indices.contains(i) { vlc.currentAudioTrackIndex = l[i] } }
    func choisir(_ s: SousTitre) {
        sousTitre = s; UserDefaults.standard.set(s != .aucun, forKey: "stActifs")
        poserSousTitre()
    }
    private func poserSousTitre() {
        let l = Self.pistes(vlc.videoSubTitlesIndexes)
        switch sousTitre {
        case .aucun: vlc.currentVideoSubTitleIndex = -1
        case .interne(let i): vlc.currentVideoSubTitleIndex = l.indices.contains(i) ? l[i] : -1
        case .externe(let i):
            if let p = ajoutes[i] { vlc.currentVideoSubTitleIndex = p; return }
            guard video.externes.indices.contains(i), let u = URL(string: video.externes[i].url) else { return }
            _ = vlc.addPlaybackSlave(u, type: .subtitle, enforce: true)
            Task { // la piste n'apparaît qu'une fois le fichier lu
                for _ in 0..<20 {
                    try? await Task.sleep(for: .milliseconds(250))
                    if let p = Self.pistes(vlc.videoSubTitlesIndexes).first(where: { !l.contains($0) }) { ajoutes[i] = p; if sousTitre == .externe(i) { vlc.currentVideoSubTitleIndex = p }; return }
                }
            }
        }
    }
    func decaler(_ ms: Int) { retard += ms; vlc.currentVideoSubTitleDelay = retard * 1000 }

    func changerFormat() {
        format = format == .entiere ? .agrandie : format == .agrandie ? .etiree : .entiere
        func poser(_ s: String?, _ f: (UnsafeMutablePointer<CChar>?) -> Void) { let p = s.flatMap { strdup($0) }; f(p); free(p) }
        poser(format == .etiree ? "16:9" : nil) { vlc.videoAspectRatio = $0 }
        poser(format == .agrandie ? "16:9" : nil) { vlc.videoCropGeometry = $0 }
    }

    private func enregistrer(force: Bool = false) {
        guard temps > 5, force || abs(temps - garde) >= 10 else { return }
        garde = temps; garder(temps, duree)
    }
    private func etat() {
        lit = vlc.isPlaying
        switch vlc.state {
        case .playing, .paused: if vlc.hasVideoOut || vlc.time.intValue > 0 { charge = false }
        case .ended:
            guard !termine else { return }
            // Une coupure du réseau se présente aussi comme une fin
            if duree > 0, temps < duree * 0.9 { return echec() }
            if duree > 0 { temps = duree }
            enregistrer(force: true); fini()
        case .error: if !termine { echec() }
        default: break
        }
    }
    private func avancer() {
        guard !termine else { return }
        charge = false; lit = vlc.isPlaying
        if duree == 0, let l = vlc.media?.length.intValue, l > 0 { duree = Double(l) / 1000 }
        if !pistesPosees, !Self.pistes(vlc.audioTrackIndexes).isEmpty || vlc.hasVideoOut { pistesPosees = true; if audio > 0 { choisirAudio(audio) }; poserSousTitre() }
        guard cible == nil else { return }
        let t = Double(vlc.time.intValue) / 1000
        if t > 0 { temps = t; enregistrer() }
    }
}
extension Lecteur: VLCMediaPlayerDelegate {
    nonisolated func mediaPlayerStateChanged(_ n: Notification) { DispatchQueue.main.async { MainActor.assumeIsolated { self.etat() } } }
    nonisolated func mediaPlayerTimeChanged(_ n: Notification) { DispatchQueue.main.async { MainActor.assumeIsolated { self.avancer() } } }
}

private struct Image_: UIViewRepresentable {
    let vue: UIView
    func makeUIView(context: Context) -> UIView { vue }
    func updateUIView(_ v: UIView, context: Context) {}
}
private struct Invisible: ButtonStyle { func makeBody(configuration: Configuration) -> some View { configuration.label } }

struct EcranLecteur: View {
    @EnvironmentObject var biblio: Biblio
    @StateObject private var lecteur: Lecteur
    @AppStorage("masquer") private var masquer = 5
    @AppStorage("enchainer") private var enchainer = true
    @State private var visible = true
    @State private var panneau: Panneau?
    @State private var minuterie: Task<Void, Never>?
    @FocusState private var focus: Champ?
    private let seance: Seance
    private enum Panneau { case audio, sousTitres }
    private enum Champ: Hashable { case fond, barre, lecture, autre(String), choix(Int) }

    init(seance: Seance) { self.seance = seance; _lecteur = StateObject(wrappedValue: Lecteur(seance.video, depart: seance.depart)) }

    private var suivante: Video? { seance.suite.firstIndex { $0.id == seance.video.id }.flatMap { $0 + 1 < seance.suite.count ? seance.suite[$0 + 1] : nil } }

    var body: some View {
        ZStack {
            Image_(vue: lecteur.ecran).ignoresSafeArea()
            if !visible {
                // Commandes masquées : toute la surface reçoit la télécommande
                Button { lecteur.basculer(); montrer() } label: { Color.white.opacity(0.001) }.buttonStyle(Invisible()).focused($focus, equals: .fond).ignoresSafeArea()
                    .onMoveCommand { d in switch d { case .left: lecteur.sauter(-10); case .right: lecteur.sauter(10); default: break }; montrer(.barre) }
                    .accessibilityLabel("Vidéo, " + seance.video.titre)
            }
            if lecteur.charge { ProgressView().scaleEffect(2) }
            if visible { commandes.disabled(panneau != nil).transition(.opacity) }
            if let panneau { choix(panneau) }
        }
        .background(.black)
        .overlay(alignment: .top) { Message(texte: biblio.message) }
        .onPlayPauseCommand { lecteur.basculer(); montrer() }
        .onExitCommand {
            if panneau != nil { panneau = nil; montrer() } else if visible && lecteur.lit { cacher() } else { quitter() }
        }
        .onAppear {
            lecteur.garder = { biblio.progres(seance.video, $0, $1) }
            lecteur.fini = { if enchainer, let s = suivante { biblio.lire(s, depuis: 0) } else { biblio.fermer() } }
            lecteur.echec = { biblio.dire("Lecture interrompue : fichier illisible ou Freebox injoignable"); biblio.fermer() }
            lecteur.demarrer(); montrer()
        }
        .onDisappear { minuterie?.cancel(); lecteur.fermer() }
        .onChange(of: focus) { _, f in if f != .fond, visible { relancer() } }
        .onChange(of: lecteur.lit) { _, _ in if visible { relancer() } }
    }

    private func quitter() { lecteur.fermer(); biblio.fermer() }
    private func montrer(_ f: Champ = .lecture) { let avant = visible; visible = true; if !avant || focus == nil || focus == .fond { focus = f; Task { focus = f } }; relancer() }
    private func cacher() { minuterie?.cancel(); withAnimation { visible = false }; focus = .fond; Task { focus = .fond } }
    private func relancer() {
        minuterie?.cancel()
        guard masquer > 0 else { return }
        minuterie = Task { try? await Task.sleep(for: .seconds(masquer)); if !Task.isCancelled, lecteur.lit, panneau == nil, !UIAccessibility.isVoiceOverRunning { cacher() } }
    }

    private var commandes: some View {
        let t = lecteur.cible ?? lecteur.temps, v = seance.video
        return VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 8) {
                Text(v.type == "episode" ? v.titre + " – " + v.numero : v.titre).font(.title3.bold()).accessibilityIdentifier("titre-lecture")
                Text([v.qualite, v.hdr ?? "", v.conteneur].liste()).foregroundStyle(.secondary)
            }
            Spacer()
            HStack { Text(Texte.temps(t)).accessibilityIdentifier("temps"); Spacer(); if lecteur.duree > 0 { Text("-" + Texte.temps(lecteur.duree - t)) } }.monospacedDigit()
            Button { lecteur.basculer() } label: {
                GeometryReader { g in
                    ZStack(alignment: .leading) { Capsule().fill(.white.opacity(0.3)); Capsule().fill(.orange).frame(width: lecteur.duree > 0 ? max(12, g.size.width * min(1, t / lecteur.duree)) : 12) }
                }.frame(height: focus == .barre ? 20 : 10)
            }.buttonStyle(Invisible()).focused($focus, equals: .barre)
                .onMoveCommand { d in switch d { case .left: lecteur.sauter(-10); relancer(); case .right: lecteur.sauter(30); relancer(); case .down: focus = .lecture; default: break } }
                .accessibilityLabel("Position, gauche et droite pour se déplacer").accessibilityValue(Texte.temps(t))
            HStack(spacing: 30) {
                bouton("gobackward.10", "Reculer de 10 secondes") { lecteur.sauter(-10) }
                Button { lecteur.basculer(); relancer() } label: { Image(systemName: lecteur.lit ? "pause.fill" : "play.fill").frame(width: 60) }.focused($focus, equals: .lecture).accessibilityLabel(lecteur.lit ? "Pause" : "Lecture").accessibilityIdentifier("lecture-pause")
                bouton("goforward.30", "Avancer de 30 secondes") { lecteur.sauter(30) }
                bouton("waveform", "Audio") { ouvrir(.audio) }
                bouton("captions.bubble", "Sous-titres") { ouvrir(.sousTitres) }
                bouton("aspectratio", "Format de l’image") { lecteur.changerFormat(); biblio.dire(lecteur.format.rawValue) }
                if let s = suivante { bouton("forward.end.fill", "Épisode suivant") { biblio.lire(s) } }
            }.focusSection()
        }
        .padding(.horizontal, 90).padding(.vertical, 60)
        .background(LinearGradient(stops: [.init(color: .black.opacity(0.75), location: 0), .init(color: .clear, location: 0.3), .init(color: .clear, location: 0.55), .init(color: .black.opacity(0.85), location: 1)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .ignoresSafeArea()
    }
    private func bouton(_ icone: String, _ nom: String, _ f: @escaping () -> Void) -> some View {
        Button { f(); relancer() } label: { Image(systemName: icone).frame(width: 60) }.focused($focus, equals: .autre(icone)).accessibilityLabel(nom).accessibilityIdentifier(icone)
    }

    // MARK: pistes
    private struct Option { let nom: String; let actif: Bool; var reste = false; let f: () -> Void }
    private func ouvrir(_ p: Panneau) { minuterie?.cancel(); panneau = p; let i = options(p).firstIndex { $0.actif } ?? 0; Task { focus = .choix(i) } }
    private func options(_ p: Panneau) -> [Option] {
        if p == .audio { return lecteur.nomsAudio.enumerated().map { i, n in Option(nom: n, actif: i == lecteur.audio) { lecteur.choisirAudio(i) } } }
        var l = [Option(nom: "Désactivés", actif: lecteur.sousTitre == .aucun) { lecteur.choisir(.aucun) }]
        for (i, s) in seance.video.externes.enumerated() { l.append(Option(nom: s.nom + " · fichier", actif: lecteur.sousTitre == .externe(i)) { lecteur.choisir(.externe(i)) }) }
        for (i, s) in seance.video.sousTitres.enumerated() { l.append(Option(nom: [s.nom.isEmpty ? s.langue : s.nom, s.codec, s.force ? "forcés" : ""].liste(), actif: lecteur.sousTitre == .interne(i)) { lecteur.choisir(.interne(i)) }) }
        if lecteur.sousTitre != .aucun { for (n, d) in [("Afficher 0,5 s plus tôt", -500), ("Afficher 0,5 s plus tard", 500)] { l.append(Option(nom: n, actif: false, reste: true) { lecteur.decaler(d); biblio.dire(String(format: "Décalage : %.1f s", Double(lecteur.retard) / 1000).replacingOccurrences(of: ".", with: ",")) }) } }
        return l
    }
    private func choix(_ p: Panneau) -> some View {
        HStack {
            Spacer()
            VStack(alignment: .leading, spacing: 24) {
                Text(p == .audio ? "Audio" : "Sous-titres").font(.title3.bold()).accessibilityAddTraits(.isHeader)
                ScrollView {
                    VStack(spacing: 16) {
                        let l = options(p)
                        if l.isEmpty { Text("Aucune piste").foregroundStyle(.secondary) }
                        ForEach(l.indices, id: \.self) { i in
                            Button { l[i].f(); if !l[i].reste { panneau = nil; montrer(); focus = .lecture } } label: { HStack { Image(systemName: "checkmark").opacity(l[i].actif ? 1 : 0); Text(l[i].nom).lineLimit(2); Spacer() }.frame(width: 560) }
                                .focused($focus, equals: .choix(i)).accessibilityAddTraits(l[i].actif ? .isSelected : []).accessibilityIdentifier("choix-\(i)")
                        }
                    }.padding(20)
                }
            }.padding(50).frame(width: 760).frame(maxHeight: .infinity).background(.black.opacity(0.88))
        }.ignoresSafeArea().focusSection()
    }
}
