"""Read physical X11 events and emit visual feedback after checking AT-SPI focus."""
import collections
import json
import threading
import time

import gi
from Xlib import X, display
from Xlib.ext import record
from Xlib.protocol import rq

from gi.repository import GLib

try:
    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi
except (ImportError, ValueError):
    Atspi = None

CODES = {
    1:"Escape",12:"Minus",13:"Equal",14:"Backspace",15:"Tab",26:"BracketLeft",
    27:"BracketRight",28:"Enter",29:"ControlLeft",39:"Semicolon",40:"Quote",
    41:"Backquote",42:"ShiftLeft",43:"Backslash",51:"Comma",52:"Period",
    53:"Slash",54:"ShiftRight",55:"NumpadMultiply",56:"AltLeft",57:"Space",
    58:"CapsLock",71:"Numpad7",72:"Numpad8",73:"Numpad9",74:"NumpadSubtract",
    75:"Numpad4",76:"Numpad5",77:"Numpad6",78:"NumpadAdd",79:"Numpad1",
    80:"Numpad2",81:"Numpad3",82:"Numpad0",83:"NumpadDecimal",86:"IntlBackslash",
    87:"F11",88:"F12",96:"NumpadEnter",97:"ControlRight",98:"NumpadDivide",
    100:"AltRight",103:"ArrowUp",105:"ArrowLeft",106:"ArrowRight",108:"ArrowDown",
    102:"Home",104:"PageUp",107:"End",109:"PageDown",110:"Insert",111:"Delete",
    69:"NumLock",70:"ScrollLock",99:"PrintScreen",119:"Pause",125:"MetaLeft",126:"MetaRight",127:"ContextMenu",
}
for base, values, prefix in [(2,"1234567890","Digit"), (16,"QWERTYUIOP","Key"),
                             (30,"ASDFGHJKL","Key"), (44,"ZXCVBNM","Key")]:
    CODES.update({base+index: prefix+value for index,value in enumerate(values)})
CODES.update({58+index: f"F{index}" for index in range(1,11)})

output_lock = threading.Lock()
pending_lock = threading.Lock()
pending = collections.deque(maxlen=32)
focus_nodes = {}
access_display = display.Display()
record_display = display.Display()
focus_display = display.Display()
active_atom = access_display.intern_atom("_NET_ACTIVE_WINDOW")
pid_atom = access_display.intern_atom("_NET_WM_PID")
last_focus = None
queue_scheduled = False
last_pointer = None
move_delta = [0, 0]
last_move = 0.0


def emit(event_type, **details):
    with output_lock:
        print(json.dumps(dict(type=event_type, **details), separators=(",", ":")), flush=True)


def x_focus(connection):
    try:
        entry = connection.get_input_focus().focus
        return getattr(entry, "id", 0)
    except Exception:
        return 0


def foreground():
    focus = x_focus(access_display)
    try:
        root = access_display.screen().root
        active = root.get_full_property(active_atom, X.AnyPropertyType)
        if not active or not len(active.value) or not active.value[0]:
            return (focus, 0)
        window = access_display.create_resource_object("window", int(active.value[0]))
        pid = window.get_full_property(pid_atom, X.AnyPropertyType)
        return (focus, int(pid.value[0])) if pid and len(pid.value) else (focus, 0)
    except Exception:
        return (focus, 0)


def on_focus(event):
    try:
        pid = event.source.get_process_id()
        if event.detail1:
            if len(focus_nodes) >= 80:
                focus_nodes.pop(next(iter(focus_nodes)))
            focus_nodes[pid] = event.source
        elif focus_nodes.get(pid) == event.source:
            focus_nodes.pop(pid, None)
    except Exception:
        pass
    refresh()


def find_focus(pid):
    desktop = Atspi.get_desktop(0)
    if not desktop:
        return None
    for index in range(min(desktop.get_child_count(), 150)):
        app = desktop.get_child_at_index(index)
        if not app or app.get_process_id() != pid:
            continue
        nodes = collections.deque([app])
        deadline = time.monotonic() + .055
        while nodes and time.monotonic() < deadline:
            node = nodes.popleft()
            if node.get_state_set().contains(Atspi.StateType.FOCUSED):
                return node
            nodes.extend(child for i in range(min(node.get_child_count(), 45))
                         if (child := node.get_child_at_index(i)))
        break
    return None


def password_field(focus, pid):
    if not focus or not pid:
        return None
    try:
        node = focus_nodes.get(pid)
        if node is None:
            return None
        node.clear_cache()
        if not node.get_state_set().contains(Atspi.StateType.FOCUSED):
            focus_nodes.pop(pid, None)
            return None
        role = node.get_role()
        if role in {Atspi.Role.UNKNOWN, Atspi.Role.INVALID, Atspi.Role.APPLICATION, Atspi.Role.FRAME, Atspi.Role.WINDOW}:
            return None
        return role == Atspi.Role.PASSWORD_TEXT
    except Exception:
        return None


def publish_focus(state):
    global last_focus
    was_private = last_focus is True
    last_focus = state
    if was_private != (state is True):
        emit("privacy", active=state is True)


def refresh():
    publish_focus(password_field(*foreground()))


def poll():
    focus, pid = foreground()
    if Atspi is not None and focus and pid and pid not in focus_nodes:
        try:
            node = find_focus(pid)
            if node:
                focus_nodes[pid] = node
        except Exception:
            pass
    refresh()
    return True


def deliver():
    global queue_scheduled
    with pending_lock:
        work = list(pending)
        pending.clear()
        queue_scheduled = False
    for focus, code, timestamp in work:
        current, pid = foreground()
        if focus == current and time.monotonic() - timestamp < .20:
            state = password_field(current, pid)
            if foreground() == (current, pid):
                publish_focus(state)
                if state is not True and time.monotonic() - timestamp < .20:
                    emit("key", code=code)
            else:
                refresh()
        else:
            refresh()
    return False


def capture(reply):
    global last_pointer, last_move, queue_scheduled
    if reply.category != record.FromServer or reply.client_swapped or not reply.data:
        return
    data = reply.data
    while data:
        event, data = rq.EventField(None).parse_binary_value(data, record_display.display, None, None)
        kind = event.type
        if kind == X.KeyPress and not event.state & (X.ControlMask | X.Mod1Mask | X.Mod4Mask):
            code = CODES.get(event.detail - 8)
            if code:
                with pending_lock:
                    pending.append((x_focus(focus_display), code, time.monotonic()))
                    if not queue_scheduled:
                        queue_scheduled = True
                        GLib.idle_add(deliver)
        if kind == X.MotionNotify:
            point = (event.root_x, event.root_y)
            if last_pointer:
                move_delta[0] += point[0]-last_pointer[0]
                move_delta[1] += point[1]-last_pointer[1]
            last_pointer = point
            now = time.monotonic()
            if now - last_move >= .016:
                emit("move", dx=move_delta[0], dy=move_delta[1])
                move_delta[:] = [0, 0]
                last_move = now
        if kind in (X.ButtonPress, X.ButtonRelease):
            if event.detail in (1, 3):
                emit("button", name="left" if event.detail == 1 else "right", active=kind == X.ButtonPress)
            elif event.detail in (4, 5, 6, 7) and kind == X.ButtonPress:
                emit("button", name="wheel", active=True)


def run():
    if not record_display.has_extension("RECORD"):
        return
    listener = None
    if Atspi is not None:
        try:
            Atspi.init()
            Atspi.set_timeout(65, 65)
            listener = Atspi.EventListener.new(on_focus)
            listener.register("object:state-changed:focused")
        except Exception:
            listener = None
    mask = {"core_requests": (0,0), "core_replies": (0,0),
            "ext_requests": (0,0,0,0), "ext_replies": (0,0,0,0),
            "delivered_events": (0,0), "device_events": (X.KeyPress,X.MotionNotify),
            "errors": (0,0), "client_started": False, "client_died": False}
    context = record_display.record_create_context(0, [record.AllClients], [mask])
    loop = GLib.MainLoop()

    def read():
        try:
            record_display.record_enable_context(context, capture)
        finally:
            GLib.idle_add(loop.quit)

    refresh()
    emit("backend", mode="ready")
    threading.Thread(target=read, daemon=True).start()
    GLib.timeout_add(150, poll)
    loop.run()


if __name__ == "__main__":
    run()
