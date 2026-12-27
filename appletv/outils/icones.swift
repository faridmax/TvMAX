// Crée Assets.xcassets à partir du logo : swift outils/icones.swift (depuis appletv/)
import AppKit
let logo = NSImage(contentsOfFile: "../tv/img/logo-clair.png")!, racine = "Assets.xcassets", fm = FileManager.default
let brut = logo.representations[0], ratio = CGFloat(brut.pixelsWide) / CGFloat(brut.pixelsHigh)
func json(_ chemin: String, _ o: [String: Any]) {
    try! fm.createDirectory(atPath: chemin, withIntermediateDirectories: true)
    var o = o; o["info"] = ["author": "xcode", "version": 1]
    try! JSONSerialization.data(withJSONObject: o, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: chemin + "/Contents.json"))
}
func dessiner(_ l: Int, _ h: Int, fond: Bool, avecLogo: Bool, _ sortie: String) {
    let r = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: l, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: r); NSGraphicsContext.current!.imageInterpolation = .high
    let z = NSRect(x: 0, y: 0, width: l, height: h)
    if fond { NSGradient(starting: NSColor(red: 0.36, green: 0.31, blue: 0.27, alpha: 1), ending: NSColor(red: 0.11, green: 0.10, blue: 0.09, alpha: 1))!.draw(in: z, angle: -50) }
    if avecLogo { var t = CGFloat(h) * 0.62, w = t * ratio; if w > CGFloat(l) * 0.8 { w = CGFloat(l) * 0.8; t = w / ratio }; logo.draw(in: NSRect(x: (CGFloat(l) - w) / 2, y: (CGFloat(h) - t) / 2, width: w, height: t)) }
    NSGraphicsContext.restoreGraphicsState()
    try! r.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: sortie))
}
func image(_ d: String, _ l: Int, _ h: Int, _ echelles: [Int], fond: Bool, logo: Bool) {
    json(d, ["images": echelles.map { ["idiom": "tv", "scale": "\($0)x", "filename": "i\($0).png"] }])
    for e in echelles { dessiner(l * e, h * e, fond: fond, avecLogo: logo, d + "/i\(e).png") }
}
func pile(_ d: String, _ l: Int, _ h: Int, _ echelles: [Int]) {
    json(d, ["layers": [["filename": "Logo.imagestacklayer"], ["filename": "Fond.imagestacklayer"]]])
    for (n, f) in [("Logo", false), ("Fond", true)] { json(d + "/\(n).imagestacklayer", [:]); image(d + "/\(n).imagestacklayer/Content.imageset", l, h, echelles, fond: f, logo: !f) }
}
try? fm.removeItem(atPath: racine); json(racine, [:])
let b = racine + "/Icone.brandassets"
json(b, ["assets": [
    ["filename": "Magasin.imagestack", "idiom": "tv", "role": "primary-app-icon", "size": "1280x768"],
    ["filename": "Accueil.imagestack", "idiom": "tv", "role": "primary-app-icon", "size": "400x240"],
    ["filename": "Large.imageset", "idiom": "tv", "role": "top-shelf-image-wide", "size": "2320x720"],
    ["filename": "Haut.imageset", "idiom": "tv", "role": "top-shelf-image", "size": "1920x720"]]])
pile(b + "/Magasin.imagestack", 1280, 768, [1]); pile(b + "/Accueil.imagestack", 400, 240, [1, 2])
image(b + "/Large.imageset", 2320, 720, [1, 2], fond: true, logo: true); image(b + "/Haut.imageset", 1920, 720, [1, 2], fond: true, logo: true)
json(racine + "/Logo.imageset", ["images": [["idiom": "universal", "filename": "logo.png"]]])
try! fm.copyItem(atPath: "../tv/img/logo-clair.png", toPath: racine + "/Logo.imageset/logo.png")
