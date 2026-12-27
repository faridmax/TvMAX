import XCTest

/// Parcours à la télécommande, avec la fausse Freebox (outils/fausse-freebox.py) lancée sur le Mac.
final class TelecommandeTests: XCTestCase {
    private var app: XCUIApplication!
    private let tele = XCUIRemote.shared

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication(); app.launchEnvironment["TVMAX_FREEBOX"] = "127.0.0.1"; app.launch()
        XCTAssertTrue(app.buttons["affiche"].firstMatch.waitForExistence(timeout: 60), "La bibliothèque ne s'affiche pas")
    }
    private func photo(_ nom: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = nom; a.lifetime = .keepAlways; add(a) }
    private func secondes() -> Int {
        let e = app.staticTexts["temps"]
        if !e.exists { tele.press(.down) }
        guard e.waitForExistence(timeout: 5) else { return -1 }
        return e.label.split(separator: ":").reduce(0) { $0 * 60 + (Int($1) ?? 0) }
    }
    private func ouvrir(_ titre: String) {
        app.buttons["affiche"].firstMatch.waitForExistence(timeout: 10) ? () : XCTFail("pas d'affiche")
        // La première rangée est « Sélection du jour » : elle contient toute la bibliothèque d'essai.
        for _ in 0..<5 where !app.buttons.matching(NSPredicate(format: "identifier == 'affiche' AND hasFocus == true")).firstMatch.exists { tele.press(.down); sleep(1) }
        let but = app.buttons.matching(NSPredicate(format: "identifier == 'affiche' AND label BEGINSWITH %@ AND hasFocus == true", titre)).firstMatch
        for sens in [XCUIRemote.Button.left, .right] { for _ in 0..<7 where !but.exists { tele.press(sens); usleep(400_000) } }
        XCTAssertTrue(but.exists, "\(titre) introuvable à la télécommande")
        tele.press(.select)
        XCTAssertTrue(app.buttons["lire"].waitForExistence(timeout: 10))
        sleep(2)
        for _ in 0..<3 where !app.buttons["lire"].hasFocus { tele.press(.up); usleep(500_000) }
    }
    private func lancer(_ titre: String) {
        ouvrir(titre); photo("fiche \(titre)"); tele.press(.select)
        XCTAssertTrue(app.staticTexts["titre-lecture"].waitForExistence(timeout: 15))
        sleep(6)
        let a = secondes(); sleep(3); let b = secondes()
        photo("lecture \(titre)")
        XCTAssertGreaterThan(b, a, "\(titre) n'avance pas")
    }

    func testEcrans() {
        photo("accueil")
        for n in ["recherche", "dossiers", "réglages"] { tele.press(.right); sleep(2); photo(n) }
    }
    func testLectureCompleteEtReprise() {
        lancer("La Traversée")
        // Sous-titres : aller sur le bouton, choisir la première piste
        for _ in 0..<6 where !app.buttons["captions.bubble"].hasFocus { tele.press(.right); usleep(400_000) }
        XCTAssertTrue(app.buttons["captions.bubble"].hasFocus, "bouton Sous-titres inaccessible")
        tele.press(.select); XCTAssertTrue(app.buttons["choix-1"].waitForExistence(timeout: 5)); sleep(1); photo("panneau sous-titres")
        tele.press(.down); sleep(1); tele.press(.select); sleep(3); photo("sous-titres affichés")
        // Commandes masquées puis avance de 10 s
        sleep(7); XCTAssertFalse(app.staticTexts["temps"].exists, "les commandes ne se masquent pas"); photo("commandes masquées")
        tele.press(.right); let a = secondes(); for _ in 0..<3 { tele.press(.right) }; sleep(3)
        XCTAssertGreaterThan(secondes(), a + 30, "l'avance ne fonctionne pas")
        // Pause
        tele.press(.playPause); sleep(1); let p = secondes(); sleep(3); XCTAssertEqual(secondes(), p, "la pause ne tient pas"); photo("pause")
        tele.press(.menu); sleep(2)
        XCTAssertTrue(app.buttons["lire"].waitForExistence(timeout: 5)); XCTAssertTrue(app.buttons["lire"].label.hasPrefix("Reprendre à"), app.buttons["lire"].label); photo("reprise proposée")
        tele.press(.select); sleep(5); XCTAssertGreaterThanOrEqual(secondes(), p - 2, "la reprise repart du début")
    }
    func testDTSetSousTitreExterne() { lancer("Essai DTS") }
    func testHEVC() { lancer("Essai HEVC") }
    func testAVI() { lancer("Essai AVI") }
    func testSerie() { ouvrir("La Vigie"); photo("série"); tele.press(.select); sleep(6); XCTAssertGreaterThan(secondes(), 1); photo("épisode") }
}
