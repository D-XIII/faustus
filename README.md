<p align="center"><img src="ui/icon/faustus-128.png" width="96" alt="Faustus"></p>

# Faustus

Price check Path of Exile 2 pour Linux en session **X11 (i3)**, avec le design et
le moteur de prix de [Waytrade](https://github.com/Maselkov/poe-waytrade)
(GPL-3.0, voir LICENSE.waytrade).

## Pourquoi ce projet

Je joue à PoE 2 sous NixOS. Ma session de tous les jours est niri (Wayland), et
aucun outil de price check n'y marchait : [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2)
ne voit pas les raccourcis sous Wayland et son overlay s'ouvre comme une fenêtre
normale. Waytrade, conçu pour Wayland, exige que le jeu tourne avec le pilote
Wayland de Wine, et chez moi PoE 2 plante dans ce mode (boucle de
`vkCreateSwapchainKHR: SuboptimalKHR`). Repli sur une session i3 : là, Exiled
Exchange 2 marche, mais son overlay est un calque transparent plein écran qui
oblige à faire tourner picom, lequel compose alors chaque image du jeu (environ
une demi-seconde de latence). D'où cet outil : le moteur et le design de Waytrade
(que j'aime beaucoup), mais dans une petite fenêtre **opaque** sous X11, sans
compositeur, et sans toucher au jeu.

**Vibe codé** : ce projet a été écrit en une soirée en pair-programming avec une
IA, en partant du code de Waytrade. Il marche chez moi, il est peu testé ailleurs ;
lisez le code avant de vous y fier.

- **Moteur** : `poe-waytrade-daemon`, le démon Rust de Waytrade (à installer à
  part, voir plus bas) : lecture de l'objet, prix poe.ninja, recherche de trade
  (via un Chrome headless), limites de requêtes de GGG.
- **Interface** : `ui/` — le panneau de Waytrade (`price_check.rml` + `theme.rcss`)
  refait en HTML/CSS/JS. `theme.css` est converti de `theme.rcss.upstream`.
- **Coquille** : `pricecheck/app.py` — Python + GTK3 + WebKitGTK. Une fenêtre
  *override-redirect* opaque (ne vole pas le focus du jeu, pas besoin de picom).

## Installation

Dépendances : Python 3 avec PyGObject et python-xlib, GTK 3, WebKitGTK 4.1
(`WebKit2` 4.1), glib-networking, `xdotool`, `xclip`, `xprop`, et
`poe-waytrade-daemon` dans le `PATH` (compilé depuis
[poe-waytrade](https://github.com/Maselkov/poe-waytrade), dossier `daemon/`).
Google Chrome ou Chromium pour les recherches de trade.

    git clone … && cd poe-pricecheck
    PYTHONPATH=$PWD python3 -m pricecheck serve

Dans la config i3 :

    exec --no-startup-id env PYTHONPATH=/chemin/vers/poe-pricecheck python3 -m pricecheck serve

`patches/poe-waytrade-unique-base.patch` : correctif optionnel pour le démon (un
unique dont le site de trade ne connaît pas la base, par ex. une version
transformée par une ascendance, ne trouvait aucune annonce).

## Pièges rencontrés

- **Clics perdus dans le panneau** : Wine capture la souris quand le jeu confine
  le curseur. Dans le préfixe Proton du jeu (`compatdata/2694490/pfx/user.reg`,
  jeu fermé) : section `[Software\\Wine\\X11 Driver]` avec `"GrabPointer"="N"` et
  `"GrabFullscreen"="N"`.
- **Page blanche sur NVIDIA** : géré (`WEBKIT_DISABLE_DMABUF_RENDERER=1`).
- **picom** : inutile pour cet outil ; s'il tourne, ne pas exclure PoE de
  `unredir-if-possible`, sinon chaque image du jeu passe par lui.
- **Disposition de clavier** : le raccourci est saisi par code de touche, pas
  par symbole (une touche morte ne casse rien).

## Utilisation

- `poe-pricecheck serve` tourne en fond (lancé par i3 au démarrage).
- En jeu : survoler un objet, **Ctrl+D** — saisi par l'outil seulement quand PoE est la
  fenêtre active (`pricecheck/hotkey.py`, python-xlib), libre partout ailleurs.
  L'outil envoie Ctrl+Alt+C (copie détaillée PoE 2), lit le presse-papier puis le
  restaure, et ouvre le panneau à côté de la souris.
- Le panneau reste ouvert jusqu'au × ou à un clic dans le jeu (`POE_PRICECHECK_AUTOCLOSE=1` :
  fermeture quand la souris s'éloigne, sauf après un clic dans le panneau).
- Pas de clavier dans le panneau (le jeu garde le focus) : molette sur les
  valeurs min/max, curseurs à la souris.

## Commandes

    # poe-pricecheck = python3 -m pricecheck (avec PYTHONPATH sur ce dossier)
    poe-pricecheck serve            # processus résident
    poe-pricecheck check            # le price check (raccourci i3)
    poe-pricecheck show item.txt    # afficher un objet sauvegardé (tests)
    poe-pricecheck close | quit

Dernier objet copié : `~/.local/state/poe-pricecheck/last-item.txt`.
Variables : `POE_PRICECHECK_ANY_WINDOW=1` (pas de vérif de la fenêtre du jeu),
`POE_PRICECHECK_DEBUG=1` (inspecteur WebKit), `POE_PRICECHECK_COPY_KEY`.

## Tests

`test/test.html?f=<fixture>` rend un objet de `fixtures/` dans un navigateur
(`fixtures/upstream` = objets d'exemple de Waytrade, `fixtures/game` = objets
copiés en jeu, `fixtures/responses` = réponses réelles du démon) :

    google-chrome-stable --headless=new --allow-file-access-from-files \
      --window-size=372,1000 --screenshot=out.png "file://$PWD/test/test.html?f=bow-rare-elemental"

## Licence et origines

poe-pricecheck est distribué sous **GPL-3.0-or-later** (voir `LICENSE`), parce
qu'il dérive de [Waytrade](https://github.com/Maselkov/poe-waytrade)
(© Maselkov, GPL-3.0-or-later) :

- `ui/theme.css` est converti de `assets/ui/theme.rcss` de Waytrade ;
- `ui/app.js` reprend la structure de `price_check.rml`, `map_check.rml`,
  `settings.rml` et la logique d'affichage de `src/ui.cpp` / `price_check.cpp` ;
- `ui/gear.png` vient de `assets/ui/` ;
- `fixtures/upstream/` sont les objets d'exemple de `daemon/fixtures/poe2/items`.

Icône (`ui/icon/`) : « Hood » par [Lorc](https://lorcblog.blogspot.com/),
[game-icons.net](https://game-icons.net/1x1/lorc/hood.html), sous
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), recolorée et posée sur un fond.
Le nom fait référence à Faustus, le marchand du Currency Exchange de PoE.

Polices : Inter et Cinzel, sous SIL Open Font License (`ui/fonts/*-OFL.txt`).
Le démon de prix (`poe-waytrade-daemon`) n'est pas inclus : c'est le programme de
Waytrade, appelé tel quel.
