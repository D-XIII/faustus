"""Faustus's keys and wheel, grabbed only while the game has focus.

An i3 binding would take a key from every window (Ctrl+D closes a shell in a
terminal). Here one thread with its own X connection watches the root
window's _NET_ACTIVE_WINDOW and owns every grab:

- the hotkeys (price check, wiki): grabbed while PoE is the active window;
- Escape: also only while the panel is open (it closes it);
- Ctrl+wheel: while the game is active and the setting is on. Over the game
  it becomes Left/Right arrow taps (the game's previous/next stash tab, like
  Waytrade's stash_scroll); over the stash itself, or over the panel, the
  wheel event is handed back untouched.

GGG's rules for tools: every key sent to the game answers one manual input
(a key press, a wheel notch) with one action; nothing is ever sent because
of what was read from the screen or the clipboard. Keys trigger on release, so the passive grab is over when the copy key
(Ctrl+Alt+C) is sent to the game. Other threads change what is grabbed
through `call()`, which runs the change on this thread (python-xlib isn't
thread safe) and wakes its select loop.
"""
import os
import queue
import select
import threading
import time

from Xlib import X, XK, display
from Xlib.error import BadAccess
from Xlib.ext import xtest

# Lock (Caps Lock) and Mod2 (Num Lock) change the modifier state: grab with
# every combination of them, or a key wouldn't fire with Num Lock on.
_LOCKS = (0, X.LockMask, X.Mod2Mask, X.LockMask | X.Mod2Mask)
_MODS = {"ctrl": X.ControlMask, "control": X.ControlMask, "alt": X.Mod1Mask, "shift": X.ShiftMask,
         "super": X.Mod4Mask}
_MOD_BITS = X.ControlMask | X.Mod1Mask | X.ShiftMask | X.Mod4Mask

# A fast flick shouldn't run on for seconds: at most this many taps wait.
_MAX_PENDING = 8


def parse(combo):
    """"ctrl+d" -> (ControlMask, "d"). Raises KeyError on an unknown modifier."""
    *mods, key = combo.lower().split("+")
    mask = 0
    for m in mods:
        mask |= _MODS[m]
    return mask, key


def keysym(name):
    # X keysym names are case sensitive: "d", "Escape", "F5", "space".
    for n in (name, name.capitalize(), name.upper()):
        sym = XK.string_to_keysym(n)
        if sym:
            return sym
    return 0


def over_stash(x, y, height):
    """APT's / Waytrade's isStashArea: the left side panel (370/600 of the
    height wide), from the tab bar down to the bottom of the grid; x, y
    relative to the game window."""
    if height <= 0:
        return False
    return x <= height * 370 / 600 and height * 154 / 1600 < y < height * 1192 / 1600


class XThread(threading.Thread):
    def __init__(self, is_game, log, on_key, on_focus=None):
        super().__init__(daemon=True)
        self.is_game = is_game      # WM_CLASS text -> bool
        self.log = log
        self.on_key = on_key        # binding name -> None, called from this thread
        self.on_focus = on_focus    # game focused or not, called from this thread
        self.bindings = {}          # name -> combo text
        self.stash_scroll = False
        self.panel_shown = False
        self.panel_xid = 0
        self.escape = True
        self.game = False
        self.game_win = None
        self.grabbed_keys = set()   # (keycode, mask, name)
        self.armed = {}             # keycode pressed -> binding, fired on its release
        self.grabbed_wheel = False
        self.commands = queue.Queue()
        self.wake_r, self.wake_w = os.pipe()
        self.taps = queue.Queue()
        self.pending = 0
        self.last_wheel = 0.0
        self.pending_lock = threading.Lock()

    # -- called from other threads
    def call(self, fn, *args):
        self.commands.put((fn, args))
        os.write(self.wake_w, b"x")

    def set_bindings(self, bindings):
        self.call(self._set_bindings, dict(bindings))

    def set_stash_scroll(self, on):
        self.call(self._set_attr, "stash_scroll", bool(on))

    def set_escape(self, on):
        self.call(self._set_attr, "escape", bool(on))

    def set_panel(self, shown, xid=None):
        self.call(self._set_panel, bool(shown), xid)

    # -- this thread
    def run(self):
        self.d = display.Display()
        self.root = self.d.screen().root
        self.NET_ACTIVE = self.d.intern_atom("_NET_ACTIVE_WINDOW")
        self.root.change_attributes(event_mask=X.PropertyChangeMask)
        self.d.set_error_handler(lambda err, req=None: self.log("x error", err))
        threading.Thread(target=self.tapper, daemon=True).start()
        self.update_focus()
        while True:
            try:
                while self.d.pending_events():
                    self.handle(self.d.next_event())
                r, _, _ = select.select([self.d.fileno(), self.wake_r], [], [], 1.0)
                if self.wake_r in r:
                    os.read(self.wake_r, 512)
                    while True:
                        try:
                            fn, args = self.commands.get_nowait()
                        except queue.Empty:
                            break
                        fn(*args)
                    self.d.flush()
            except Exception as e:  # noqa: BLE001 (keep the keys alive)
                self.log("x thread:", repr(e))
                time.sleep(0.2)

    def _set_attr(self, name, value):
        setattr(self, name, value)
        self.apply()

    def _set_bindings(self, bindings):
        self.bindings = bindings
        self.apply()

    def _set_panel(self, shown, xid):
        self.panel_shown = shown
        if xid:
            self.panel_xid = xid
        self.apply()

    def handle(self, ev):
        if ev.type == X.PropertyNotify and ev.atom == self.NET_ACTIVE:
            self.update_focus()
        elif ev.type == X.ButtonPress and ev.detail in (4, 5):
            self.wheel(ev)
        elif ev.type == X.KeyPress:
            # Which binding is told by the press: the release may come after
            # the modifiers are already up (Ctrl let go before D).
            state = ev.state & _MOD_BITS
            for keycode, mask, name in self.grabbed_keys:
                if keycode == ev.detail and mask == state:
                    self.armed[keycode] = name
                    break
        elif ev.type == X.KeyRelease:
            name = self.armed.pop(ev.detail, None)
            if name:
                self.on_key(name)

    def active_window(self):
        try:
            prop = self.root.get_full_property(self.NET_ACTIVE, X.AnyPropertyType)
            if not prop or not prop.value or not prop.value[0]:
                return None, ""
            win = self.d.create_resource_object("window", prop.value[0])
            cls = win.get_wm_class()
            return win, " ".join(cls).lower() if cls else ""
        except Exception:  # noqa: BLE001 (window gone)
            return None, ""

    def update_focus(self):
        win, klass = self.active_window()
        game = self.is_game(klass)
        self.game_win = win if game else None
        if game != self.game:
            self.game = game
            if self.on_focus:
                self.on_focus(game)
        self.apply()

    def wanted_keys(self):
        want = set()
        if not self.game:
            return want
        combos = dict(self.bindings)
        if self.panel_shown and self.escape:
            combos["escape"] = "escape"
        for name, combo in combos.items():
            if not combo or combo == "off":
                continue
            try:
                mask, key = parse(combo)
            except KeyError:
                self.log("hotkey: bad combo", combo)
                continue
            sym = keysym(key)
            code = self.d.keysym_to_keycode(sym) if sym else 0
            if not code:
                self.log("hotkey: unknown key", combo)
                continue
            want.add((code, mask, name))
        return want

    def apply(self):
        want = self.wanted_keys()
        for code, mask, name in self.grabbed_keys - want:
            for locks in _LOCKS:
                self.root.ungrab_key(code, mask | locks)
        for code, mask, name in want - self.grabbed_keys:
            for locks in _LOCKS:
                self.root.grab_key(code, mask | locks, False, X.GrabModeAsync, X.GrabModeAsync)
        if want != self.grabbed_keys:
            self.log("keys grabbed:", sorted(n for _, _, n in want) or "none")
        self.grabbed_keys = want
        wheel = self.game and self.stash_scroll
        if wheel != self.grabbed_wheel:
            for button in (4, 5):
                for locks in _LOCKS:
                    if wheel:
                        # Sync: the pointer waits for allow_events, which hands
                        # the event back (replay) or keeps it.
                        self.root.grab_button(button, X.ControlMask | locks, False,
                                              X.ButtonPressMask | X.ButtonReleaseMask,
                                              X.GrabModeSync, X.GrabModeAsync, X.NONE, X.NONE)
                    else:
                        self.root.ungrab_button(button, X.ControlMask | locks)
            self.grabbed_wheel = wheel
        if not self.game:
            with self.pending_lock:
                self.pending = 0
        self.d.flush()

    def wheel(self, ev):
        # First thing: the pointer is frozen until we answer.
        keep = self.game and not self.over_panel(ev.root_x, ev.root_y) and not self.over_game_stash(ev.root_x,
                                                                                                    ev.root_y)
        self.d.allow_events(X.AsyncPointer if keep else X.ReplayPointer, X.CurrentTime)
        self.d.flush()
        if keep:
            with self.pending_lock:
                self.last_wheel = time.monotonic()
                step = 1 if ev.detail == 5 else -1   # down: next tab
                self.pending = max(-_MAX_PENDING, min(_MAX_PENDING, self.pending + step))
            self.taps.put(1)

    def over_panel(self, x, y):
        if not self.panel_shown or not self.panel_xid:
            return False
        try:
            win = self.d.create_resource_object("window", self.panel_xid)
            g = win.get_geometry()
            t = win.translate_coords(self.root, 0, 0)
            px, py = -t.x, -t.y
            return px <= x < px + g.width and py <= y < py + g.height
        except Exception:  # noqa: BLE001
            return False

    def over_game_stash(self, x, y):
        if not self.game_win:
            return False
        try:
            g = self.game_win.get_geometry()
            t = self.game_win.translate_coords(self.root, 0, 0)
            return over_stash(x + t.x, y + t.y, g.height)
        except Exception:  # noqa: BLE001
            return False

    def tapper(self):
        """Arrow taps for the stash: each held a couple of frames (the game
        reads the keyboard once a frame), one after the other."""
        d = display.Display()
        left, right = (d.keysym_to_keycode(keysym(n)) for n in ("Left", "Right"))
        while True:
            self.taps.get()
            while True:
                with self.pending_lock:
                    # Only for real wheel notches, just turned: one tap each
                    # (GGG's macro rule: one action per manual input).
                    if time.monotonic() - self.last_wheel > 1.0:
                        self.pending = 0
                    if self.pending == 0:
                        break
                    code = right if self.pending > 0 else left
                    self.pending += -1 if self.pending > 0 else 1
                xtest.fake_input(d, X.KeyPress, code)
                d.sync()
                time.sleep(0.03)
                xtest.fake_input(d, X.KeyRelease, code)
                d.sync()
                time.sleep(0.03)


def start(is_game, log, on_key, on_focus=None):
    t = XThread(is_game, log, on_key, on_focus)
    t.start()
    return t
