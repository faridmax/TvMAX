# TvMAX

![TvMAX](docs/logo.png)

Lecteur vidéo pour **Android TV / Google TV** et **TV Samsung** (Tizen).

TvMAX lit les vidéos des disques de la **Freebox** directement sur la TV, sans ordinateur. Au premier lancement, l'app trouve la Freebox et affiche films et séries.

**[Page de présentation](https://faridmax.github.io/TvMAX/)** · **[Télécharger l'APK Android TV](https://github.com/faridmax/TvMAX/releases/latest/download/TvMAX.apk)**

![Accueil de TvMAX](docs/img/accueil.jpg)

- `tv/` : l'interface commune aux deux versions, et l'application Samsung (lecteur AVPlay)
- `android/` : l'application Android TV (lecteur Media3), qui reprend l'interface de `tv/`
- `server/` : serveur facultatif, pour lire aussi les disques d'un ordinateur, ou convertir le son DTS pour Samsung
- `docs/` : [fonctionnement technique](docs/TECHNIQUE.md), [journal des versions](docs/JOURNAL.md), page web, logo

## Utilisation à la télécommande

| Touche | Dans les menus | Pendant la lecture |
|---|---|---|
| Haut / Bas | change de rangée, sans passer par le menu de gauche | affiche les commandes |
| Gauche | recule ; depuis le bord, ouvre le menu de gauche | recule de 10 s |
| Droite | avance ; depuis le menu, revient au contenu | avance de 10 s |
| OK | ouvre | lecture / pause |
| Retour | écran précédent | masque les commandes, puis quitte |

Le coin orange signale une vidéo jamais lue ; la barre orange, l'endroit où vous vous êtes arrêté.

## Accessibilité

L'app fournit au guide vocal de la TV le nom de l'élément choisi. Dans **Réglages** : taille, couleur et fond des sous-titres texte, et durée d'affichage des commandes de lecture.

## Installer sur Android TV

Sur la TV, installez **Downloader by AFTVnews** depuis le Play Store, tapez `faridmax.github.io/TvMAX`, puis choisissez Télécharger. Android 6 ou plus récent.

Pour compiler vous-même (Java 17 et SDK Android requis) :

```bash
cd android && ./gradlew assembleDebug
```

La version publiée est signée avec une clé qui n'est pas dans ce dépôt (`android/signature/`).

<a id="samsung"></a>
## Installer sur une TV Samsung

1. Sur la TV, ouvrez **Apps**, tapez `12345` à la télécommande, activez **Developer mode** et saisissez l'adresse IP de l'ordinateur. Redémarrez la TV.
2. Le certificat Samsung du Certificate Manager doit contenir le DUID de cette TV.
3. Dans ce dossier :

```bash
./installer-tv.sh ADRESSE_IP_DE_LA_TV
```

TV Samsung visées : 2018 (Tizen 4) et plus récentes. Testé sur une S90CA de 2023 (Tizen 9).

## Freebox

L'app utilise le partage multimédia (UPnP AV) de la Freebox. S'il est désactivé, activez-le dans Freebox OS. La liste est relue à chaque ouverture et avec le bouton Actualiser. La Freebox ne donne pas la date d'ajout des fichiers : le tri se fait par titre, année ou note. Les positions de lecture sont gardées sur la TV. Les dossiers `private`, `Musiques`, `Photos` et les échantillons sont ignorés.

## Affiches et résumés

Dans l'app : **Réglages > Affiches et résumés**, puis saisissez une clé gratuite de themoviedb.org. Les titres de vos vidéos sont alors envoyés à TMDB. Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.

## Lire les disques d'un ordinateur (facultatif)

Node.js 18 ou plus est requis. Double-cliquez sur `Démarrer TvMAX.command`, ajoutez vos dossiers dans la page http://localhost:8765 et notez le code. Sur la TV : **Réglages > Source > Choisir une autre source**.

## Aperçu sans TV

http://localhost:8765/tv/ (flèches, Entrée, Échap). Le navigateur lit moins de formats que la TV.

## Formats

| | |
|---|---|
| Conteneurs indexés | MKV, MP4, M4V, MOV, AVI, WebM, TS, M2TS, MPG, VOB, WMV, FLV, 3GP, OGV |
| Lecture directe | Samsung : ce que le lecteur de la TV accepte. Android : MKV, MP4, MOV, AVI, WebM, TS, avec les codecs vidéo de la TV ; pas de WMV |
| DTS, TrueHD | Android : décodés par l'app. Samsung : souvent muets sur les TV Samsung (DTS vérifié muet sur S90CA). Avec le serveur sur ordinateur : conversion pendant la lecture, si ffmpeg est installé (dans le PATH ou dans `server/bin/ffmpeg`) |
| Sous-titres | fichiers SRT, VTT, ASS à côté de la vidéo ; pistes intégrées. PGS et VobSub : affichés sur Android, pas sur Samsung |

Pistes, durée, résolution et HDR sont lus pour MKV, WebM, MP4, MOV et AVI. Pour les autres conteneurs, seuls le nom et la taille sont affichés.

## Noms, affiches et résumés

- Films : `Dunkirk (2017).mkv`. Séries : `Colony/Saison 1/Colony.S01E02.mkv`.
- Images locales : `poster.jpg`, `fanart.jpg` ou `NomDuFichier.jpg`. Fichiers `.nfo` reconnus.
- Le serveur accepte aussi une clé TMDB dans sa page de réglages.

## Sécurité

Pour le serveur sur ordinateur, la TV doit être appairée avec le code. Les réglages ne s'ouvrent que depuis l'ordinateur lui-même. Le trafic n'est pas chiffré : n'ouvrez pas le port 8765 sur Internet.

## Tests

```bash
cd server && npm test
```

## Licence

[GPL-3.0](LICENSE). La version Android contient [Media3](https://github.com/androidx/media) (Apache 2.0) et le [décodeur FFmpeg de Jellyfin](https://github.com/jellyfin/jellyfin-androidx-media) (GPL-3.0).

TvMAX n'est lié ni à Free, ni à Samsung, ni à Google.
