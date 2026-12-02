using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Channels;
using System.Windows.Automation;

internal static class Program
{
    private delegate IntPtr Hook(int code, IntPtr wParam, IntPtr lParam);
    private static readonly Hook KeyboardHook = Keyboard;
    private static readonly Hook MouseHook = Mouse;
    private static readonly object OutputLock = new();
    private static readonly Channel<Signal> Signals = Channel.CreateBounded<Signal>(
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
    private static bool privacy;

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
        return thread != 0 && GetGUIThreadInfo(thread, ref gui) ? new(window, gui.Focus, pid) : default;
    }

    private static bool? IsPrivate(Focus focus)
    {
        if (focus.Window == IntPtr.Zero || focus.Control == IntPtr.Zero || focus.Pid == 0) return null;
        try
        {
            var target = AutomationElement.FocusedElement;
            if (target is null || target.Current.ProcessId != focus.Pid || !target.Current.HasKeyboardFocus) return null;
            if (target.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty, true) is not bool isPassword) return null;
            if (!isPassword)
            {
                var controlType = target.Current.ControlType;
                if (controlType == ControlType.Custom || controlType == ControlType.Window || controlType == ControlType.Pane)
                    return null;
            }
            return focus == Foreground() ? isPassword : null;
        }
        catch (Exception) { return null; }
    }

    private static bool? PublishPrivacy(Focus focus)
    {
        var state = IsPrivate(focus);
        var active = state == true;
        if (privacy != active)
        {
            privacy = active;
            Emit(new { type = "privacy", active });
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
                else if (Pressed.Add(scan) && KeyName(scan) is { } key &&
                         !Pressed.Overlaps([0x1d,0x11d,0x38,0x138,0x15b,0x15c]))
                {
                    var focus = Foreground();
                    if (focus.Control != IntPtr.Zero)
                        Signals.Writer.TryWrite(new("key", key, true, 0, 0, focus, Environment.TickCount64));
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
                        Signals.Writer.TryWrite(new("move", "", true, dx, dy, default, now));
                        dx = dy = 0;
                        lastMove = now;
                    }
                }
                else if (value is 0x201 or 0x202 or 0x204 or 0x205 or 0x20a or 0x20e)
                {
                    var button = value is 0x201 or 0x202 ? "left" : value is 0x204 or 0x205 ? "right" : "wheel";
                    Signals.Writer.TryWrite(new("button", button, value is not (0x202 or 0x205), 0, 0, default, now));
                }
            }
        }
        return Next(IntPtr.Zero, code, message, data);
    }

    private static void Work()
    {
        Emit(new { type = "backend", mode = "ready" });
        long lastPrivacy = 0;
        while (true)
        {
            var now = Environment.TickCount64;
            if (now - lastPrivacy >= 125)
            {
                PublishPrivacy(Foreground());
                lastPrivacy = now;
            }
            if (!Signals.Reader.TryRead(out var signal))
            {
                Thread.Sleep(8);
                continue;
            }
            if (signal.Type == "key")
            {
                if (now - signal.At < 140 && signal.Focus == Foreground() && PublishPrivacy(signal.Focus) == false &&
                    Environment.TickCount64 - signal.At < 140)
                    Emit(new { type = "key", code = signal.Name });
            }
            else if (signal.Type == "move") Emit(new { type = "move", dx = signal.X, dy = signal.Y });
            else Emit(new { type = "button", name = signal.Name, active = signal.Active });
        }
    }

    private static int Main()
    {
        var module = GetModuleHandle(IntPtr.Zero);
        var keyboard = SetHook(13, KeyboardHook, module, 0);
        var mouse = SetHook(14, MouseHook, module, 0);
        if (keyboard == IntPtr.Zero || mouse == IntPtr.Zero)
        {
            if (keyboard != IntPtr.Zero) Unhook(keyboard);
            if (mouse != IntPtr.Zero) Unhook(mouse);
            Emit(new { type = "backend", mode = "denied" });
            return 1;
        }
        new Thread(Work) { IsBackground = true }.Start();
        while (GetMessage(out var message, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref message);
        Unhook(keyboard);
        Unhook(mouse);
        return 0;
    }
}
