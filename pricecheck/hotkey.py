"""The price check hotkey (Ctrl+D by default), grabbed only while the game has focus.

An i3 binding would take the key from every window (Ctrl+D closes a shell in
a terminal). Here a thread with its own X connection watches the root
window's _NET_ACTIVE_WINDOW: while PoE is active it grabs the key on the root
window, otherwise it lets it go. The check runs on the key's release, so the
passive grab is over when Ctrl+Alt+C is sent to the game.
"""
import os
import threading

from Xlib import X, XK, display
from Xlib.error import BadAccess

# Lock (Caps Lock) and Mod2 (Num Lock) change the modifier state: grab with
# every combination of them, or the key wouldn't fire with Num Lock on.
_LOCKS = (0, X.LockMask, X.Mod2Mask, X.LockMask | X.Mod2Mask)
_MODS = {"ctrl": X.ControlMask, "control": X.ControlMask, "alt": X.Mod1Mask, "shift": X.ShiftMask,
         "super": X.Mod4Mask}


def parse(combo):
    *mods, key = combo.lower().split("+")
    mask = 0
    for m in mods:
        mask |= _MODS[m]
    return mask, key


class Hotkey(threading.Thread):
    def __init__(self, combo, is_game, on_press, log, on_focus=None):
        super().__init__(daemon=True)
        self.on_focus = on_focus        # game focused or not: called from this thread
        self.mask, self.keyname = parse(combo)
        self.is_game = is_game          # WM_CLASS text -> bool
        self.on_press = on_press        # called from this thread
        self.log = log
        self.grabbed = False

    def run(self):
        self.d = display.Display()
        self.root = self.d.screen().root
        self.keycode = self.d.keysym_to_keycode(XK.string_to_keysym(self.keyname))
        self.NET_ACTIVE = self.d.intern_atom("_NET_ACTIVE_WINDOW")
        self.root.change_attributes(event_mask=X.PropertyChangeMask)
        self.update()
        while True:
            ev = self.d.next_event()
            if ev.type == X.PropertyNotify and ev.atom == self.NET_ACTIVE:
                self.update()
            elif ev.type == X.KeyRelease and ev.detail == self.keycode:
                self.on_press()

    def active_class(self):
        try:
            prop = self.root.get_full_property(self.NET_ACTIVE, X.AnyPropertyType)
            if not prop or not prop.value:
                return ""
            win = self.d.create_resource_object("window", prop.value[0])
            cls = win.get_wm_class()
            return " ".join(cls).lower() if cls else ""
        except Exception:  # noqa: BLE001 (window gone)
            return ""

    def update(self):
        want = self.is_game(self.active_class())
        if want == self.grabbed:
            return
        if self.on_focus:
            self.on_focus(want)
        for locks in _LOCKS:
            if want:
                self.root.grab_key(self.keycode, self.mask | locks, False, X.GrabModeAsync, X.GrabModeAsync)
            else:
                self.root.ungrab_key(self.keycode, self.mask | locks)
        self.d.sync()
        self.grabbed = want
        self.log("hotkey", "grabbed" if want else "released", "keycode", self.keycode, "mask", hex(self.mask))


def start(is_game, on_press, log, on_focus=None):
    combo = os.environ.get("POE_PRICECHECK_HOTKEY", "ctrl+d")
    try:
        h = Hotkey(combo, is_game, on_press, log, on_focus)
        h.start()
        return h
    except BadAccess:
        log("hotkey", combo, "is taken by another program")
        return None
