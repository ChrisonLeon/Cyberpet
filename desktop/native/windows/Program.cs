using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using System.Windows.Automation;

internal static class Program
{
    private delegate IntPtr Hook(int code, IntPtr wParam, IntPtr lParam);
    private static readonly Hook KeyboardHook = Keyboard;
    private static readonly Hook MouseHook = Mouse;
    private static readonly object OutputLock = new();
    private static readonly Channel<Signal> Keys = Channel.CreateBounded<Signal>(
        new BoundedChannelOptions(48) { SingleReader = true, SingleWriter = true, FullMode = BoundedChannelFullMode.DropOldest });
    private static readonly Channel<Signal> Pointer = Channel.CreateBounded<Signal>(
        new BoundedChannelOptions(48) { SingleReader = true, SingleWriter = true, FullMode = BoundedChannelFullMode.DropOldest });
    private static readonly HashSet<uint> Pressed = [];
    private static readonly Dictionary<uint, string> OtherKeys = new()
    {
        [0x01]="Escape",[0x0c]="Minus",[0x0d]="Equal",[0x0e]="Backspace",[0x0f]="Tab",
        [0x1a]="BracketLeft",[0x1b]="BracketRight",[0x1c]="Enter",[0x1d]="ControlLeft",
        [0x27]="Semicolon",[0x28]="Quote",[0x29]="Backquote",[0x2a]="ShiftLeft",[0x2b]="Backslash",
        [0x33]="Comma",[0x34]="Period",[0x35]="Slash",[0x36]="ShiftRight",[0x38]="AltLeft",
        [0x39]="Space",[0x3a]="CapsLock",[0x47]="Numpad7",[0x48]="Numpad8",[0x49]="Numpad9",
        [0x4a]="NumpadSubtract",[0x4b]="Numpad4",[0x4c]="Numpad5",[0x4d]="Numpad6",[0x4e]="NumpadAdd",
        [0x4f]="Numpad1",[0x50]="Numpad2",[0x51]="Numpad3",[0x52]="Numpad0",[0x53]="NumpadDecimal",
        [0x37]="NumpadMultiply",[0x56]="IntlBackslash",[0x57]="F11",[0x58]="F12",
        [0x11c]="NumpadEnter",[0x11d]="ControlRight",[0x135]="NumpadDivide",[0x138]="AltRight",
        [0x148]="ArrowUp",[0x14b]="ArrowLeft",[0x14d]="ArrowRight",[0x150]="ArrowDown",
        [0x147]="Home",[0x149]="PageUp",[0x14f]="End",[0x151]="PageDown",
        [0x152]="Insert",[0x153]="Delete",[0x15b]="MetaLeft",[0x15c]="MetaRight",[0x15d]="ContextMenu",
        [0x45]="NumLock",[0x145]="NumLock",[0x46]="ScrollLock",[0x137]="PrintScreen"
    };
    private static Point? lastPoint;
    private static long lastMove;
    private static int dx, dy;
    private static uint ownerPid;
    private static int keyboardSeen, mouseSeen, keyboardFeedback;
    private static FocusState? lastFocus;
    private static (Focus Target, long At)? knownPassword;
    private static (Focus Target, Task<FocusState> Result)? pendingFocus;

    private enum FocusState { Local, Unknown, Clear, Protected }
    private enum KeyboardFeedback { None, Exact, Protected }
    private readonly record struct Signal(string Type, string Name, bool Active, int X, int Y, Focus Focus, long At);
    private readonly record struct Focus(IntPtr Window, IntPtr Control, uint Pid);
    [StructLayout(LayoutKind.Sequential)] private record struct Point(int X, int Y);
    [StructLayout(LayoutKind.Sequential)] private struct GuiThread
    {
        public uint Size, Flags;
        public IntPtr Active, Focus, Capture, MenuOwner, MoveSize, Caret;
        public int Left, Top, Right, Bottom;
    }
    [StructLayout(LayoutKind.Sequential)] private struct KeyEvent
    {
        public uint VirtualKey, Scan, Flags, Time;
        public UIntPtr Extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct MouseEvent
    {
        public Point Position;
        public uint Data, Flags, Time;
        public UIntPtr Extra;
    }
    [StructLayout(LayoutKind.Sequential)] private struct Message
    {
        public IntPtr Hwnd;
        public uint Id;
        public UIntPtr WParam;
        public IntPtr LParam;
        public uint Time;
        public Point Position;
        public uint Private;
    }

    [DllImport("user32", SetLastError=true, EntryPoint="SetWindowsHookExW")]
    private static extern IntPtr SetHook(int kind, Hook callback, IntPtr module, uint thread);
    [DllImport("user32", EntryPoint="UnhookWindowsHookEx")]
    private static extern bool Unhook(IntPtr handle);
    [DllImport("user32", EntryPoint="CallNextHookEx")]
    private static extern IntPtr Next(IntPtr handle, int code, IntPtr w, IntPtr l);
    [DllImport("user32", EntryPoint="GetMessageW")]
    private static extern int GetMessage(out Message msg, IntPtr window, uint low, uint high);
    [DllImport("user32", EntryPoint="DispatchMessageW")]
    private static extern IntPtr DispatchMessage(ref Message msg);
    [DllImport("user32")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32")]
    private static extern bool GetGUIThreadInfo(uint thread, ref GuiThread info);
    [DllImport("user32", CharSet=CharSet.Unicode, ExactSpelling=true, EntryPoint="GetClassNameW")]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32", SetLastError=true, EntryPoint="GetWindowLongW")]
    private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("kernel32", EntryPoint="GetModuleHandleW")]
    private static extern IntPtr GetModuleHandle(IntPtr name);

    private static void Emit(object item)
    {
        lock (OutputLock) Console.WriteLine(JsonSerializer.Serialize(item));
    }

    private static Focus Foreground()
    {
        var window = GetForegroundWindow();
        if (window == IntPtr.Zero) return default;
        var thread = GetWindowThreadProcessId(window, out var pid);
        var gui = new GuiThread { Size = (uint)Marshal.SizeOf<GuiThread>() };
        return new(window,thread != 0 && GetGUIThreadInfo(thread, ref gui) ? gui.Focus : IntPtr.Zero,pid);
    }

    private static bool? StandardEditPassword(Focus focus)
    {
        if (focus.Control == IntPtr.Zero) return null;
        GetWindowThreadProcessId(focus.Control, out var pid);
        if (pid != focus.Pid) return null;
        var name = new StringBuilder(32);
        if (GetClassName(focus.Control, name, name.Capacity) == 0 ||
            !name.ToString().Equals("Edit", StringComparison.OrdinalIgnoreCase)) return null;
        var style = GetWindowLong(focus.Control, -16); // GWL_STYLE
        if (style == 0 && Marshal.GetLastPInvokeError() != 0) return null;
        return (style & 0x20) != 0; // ES_PASSWORD
    }

    private static FocusState ReadFocus(Focus focus)
    {
        if (focus.Window == IntPtr.Zero || focus.Pid == 0) return FocusState.Unknown;
        if (focus.Pid == ownerPid) return FocusState.Local;
        bool? password;
        try
        {
            password = StandardEditPassword(focus);
            if (password is null)
            {
                // Get the focused element and its metadata together to avoid multiple cross-process round trips.
                var request = new CacheRequest { AutomationElementMode = AutomationElementMode.None };
                request.Add(AutomationElement.ProcessIdProperty);
                request.Add(AutomationElement.HasKeyboardFocusProperty);
                request.Add(AutomationElement.IsPasswordProperty);
                using (request.Activate())
                {
                    var target = AutomationElement.FocusedElement;
                    if (target is not null && target.Cached.ProcessId == focus.Pid && target.Cached.HasKeyboardFocus &&
                        target.GetCachedPropertyValue(AutomationElement.IsPasswordProperty, true) is bool isPassword)
                        password = isPassword;
                }
            }
        }
        catch (Exception) { return FocusState.Unknown; }
        if (focus != Foreground()) return FocusState.Unknown;
        return password switch { true => FocusState.Protected, false => FocusState.Clear, _ => FocusState.Unknown };
    }

    private static FocusState FocusWithinBudget(Focus focus)
    {
        if (knownPassword is { } password &&
            (password.Target != focus || Environment.TickCount64 - password.At >= 200)) knownPassword = null;
        if (focus.Pid == ownerPid && ownerPid != 0) return FocusState.Local;
        if (focus.Window == IntPtr.Zero || focus.Pid == 0) return FocusState.Unknown;
        if (pendingFocus is { } pending)
        {
            if (!pending.Result.IsCompleted)
                return knownPassword is not null ? FocusState.Protected : FocusState.Unknown;
            // Keep a recently confirmed password while another check is pending.
            if (pending.Target == focus && pending.Result.IsCompletedSuccessfully && pending.Result.Result == FocusState.Protected)
                knownPassword = (focus,Environment.TickCount64);
        }
        var query = Task.Run(() => ReadFocus(focus));
        pendingFocus = (focus, query);
        if (Task.WaitAny([query], 60) == 0)
        {
            pendingFocus = null;
            var state = query.IsCompletedSuccessfully ? query.Result : FocusState.Unknown;
            knownPassword = state == FocusState.Protected ? (focus,Environment.TickCount64) : null;
            return state;
        }
        return knownPassword is not null ? FocusState.Protected : FocusState.Unknown;
    }

    private static FocusState PublishFocus(Focus focus)
    {
        var state = FocusWithinBudget(focus);
        if (state != lastFocus)
        {
            lastFocus = state;
            var reason = state switch
            {
                FocusState.Local => "local",
                FocusState.Protected => "protectedField",
                FocusState.Clear => "clear",
                _ => "focusUnknown"
            };
            Emit(new { type = "privacy", active = state == FocusState.Protected, reason });
        }
        return state;
    }

    private static string? KeyName(uint scan)
    {
        if (scan is >= 0x02 and <= 0x0b) return "Digit" + "1234567890"[(int)scan - 2];
        if (scan is >= 0x10 and <= 0x19) return "Key" + "QWERTYUIOP"[(int)scan - 0x10];
        if (scan is >= 0x1e and <= 0x26) return "Key" + "ASDFGHJKL"[(int)scan - 0x1e];
        if (scan is >= 0x2c and <= 0x32) return "Key" + "ZXCVBNM"[(int)scan - 0x2c];
        if (scan is >= 0x3b and <= 0x44) return "F" + (scan - 0x3a);
        return OtherKeys.GetValueOrDefault(scan);
    }

    private static IntPtr Keyboard(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0)
        {
            var entry = Marshal.PtrToStructure<KeyEvent>(data);
            var scan = entry.Scan | ((entry.Flags & 1) != 0 ? 0x100u : 0u);
            if ((entry.Flags & 0x10) == 0)
            {
                if ((entry.Flags & 0x80) != 0) Pressed.Remove(scan);
                else
                {
                    var firstPress = Pressed.Add(scan);
                    var focus = Foreground();
                    if (focus.Pid == 0 || focus.Pid != ownerPid)
                    {
                        Interlocked.Exchange(ref keyboardSeen, 1);
                        if (focus.Window != IntPtr.Zero && firstPress && KeyName(scan) is { } key &&
                            !Pressed.Overlaps([0x1d,0x11d,0x38,0x138,0x15b,0x15c]))
                            Keys.Writer.TryWrite(new("key", key, true, 0, 0, focus, Environment.TickCount64));
                    }
                }
            }
        }
        return Next(IntPtr.Zero, code, message, data);
    }

    private static IntPtr Mouse(int code, IntPtr message, IntPtr data)
    {
        if (code >= 0)
        {
            var entry = Marshal.PtrToStructure<MouseEvent>(data);
            if ((entry.Flags & 1) == 0)
            {
                Interlocked.Exchange(ref mouseSeen, 1);
                var value = message.ToInt32();
                var now = Environment.TickCount64;
                if (value == 0x200)
                {
                    if (lastPoint is { } previous)
                    {
                        dx += entry.Position.X - previous.X;
                        dy += entry.Position.Y - previous.Y;
                    }
                    lastPoint = entry.Position;
                    if (now - lastMove >= 16)
                    {
                        Pointer.Writer.TryWrite(new("move", "", true, dx, dy, default, now));
                        dx = dy = 0;
                        lastMove = now;
                    }
                }
                else if (value is 0x201 or 0x202 or 0x204 or 0x205 or 0x20a or 0x20e)
                {
                    var button = value is 0x201 or 0x202 ? "left" : value is 0x204 or 0x205 ? "right" : "wheel";
                    Pointer.Writer.TryWrite(new("button", button, value is not (0x202 or 0x205), 0, 0, default, now));
                }
            }
        }
        return Next(IntPtr.Zero, code, message, data);
    }

    private static void WorkKeys()
    {
        long lastPrivacy = 0;
        while (true)
        {
            var now = Environment.TickCount64;
            if (Keys.Reader.TryRead(out var signal))
            {
                if (now - signal.At < 250 && signal.Focus == Foreground())
                {
                    var state = PublishFocus(signal.Focus);
                    lastPrivacy = Environment.TickCount64;
                    if (lastPrivacy - signal.At < 250 && signal.Focus.Pid != 0 && signal.Focus == Foreground())
                    {
                        if (state is FocusState.Clear or FocusState.Unknown)
                        {
                            Emit(new { type = "key", code = signal.Name });
                            Interlocked.Exchange(ref keyboardFeedback, (int)KeyboardFeedback.Exact);
                        }
                        else if (state == FocusState.Protected)
                            Interlocked.Exchange(ref keyboardFeedback, (int)KeyboardFeedback.Protected);
                    }
                }
                continue;
            }
            if (now - lastPrivacy >= 125)
            {
                PublishFocus(Foreground());
                lastPrivacy = Environment.TickCount64;
            }
            Thread.Sleep(8);
        }
    }

    private static void WorkPointer()
    {
        var previous = (Keyboard: 0, Mouse: 0, Feedback: 0);
        while (true)
        {
            var observed = (Keyboard: Volatile.Read(ref keyboardSeen), Mouse: Volatile.Read(ref mouseSeen),
                Feedback: Volatile.Read(ref keyboardFeedback));
            if (observed != previous)
            {
                previous = observed;
                var feedback = (KeyboardFeedback)observed.Feedback switch
                {
                    KeyboardFeedback.Exact => "exact",
                    KeyboardFeedback.Protected => "protected",
                    _ => ""
                };
                Emit(new { type = "inputActivity", keyboard = observed.Keyboard != 0, mouse = observed.Mouse != 0, feedback });
            }
            if (!Pointer.Reader.TryRead(out var signal))
            {
                Thread.Sleep(8);
                continue;
            }
            if (signal.Type == "move") Emit(new { type = "move", dx = signal.X, dy = signal.Y });
            else Emit(new { type = "button", name = signal.Name, active = signal.Active });
        }
    }

    private static int Main(string[] args)
    {
        if (args.Length == 1) uint.TryParse(args[0], out ownerPid);
        var module = GetModuleHandle(IntPtr.Zero);
        var keyboard = SetHook(13, KeyboardHook, module, 0);
        var keyboardError = keyboard == IntPtr.Zero ? Marshal.GetLastPInvokeError() : 0;
        var mouse = SetHook(14, MouseHook, module, 0);
        var mouseError = mouse == IntPtr.Zero ? Marshal.GetLastPInvokeError() : 0;
        Emit(new { type = "backend", mode = keyboard != IntPtr.Zero ? "ready" : mouse != IntPtr.Zero ? "mouse" : "denied",
            keyboard = keyboard != IntPtr.Zero, mouse = mouse != IntPtr.Zero, keyboardError, mouseError });
        if (keyboard == IntPtr.Zero && mouse == IntPtr.Zero) return 1;
        if (keyboard != IntPtr.Zero) new Thread(WorkKeys) { IsBackground = true }.Start();
        new Thread(WorkPointer) { IsBackground = true }.Start();
        while (GetMessage(out var message, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref message);
        if (keyboard != IntPtr.Zero) Unhook(keyboard);
        if (mouse != IntPtr.Zero) Unhook(mouse);
        return 0;
    }
}
