
export type InputValue = {
    button: number,
    x: number,
    y: number

}

export enum InputType {
    MOUSE = 0,
    KEYBOARD = 1,
    HARDWARE = 2
}

export enum InputFlags {
    NOTHING = 0,
    MOUSE_LEFT_CLICK = 1,
    MOUSE_RIGHT_CLICK = 2,
    BUTTON_PRESS = 3,
}

export interface Input {
    execCommand(type: InputType, value: InputValue, flags: InputFlags): void;
    dispose(): void
}

enum keyboardAliases {

    DeadGrave = 0xFE50,
    DeadAcute = 0xFE51,
    DeadCircumflex = 0xFE52,
    DeadTilde = 0xFE53,

    BackSpace = 0xFF08,
    Tab = 0xFF09,
    Linefeed = 0xFF0A,
    Clear = 0xFF0B,
    Return = 0xFF0D,
    Pause = 0xFF13,
    ScrollLock = 0xFF14,
    SysReq = 0xFF15,
    Escape = 0xFF1B,

    Delete = 0xFFFF,

    Home = 0xFF50,
    Left = 0xFF51,
    Up = 0xFF52,
    Right = 0xFF53,
    Down = 0xFF54,
    PageUp = 0xFF55,
    PageDown = 0xFF56,
    End = 0xFF57,
    Begin = 0xFF58,

    Select = 0xFF60,
    Pr = 0xFF61,
    Execute = 0xFF62,
    Insert = 0xFF63,

    Cancel = 0xFF69,
    Help = 0xFF6A,
    Break = 0xFF6B,
    NumLock = 0xFF6F,

    KpSpace = 0xFF80,
    KpTab = 0xFF89,
    KpEnter = 0xFF8D,

    KpHome = 0xFF95,
    KpLeft = 0xFF96,
    KpUp = 0xFF97,
    KpRight = 0xFF98,
    KpDown = 0xFF99,
    KpPrior = 0xFF9A,
    KpPageUp = 0xFF9A,
    KpNext = 0xFF9B,
    KpPageDown = 0xFF9B,
    KpEnd = 0xFF9C,
    KpBegin = 0xFF9D,
    KpInsert = 0xFF9E,
    KpDelete = 0xFF9F,
    KpEqual = 0xFFBD,
    KpMultiply = 0xFFAA,
    KpAdd = 0xFFAB,
    KpSeparator = 0xFFAC,
    KpSubtract = 0xFFAD,
    KpDecimal = 0xFFAE,
    KpDivide = 0xFFAF,

    KpF1 = 0xFF91,
    KpF2 = 0xFF92,
    KpF3 = 0xFF93,
    KpF4 = 0xFF94,

    Kp0 = 0xFFB0,
    Kp1 = 0xFFB1,
    Kp2 = 0xFFB2,
    Kp3 = 0xFFB3,
    Kp4 = 0xFFB4,
    Kp5 = 0xFFB5,
    Kp6 = 0xFFB6,
    Kp7 = 0xFFB7,
    Kp8 = 0xFFB8,
    Kp9 = 0xFFB9,

    F1 = 0xFFBE,
    F2 = 0xFFBF,
    F3 = 0xFFC0,
    F4 = 0xFFC1,
    F5 = 0xFFC2,
    F6 = 0xFFC3,
    F7 = 0xFFC4,
    F8 = 0xFFC5,
    F9 = 0xFFC6,
    F10 = 0xFFC7,
    F11 = 0xFFC8,
    F12 = 0xFFC9,
    F13 = 0xFFCA,
    F14 = 0xFFCB,
    F15 = 0xFFCC,
    F16 = 0xFFCD,
    F17 = 0xFFCE,
    F18 = 0xFFCF,
    F19 = 0xFFD0,
    F20 = 0xFFD1,
    F21 = 0xFFD2,
    F22 = 0xFFD3,
    F23 = 0xFFD4,
    F24 = 0xFFD5,

    ShiftL = 0xFFE1,
    ShiftR = 0xFFE2,
    ControlL = 0xFFE3,
    ControlR = 0xFFE4,
    CapsLock = 0xFFE5,
    ShiftLock = 0xFFE6,
    MetaL = 0xFFE7,
    MetaR = 0xFFE8,
    AltL = 0xFFE9,
    AltR = 0xFFEA,
}

enum _KeyEvent {
    BACK = 0x08,
    TAB = 0x09,

    /*
     * 0x0A - 0x0B : reserved
     */

    CLEAR = 0x0C,
    RETURN = 0x0D,

    SHIFT = 0x10,
    CONTROL = 0x11,
    MENU = 0x12,
    PAUSE = 0x13,
    CAPITAL = 0x14,

    KANA = 0x15,
    HANGEUL = 0x15,   /* old name - should be here for compatibility */
    HANGUL = 0x15,
    JUNJA = 0x17,
    readonly = 0x18,
    HANJA = 0x19,
    KANJI = 0x19,

    ESCAPE = 0x1B,

    CONVERT = 0x1C,
    NONCONVERT = 0x1D,
    ACCEPT = 0x1E,
    MODECHANGE = 0x1F,

    SPACE = 0x20,
    PRIOR = 0x21,
    NEXT = 0x22,
    END = 0x23,
    HOME = 0x24,
    LEFT = 0x25,
    UP = 0x26,
    RIGHT = 0x27,
    DOWN = 0x28,
    SELECT = 0x29,
    PRINT = 0x2A,
    EXECUTE = 0x2B,
    SNAPSHOT = 0x2C,
    INSERT = 0x2D,
    DELETE = 0x2E,
    HELP = 0x2F,

    /*
     * 0 - 9 are the same as ASCII '0' - '9' (0x30 - 0x39)
     * 0x40 : unassigned
     * A - Z are the same as ASCII 'A' - 'Z' (0x41 - 0x5A)
     */

    LWIN = 0x5B,
    RWIN = 0x5C,
    APPS = 0x5D,

    /*
     * 0x5E : reserved
     */

    SLEEP = 0x5F,

    NUMPAD0 = 0x60,
    NUMPAD1 = 0x61,
    NUMPAD2 = 0x62,
    NUMPAD3 = 0x63,
    NUMPAD4 = 0x64,
    NUMPAD5 = 0x65,
    NUMPAD6 = 0x66,
    NUMPAD7 = 0x67,
    NUMPAD8 = 0x68,
    NUMPAD9 = 0x69,
    MULTIPLY = 0x6A,
    ADD = 0x6B,
    SEPARATOR = 0x6C,
    SUBTRACT = 0x6D,
    DECIMAL = 0x6E,
    DIVIDE = 0x6F,
    F1 = 0x70,
    F2 = 0x71,
    F3 = 0x72,
    F4 = 0x73,
    F5 = 0x74,
    F6 = 0x75,
    F7 = 0x76,
    F8 = 0x77,
    F9 = 0x78,
    F10 = 0x79,
    F11 = 0x7A,
    F12 = 0x7B,
    F13 = 0x7C,
    F14 = 0x7D,
    F15 = 0x7E,
    F16 = 0x7F,
    F17 = 0x80,
    F18 = 0x81,
    F19 = 0x82,
    F20 = 0x83,
    F21 = 0x84,
    F22 = 0x85,
    F23 = 0x86,
    F24 = 0x87,

    /*
     * 0x88 - 0x8F : unassigned
     */

    NUMLOCK = 0x90,
    SCROLL = 0x91,

    /*
     * NEC PC-9800 kbd definitions
     */
    OEM_NEC_EQUAL = 0x92,    // '=' key on numpad

    /*
     * Fujitsu/OASYS kbd definitions
     */
    OEM_FJ_JISHO = 0x92,    // 'Dictionary' key
    OEM_FJ_MASSHOU = 0x93,    // 'Unregister word' key
    OEM_FJ_TOUROKU = 0x94,    // 'Register word' key
    OEM_FJ_LOYA = 0x95,    // 'Left OYAYUBI' key
    OEM_FJ_ROYA = 0x96,    // 'Right OYAYUBI' key
    /*
     * 0xB8 - 0xB9 : reserved
     */

    OEM_1 = 0xBA,   // ';:' for US
    OEM_PLUS = 0xBB,   // '+' any country
    OEM_COMMA = 0xBC,   // ',' any country
    OEM_MINUS = 0xBD,   // '-' any country
    OEM_PERIOD = 0xBE,   // '.' any country
    OEM_2 = 0xBF,   // '/?' for US
    OEM_3 = 0xC0,   // '`~' for US

    /*
     * 0xC1 - 0xD7 : reserved
     */

    /*
     * 0xD8 - 0xDA : unassigned
     */

    OEM_4 = 0xDB,  //  '[{' for US
    OEM_5 = 0xDC,  //  '\|' for US
    OEM_6 = 0xDD,  //  ']}' for US
    OEM_7 = 0xDE,  //  ''"' for US
    OEM_8 = 0xDF,
    OEM_CLEAR = 0xFE,
    /*
     * 0xE0 : reserved
     */

    /*
     * Various extended or enhanced keyboards
     */
    OEM_AX = 0xE1,  //  'AX' key on Japanese AX kbd
    OEM_102 = 0xE2,  //  "<>" or "\|" on RT 102-key kbd.

    /*
     * 0x97 - 0x9F : unassigned
     */

    /*
     * L* & R* - left and right Alt, Ctrl and Shift virtual keys.
     * Used only as parameters to GetAsyncKeyState and GetKeyState.
     * No other API or message will distinguish left and right keys in this way.
     */
    LSHIFT = 0xA0,
    RSHIFT = 0xA1,
    LCONTROL = 0xA2,
    RCONTROL = 0xA3,
    LMENU = 0xA4,
    RMENU = 0xA5,

    BROWSER_BACK = 0xA6,
    BROWSER_FORWARD = 0xA7,
    BROWSER_REFRESH = 0xA8,
    BROWSER_STOP = 0xA9,
    BROWSER_SEARCH = 0xAA,
    BROWSER_FAVORITES = 0xAB,
    BROWSER_HOME = 0xAC,

    VOLUME_MUTE = 0xAD,
    VOLUME_DOWN = 0xAE,
    VOLUME_UP = 0xAF,
    MEDIA_NEXT_TRACK = 0xB0,
    MEDIA_PREV_TRACK = 0xB1,
    MEDIA_STOP = 0xB2,
    MEDIA_PLAY_PAUSE = 0xB3,
    LAUNCH_MAIL = 0xB4,
    LAUNCH_MEDIA_SELECT = 0xB5,
    LAUNCH_APP1 = 0xB6,
    LAUNCH_APP2 = 0xB7,

    /*
     * 0 - 9 are the same as ASCII '0' - '9' (0x30 - 0x39)
     * 0x40 : unassigned
     * A - Z are the same as ASCII 'A' - 'Z' (0x41 - 0x5A)
     */
    ZERO = 0x30,
    ONE = 0x31,
    TWO = 0x32,
    THREE = 0x33,
    FOUR = 0x34,
    FIVE = 0x35,
    SIX = 0x36,
    SEVEN = 0x37,
    EIGHT = 0x38,
    NINE = 0x39,

    A = 65,
    B = 66,
    C = 67,
    D = 68,
    E = 69,
    F = 70,
    G = 71,
    H = 72,
    I = 73,
    J = 74,
    K = 75,
    L = 76,
    M = 77,
    N = 78,
    O = 79,
    P = 80,
    Q = 81,
    R = 82,
    S = 83,
    T = 84,
    U = 85,
    V = 86,
    W = 87,
    X = 88,
    Y = 89,
    Z = 90
}

export function toVirtualKeyboard(keysym: keyboardAliases) {
    switch (keysym) {
        case keyboardAliases.BackSpace: return _KeyEvent.BACK;
        case keyboardAliases.Tab: return _KeyEvent.TAB;

        case keyboardAliases.Clear: return _KeyEvent.CLEAR;
        case keyboardAliases.Return: return _KeyEvent.RETURN;
        case keyboardAliases.Pause: return _KeyEvent.PAUSE;
        case keyboardAliases.ScrollLock: return _KeyEvent.SCROLL;

        case keyboardAliases.Escape: return _KeyEvent.ESCAPE;

        case keyboardAliases.Delete: return _KeyEvent.DELETE;

        case keyboardAliases.Home: return _KeyEvent.HOME;
        case keyboardAliases.Left: return _KeyEvent.LEFT;
        case keyboardAliases.Up: return _KeyEvent.UP;
        case keyboardAliases.Right: return _KeyEvent.RIGHT;
        case keyboardAliases.Down: return _KeyEvent.DOWN;
        case keyboardAliases.PageUp: return _KeyEvent.PRIOR;
        case keyboardAliases.PageDown: return _KeyEvent.NEXT;
        case keyboardAliases.End: return _KeyEvent.END;
        case keyboardAliases.Pr: return _KeyEvent.SNAPSHOT;

        case keyboardAliases.Insert: return _KeyEvent.INSERT;

        case keyboardAliases.Help: return _KeyEvent.HELP;

        case keyboardAliases.NumLock: return _KeyEvent.NUMLOCK;

        case keyboardAliases.KpSpace: return _KeyEvent.SPACE;
        case keyboardAliases.KpTab: return _KeyEvent.TAB;
        case keyboardAliases.KpEnter: return _KeyEvent.RETURN;

        case keyboardAliases.KpHome: return _KeyEvent.HOME;
        case keyboardAliases.KpLeft: return _KeyEvent.LEFT;
        case keyboardAliases.KpUp: return _KeyEvent.UP;
        case keyboardAliases.KpRight: return _KeyEvent.RIGHT;
        case keyboardAliases.KpDown: return _KeyEvent.DOWN;
        case keyboardAliases.KpPageUp: return _KeyEvent.PRIOR; // = KpPrior
        case keyboardAliases.KpPageDown: return _KeyEvent.NEXT; // = KpNext
        case keyboardAliases.KpEnd: return _KeyEvent.END;

        case keyboardAliases.KpInsert: return _KeyEvent.INSERT;
        case keyboardAliases.KpDelete: return _KeyEvent.DELETE;

        case keyboardAliases.KpMultiply: return _KeyEvent.MULTIPLY;
        case keyboardAliases.KpAdd: return _KeyEvent.ADD;
        case keyboardAliases.KpSeparator: return _KeyEvent.SEPARATOR; // Sun should spellcheck...
        case keyboardAliases.KpSubtract: return _KeyEvent.SUBTRACT;
        case keyboardAliases.KpDecimal: return _KeyEvent.DECIMAL;
        case keyboardAliases.KpDivide: return _KeyEvent.DIVIDE;

        case keyboardAliases.KpF1: return _KeyEvent.F1;
        case keyboardAliases.KpF2: return _KeyEvent.F2;
        case keyboardAliases.KpF3: return _KeyEvent.F3;
        case keyboardAliases.KpF4: return _KeyEvent.F4;

        case keyboardAliases.Kp0: return _KeyEvent.NUMPAD0;
        case keyboardAliases.Kp1: return _KeyEvent.NUMPAD1;
        case keyboardAliases.Kp2: return _KeyEvent.NUMPAD2;
        case keyboardAliases.Kp3: return _KeyEvent.NUMPAD3;
        case keyboardAliases.Kp4: return _KeyEvent.NUMPAD4;
        case keyboardAliases.Kp5: return _KeyEvent.NUMPAD5;
        case keyboardAliases.Kp6: return _KeyEvent.NUMPAD6;
        case keyboardAliases.Kp7: return _KeyEvent.NUMPAD7;
        case keyboardAliases.Kp8: return _KeyEvent.NUMPAD8;
        case keyboardAliases.Kp9: return _KeyEvent.NUMPAD9;

        case keyboardAliases.F1: return _KeyEvent.F1;
        case keyboardAliases.F2: return _KeyEvent.F2;
        case keyboardAliases.F3: return _KeyEvent.F3;
        case keyboardAliases.F4: return _KeyEvent.F4;
        case keyboardAliases.F5: return _KeyEvent.F5;
        case keyboardAliases.F6: return _KeyEvent.F6;
        case keyboardAliases.F7: return _KeyEvent.F7;
        case keyboardAliases.F8: return _KeyEvent.F8;
        case keyboardAliases.F9: return _KeyEvent.F9;
        case keyboardAliases.F10: return _KeyEvent.F10;
        case keyboardAliases.F11: return _KeyEvent.F11;
        case keyboardAliases.F12: return _KeyEvent.F12;
        case keyboardAliases.F13: return _KeyEvent.F12;
        case keyboardAliases.F14: return _KeyEvent.F12;
        case keyboardAliases.F15: return _KeyEvent.F12;
        case keyboardAliases.F16: return _KeyEvent.F12;
        case keyboardAliases.F17: return _KeyEvent.F12;
        case keyboardAliases.F18: return _KeyEvent.F12;
        case keyboardAliases.F19: return _KeyEvent.F12;
        case keyboardAliases.F20: return _KeyEvent.F12;
        case keyboardAliases.F21: return _KeyEvent.F12;
        case keyboardAliases.F22: return _KeyEvent.F12;
        case keyboardAliases.F23: return _KeyEvent.F12;
        case keyboardAliases.F24: return _KeyEvent.F12;

        case keyboardAliases.CapsLock: return _KeyEvent.CAPITAL;
        default: return 0;
    }
}