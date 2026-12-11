"""Faustus's own settings, in $XDG_CONFIG_HOME/faustus/config.json.

The price settings (league, sellers, filters...) are the daemon's, shared
with Waytrade; these are the X11 tool's: its keys, the panel's behaviour and
size. An environment variable, when set (for instance in the i3 config),
wins over the file and the settings page shows it as fixed.
"""
import json
import os

PATH = os.path.join(os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config")), "faustus", "config.json")

# Off by default: everything that isn't the price check itself (GGG's
# guidelines ask tools to keep to what the user knowingly turns on).
DEFAULTS = {
    "hotkey": "ctrl+d",          # price check
    "trade_mode": "panel",       # panel: trade searches shown in the panel; site: opened on the trade site
    "autoclose": "off",          # on: closes when the mouse moves away
    "scale": "100",              # panel size, percent
    "wiki_hotkey": "off",        # the item's page on poe2wiki.net
    "art_match": "off",          # unidentified uniques told by their art (reads the screen at the hotkey)
    "map_check": "off",          # waystones open on their map check rather than their price
    "escape": "off",             # Escape closes the panel (taken from the game only while it's open)
    "stash_scroll": "off",       # Ctrl+wheel over the game: previous/next stash tab
    "restore_clipboard": "on",   # put back what the clipboard held before the copy (reads it first)
}

# The choices the settings page offers (the panel can't read a key: the game
# keeps the keyboard). The wiki's only use Ctrl and Alt, which the copy key
# (Ctrl+Alt+C) has anyway.
CHOICES = {
    "hotkey": ["ctrl+d", "alt+d", "ctrl+e", "f5"],
    "wiki_hotkey": ["ctrl+alt+d", "ctrl+w", "f6", "off"],
    "trade_mode": ["panel", "site"],
}
for _k in ("autoclose", "art_match", "map_check", "escape", "stash_scroll", "restore_clipboard"):
    CHOICES[_k] = ["on", "off"]
SCALE_RANGE = (70, 200)

ENV = {
    "hotkey": "POE_PRICECHECK_HOTKEY",
    "wiki_hotkey": "POE_PRICECHECK_WIKI_HOTKEY",
    "autoclose": "POE_PRICECHECK_AUTOCLOSE",
    "scale": "POE_PRICECHECK_SCALE",
}


def _from_env(key):
    v = os.environ.get(ENV.get(key, ""), "")
    if not v:
        return None
    if key == "autoclose":
        return "off" if v in ("0", "off", "no") else "on"
    return v.lower()


class Config:
    def __init__(self):
        self.saved = {}
        try:
            with open(PATH) as f:
                self.saved = {k: str(v) for k, v in json.load(f).items() if k in DEFAULTS}
        except (OSError, ValueError):
            pass

    def get(self, key):
        env = _from_env(key)
        if env is not None:
            return env
        return self.saved.get(key, DEFAULTS[key])

    def on(self, key):
        return self.get(key) == "on"

    def scale(self):
        try:
            s = int(float(self.get("scale")))
        except ValueError:
            s = 100
        return max(SCALE_RANGE[0], min(SCALE_RANGE[1], s)) / 100

    def pinned(self):
        return [k for k in DEFAULTS if _from_env(k) is not None]

    def set(self, key, value):
        """Saves one setting; returns an error text, or None."""
        if key not in DEFAULTS:
            return "Unknown setting " + key
        value = str(value).lower()
        if key == "scale":
            try:
                v = int(value)
            except ValueError:
                return "Bad size"
            value = str(max(SCALE_RANGE[0], min(SCALE_RANGE[1], v)))
        elif value not in CHOICES[key]:
            return "Bad value for " + key
        self.saved[key] = value
        try:
            os.makedirs(os.path.dirname(PATH), exist_ok=True)
            tmp = PATH + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.saved, f, indent=2, sort_keys=True)
                f.write("\n")
            os.replace(tmp, PATH)
        except OSError as e:
            return "Couldn't save: %s" % e
        return None

    def view(self):
        """What the settings page shows."""
        return {"values": {k: self.get(k) for k in DEFAULTS}, "pinned": self.pinned(),
                "choices": CHOICES, "scale_range": list(SCALE_RANGE), "path": PATH.replace(os.path.expanduser("~"), "~", 1)}
