<p align="center"><img src="ui/icon/faustus-128.png" width="96" alt="Faustus"></p>

# Faustus

> This product isn't affiliated with or endorsed by Grinding Gear Games in any way.

Path of Exile 2 price checking for Linux on **X11 (i3)**, with the look and the
price engine of [Waytrade](https://github.com/Maselkov/poe-waytrade) (GPL-3.0).

## Why

I play PoE 2 on NixOS. My everyday session is niri (Wayland), and no price
checker worked there: [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2)
doesn't see its hotkeys under Wayland, and its overlay opens as a regular
window. Waytrade, built for Wayland, needs the game on Wine's Wayland driver, and
on my machine PoE 2 crashes in that mode (a `vkCreateSwapchainKHR: SuboptimalKHR`
loop). So, an i3 session instead: Exiled Exchange 2 works there, but its overlay
is a full-screen transparent layer, which needs picom running, and picom then
composites every frame of the game (about half a second of input lag). Hence
this tool: Waytrade's engine and design (which I really like), in a small
**opaque** X11 window, with no compositor and without touching the game.

**Vibe-coded**: this was written in an evening, pair-programming with an AI,
starting from Waytrade's code. It works on my machine and has seen little
testing elsewhere; read the code before relying on it.

- **Engine**: `poe-waytrade-daemon`, Waytrade's Rust daemon (installed
  separately, see below): item parsing, poe.ninja prices, trade searches
  (through a headless Chrome), GGG's rate limits.
- **UI**: `ui/`, Waytrade's panel (`price_check.rml` + `theme.rcss`) redone in
  HTML/CSS/JS. `theme.css` is converted from `theme.rcss.upstream`.
- **Shell**: `pricecheck/app.py`, Python + GTK3 + WebKitGTK. An opaque
  *override-redirect* window: it never takes focus from the game and needs no
  compositor.

## Install

**NixOS / Nix** (flakes): the flake builds Faustus and the daemon (with the
patch below), pinned to known-good nixpkgs:

    nix run github:D-XIII/faustus -- serve          # try it
    # or in your configuration: inputs.faustus.url = "github:D-XIII/faustus";
    #   environment.systemPackages / home.packages = [ faustus.packages.x86_64-linux.default ];

and in your i3 config: `exec --no-startup-id faustus serve`. Trade searches
also need Google Chrome or Chromium on your `PATH` (not included).

**Elsewhere**: dependencies: Python 3 with PyGObject and python-xlib, GTK 3, WebKitGTK 4.1
(`WebKit2` 4.1), glib-networking, `xdotool`, `xclip`, `xprop`, and
`poe-waytrade-daemon` on the `PATH` (built from
[poe-waytrade](https://github.com/Maselkov/poe-waytrade), its `daemon/`
directory). Google Chrome or Chromium for trade searches.

    git clone https://github.com/D-XIII/faustus && cd faustus
    PYTHONPATH=$PWD python3 -m pricecheck serve

In your i3 config:

    exec --no-startup-id env PYTHONPATH=/path/to/faustus python3 -m pricecheck serve

`patches/poe-waytrade-unique-base.patch`: an optional fix for the daemon. A
unique whose base the trade site doesn't know (for instance one transformed by
an ascendancy) found no listings.

## Pitfalls we hit

- **Clicks not reaching the panel**: Wine grabs the pointer when the game
  confines the cursor. In the game's Proton prefix
  (`compatdata/2694490/pfx/user.reg`, with the game closed), add a
  `[Software\\Wine\\X11 Driver]` section with `"GrabPointer"="N"` and
  `"GrabFullscreen"="N"`.
- **Blank page on NVIDIA**: handled (`WEBKIT_DISABLE_DMABUF_RENDERER=1`).
- **picom**: not needed for this tool. If it runs, don't exclude PoE from
  `unredir-if-possible`, or every game frame goes through it.
- **Keyboard layout**: the hotkey is grabbed by keycode, not keysym, so a dead
  key layout doesn't break it.

## Usage

- `poe-pricecheck serve` runs in the background (started by i3 at login).
- In game: hover an item and press **Ctrl+D**. The keys are grabbed only while
  PoE is the active window (`pricecheck/hotkey.py`, python-xlib) and left alone
  everywhere else. The tool sends Ctrl+Alt+C (PoE 2's advanced copy), reads the
  clipboard, puts back what it held before, and opens the panel next to the
  mouse.
- The panel stays open until × or a click in the game; it hides while another
  window has the focus. Drag it by its header.
- No keyboard in the panel (the game keeps focus): use the mouse wheel on the
  min/max values and drag the sliders.
- The gear opens the settings.

**Extras**, off unless you turn them on in the settings (they go beyond the
price check):

- unidentified uniques told apart by their art, when their base has several:
  the screen around the mouse is read once, at the key press, and matched by
  the daemon, as Waytrade does ("matched by art" in the subtitle;
  `POE_PRICECHECK_ART_DUMP=/tmp/art.ppm` saves what was sent);
- waystones opening on their map check (mark mods as deadly, warning or good,
  three profiles) rather than their price;
- a wiki key (Ctrl+Alt+D, Ctrl+W or F6): the hovered item's page on poe2wiki.net;
- Escape closing the panel;
- Ctrl+wheel over the game switching stash tabs (one Left/Right arrow per
  notch; over the stash itself and over the panel the wheel is left alone);

## What Faustus reads and sends

Following GGG's [rules for third-party tools](https://www.pathofexile.com/developer/docs)
(macros and overlays):

- **Sent to the game**: Ctrl+Alt+C once per press of the price check (or wiki)
  key, nothing else; with the stash scroll on, one arrow key per wheel notch.
  Nothing is ever sent because of something read from the screen or the
  clipboard, and nothing runs on a timer.
- **Read**: the clipboard once per key press (the item the game just copied;
  the copy is awaited, not polled), plus once before it, to put back what it held
  ("Restore the clipboard", on by default). The screen around the mouse once
  per key press, only with the art match on. Never the game's memory, files or logs.
- **Online**, through `poe-waytrade-daemon`: poe.ninja for prices; the trade
  site only when you click Search (following its `X-Rate-Limit-*` headers,
  without any account session); the wiki when you use its key. With
  "Trade searches: On the trade site", Search opens the search in your own
  browser and the tool queries nothing on pathofexile.com.

GGG doesn't approve third-party tools and may change its rules: use it at
your own risk.

## Settings

The gear opens them. *Price check* and *Waystone* are the daemon's (shared
with Waytrade). *Faustus* holds this tool's: the price check key (a fixed
list: the panel can't read a key while the game has the keyboard), where
trade searches happen, closing when the mouse leaves, the panel's size (70 to
200 %, for high resolution screens), and the extras above. They're saved in
`~/.config/faustus/config.json`.

## Commands

    # poe-pricecheck = python3 -m pricecheck (with PYTHONPATH pointing here)
    poe-pricecheck serve            # resident process
    poe-pricecheck check            # run a price check (what the hotkey does)
    poe-pricecheck wiki             # open the hovered item's wiki page
    poe-pricecheck show item.txt    # show a saved item (testing)
    poe-pricecheck close | quit

Last copied item: `~/.local/state/poe-pricecheck/last-item.txt`.
Environment (wins over the settings file): `POE_PRICECHECK_HOTKEY` (default
`ctrl+d`), `POE_PRICECHECK_WIKI_HOTKEY` (default `off`),
`POE_PRICECHECK_AUTOCLOSE=1`, `POE_PRICECHECK_SCALE` (percent). Also
`POE_PRICECHECK_ANY_WINDOW=1` (don't check for the game window),
`POE_PRICECHECK_DEBUG=1` (WebKit inspector), `POE_PRICECHECK_COPY_KEY`,
`POE_PRICECHECK_DAEMON` (the daemon's path).

## Tests

`test/test.html?f=<fixture>` renders an item from `fixtures/` in a browser
(`fixtures/upstream`: Waytrade's sample items, `fixtures/game`: items copied in
game, `fixtures/responses`: real daemon replies):

    google-chrome-stable --headless=new --allow-file-access-from-files \
      --window-size=372,1000 --screenshot=out.png "file://$PWD/test/test.html?f=bow-rare-elemental"

## Licence and credits

Faustus is released under the **GPL-3.0-or-later** (see `LICENSE`), as it
derives from [Waytrade](https://github.com/Maselkov/poe-waytrade)
(© Maselkov, GPL-3.0-or-later):

- `ui/theme.css` is converted from Waytrade's `assets/ui/theme.rcss`;
- `ui/app.js` follows the structure of `price_check.rml`, `map_check.rml` and
  `settings.rml`, and the display logic of `src/ui.cpp` / `price_check.cpp`;
- `ui/gear.png` comes from `assets/ui/`;
- `fixtures/upstream/` are the sample items from `daemon/fixtures/poe2/items`.

Icon (`ui/icon/`): "Hood" by [Lorc](https://lorcblog.blogspot.com/),
[game-icons.net](https://game-icons.net/1x1/lorc/hood.html), under
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), recoloured on a
background. The name refers to Faustus, who runs the Currency Exchange in PoE.

Fonts: Inter and Cinzel, under the SIL Open Font License (`ui/fonts/*-OFL.txt`).
The price daemon (`poe-waytrade-daemon`) isn't included: it's Waytrade's
program, called as is.
