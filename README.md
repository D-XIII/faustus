# poe-pricecheck

Price check Path of Exile 2 pour i3/X11, avec le design et le moteur de prix de
[Waytrade](https://github.com/Maselkov/poe-waytrade) (GPL-3.0, voir LICENSE.waytrade).

- **Moteur** : `poe-waytrade-daemon` (le démon Rust de Waytrade, compilé dans le
  flake home-manager) : lecture de l'objet, prix poe.ninja, recherche de trade
  (via un Chrome headless), limites de requêtes de GGG.
- **Interface** : `ui/` — le panneau de Waytrade (`price_check.rml` + `theme.rcss`)
  refait en HTML/CSS/JS. `theme.css` est converti de `theme.rcss.upstream`.
- **Coquille** : `pricecheck/app.py` — Python + GTK3 + WebKitGTK. Une fenêtre
  *override-redirect* opaque (ne vole pas le focus du jeu, pas besoin de picom).

## Utilisation

- i3 lance `poe-pricecheck serve` au démarrage (processus résident).
- En jeu : survoler un objet, **Ctrl+D** — saisi par l'outil seulement quand PoE est la
  fenêtre active (`pricecheck/hotkey.py`, python-xlib), libre partout ailleurs.
  L'outil envoie Ctrl+Alt+C (copie détaillée PoE 2), lit le presse-papier puis le
  restaure, et ouvre le panneau à côté de la souris.
- Le panneau reste ouvert jusqu'au × ou à un clic dans le jeu (`POE_PRICECHECK_AUTOCLOSE=1` :
  fermeture quand la souris s'éloigne, sauf après un clic dans le panneau).
- Pas de clavier dans le panneau (le jeu garde le focus) : molette sur les
  valeurs min/max, curseurs à la souris.

## Commandes

    poe-pricecheck serve            # processus résident
    poe-pricecheck check            # le price check (raccourci i3)
    poe-pricecheck show item.txt    # afficher un objet sauvegardé (tests)
    poe-pricecheck close | quit

Dernier objet copié : `~/.local/state/poe-pricecheck/last-item.txt`.
Variables : `POE_PRICECHECK_ANY_WINDOW=1` (pas de vérif de la fenêtre du jeu),
`POE_PRICECHECK_DEBUG=1` (inspecteur WebKit), `POE_PRICECHECK_COPY_KEY`.

## Tests

`test/test.html?f=<fixture>` rend un objet de `fixtures/` dans un navigateur
(fichiers `fixtures/upstream` = objets d'exemple de Waytrade, `fixtures/responses`
= réponses réelles du démon) :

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

Polices : Inter et Cinzel, sous SIL Open Font License (`ui/fonts/*-OFL.txt`).
Le démon de prix (`poe-waytrade-daemon`) n'est pas inclus : c'est le programme de
Waytrade, appelé tel quel.
