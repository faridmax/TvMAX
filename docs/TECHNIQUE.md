# TvMAX : fonctionnement technique

## Vue d'ensemble

```
Freebox (UPnP AV, port 52424) ──HTTP──> app TV (tv/)
Ordinateur (server/, port 8765) ─HTTP─> app TV        facultatif
api.themoviedb.org ─────────────HTTPS─> app TV        facultatif, avec une clé
```

L'app est en HTML, CSS et JavaScript, sans dépendance ni étape de compilation. La syntaxe reste compatible avec Chromium 56 (TV 2018) : pas de `?.`, de `??`, de `catch {}` ni de `gap` dans les blocs flex.

## Fichiers de l'app

| Fichier | Rôle |
|---|---|
| `tv/config.xml` | manifeste Tizen : nom, icône, autorisations |
| `tv/js/core.js` | stockage, requêtes, formats de texte, icônes, recherche d'un ordinateur |
| `tv/js/sources.js` | sources de vidéos : `BoxSource` (Freebox) et `MacSource` (ordinateur), TMDB |
| `tv/js/nav.js` | déplacement du focus à la télécommande |
| `tv/js/engine.js` | lecture : AVPlay (Samsung), Media3 (Android), `<video>` dans un navigateur |
| `tv/js/player.js` | commandes, pistes, sous-titres, reprise |
| `tv/js/app.js` | écrans et touches de la télécommande |
| `tv/js/shared/` | analyse des noms, des en-têtes et des sous-titres ; aussi utilisée par le serveur |

## Version Android

`android/` ne contient que deux classes. `MainActivity` affiche `tv/index.html` dans une WebView transparente, placée au-dessus de la vidéo, et lui transmet les touches par `S.remote`. `VideoPlayer` lit la vidéo avec Media3. La page lui parle par l'objet `TvMaxNative` ; il répond par `S.emit`.

- Le son est décodé par la TV si elle sait le faire, sinon par FFmpeg (DTS, TrueHD).
- Les sous-titres texte sont affichés par la page ; ceux en image, par Media3.
- La page a le droit d'interroger toute adresse, car la Freebox n'autorise pas les autres origines. Elle ne charge que les fichiers de l'app, et toute navigation est bloquée.
- `targetSdk` reste à 34 : à partir de 36, Android ne transmet plus la touche Retour.
- `versionCode` et `versionName` sont dans `android/app/build.gradle`. L'identifiant et la clé de signature ne doivent jamais changer, sinon les mises à jour sont refusées.

## Freebox

1. `findBox` lit `http://<passerelle>:52424/device.xml` pour trouver le service ContentDirectory.
2. `browse` parcourt les dossiers avec l'action SOAP `Browse`, par pages de 200.
3. `names.js` déduit titre, année, saison et épisode du nom du fichier et de son dossier.
4. `probe.js` lit l'en-tête de chaque vidéo par requêtes HTTP partielles (`Range`), en arrière-plan et jamais pendant une lecture.
5. AVPlay reçoit l'adresse directe du fichier sur la Freebox.

Pour ajouter une source, créez un objet avec les mêmes méthodes que `BoxSource` : `load`, `rescan`, `prepare`, `progress`, `sub`, `image`, `stream`, `convert`.

## Navigation

Le menu de gauche (`#nav`) et le contenu (`#win`) sont deux zones séparées. Haut et bas restent dans la zone courante. Gauche n'entre dans le menu que s'il n'y a plus rien à gauche ; droite revient sur le dernier élément choisi. Un élément sélectionnable porte la classe `f`.

## Accessibilité

Le guide vocal de la TV ne lit que l'élément qui a le focus du navigateur : `S.nav.focus` déplace donc le vrai focus en même temps que la classe `focus`. Tout élément `f` doit avoir un nom, par son texte ou par `aria-label` ; les états montrés par une couleur (non vu, progression, choix en cours) doivent y figurer. `S.speak` annonce un texte sans l'afficher. Le champ de saisie est placé dans un cadre `f`, pour ne pas ouvrir le clavier au simple passage du curseur.

## Données gardées sur la TV

Dans `localStorage`, avec le préfixe `salon.` : `box.files` (liste), `box.infos` (en-têtes), `box.progress` (positions), `box.meta` (fiches TMDB), `tmdb` (clé), réglages. Désinstaller l'app les efface.

L'app s'est d'abord appelée « Salon ». L'identifiant `SalonPlay1.Salon` et le préfixe `salon.` sont conservés volontairement : les changer créerait une seconde app et ferait perdre les positions de lecture.

## Tester et déboguer

- `cd server && npm test` : noms, en-têtes, sous-titres, serveur complet.
- `./installer-tv.sh` sans adresse fabrique seulement `dist/TvMAX.wgt`.
- Débogage sur la TV :

```bash
~/tizen-studio/tools/sdb shell 0 debug SalonPlay1.Salon
```

La commande donne un port. Reliez-le avec `sdb forward tcp:9333 tcp:<port>`, puis ouvrez `chrome://inspect` dans Chrome et ajoutez `localhost:9333`.

## Limites connues

- Samsung, son DTS : la TV S90CA ne propose aucune piste audio pour ces fichiers. L'app l'indique. La conversion passe par le serveur sur ordinateur avec ffmpeg, et n'a été testée qu'avec un ffmpeg simulé.
- Samsung, sous-titres en image (PGS, VobSub) : non affichés.
- Android : le HEVC 10 bits, la 4K et le HDR n'ont pas été testés sur une vraie TV.
- La Freebox ne fournit pas la date d'ajout des fichiers.
- Seule la passerelle du réseau est cherchée comme serveur UPnP, pas les autres serveurs DLNA.
- Le certificat de signature est lié à une TV précise (DUID) et expire en novembre 2027.
