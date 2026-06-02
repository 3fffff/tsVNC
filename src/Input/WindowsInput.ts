import koffi from 'koffi'
import { Input, InputFlags, InputType, InputValue, toVirtualKeyboard } from './Input.js';

const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
    dx: 'long',
    dy: 'long',
    mouseData: 'uint32_t',
    dwFlags: 'uint32_t',
    time: 'uint32_t',
    dwExtraInfo: 'uintptr_t'
});
const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
    wVk: 'uint16_t',
    wScan: 'uint16_t',
    dwFlags: 'uint32_t',
    time: 'uint32_t',
    dwExtraInfo: 'uintptr_t'
});
const HARDWAREINPUT = koffi.struct('HARDWAREINPUT', {
    uMsg: 'uint32_t',
    wParamL: 'uint16_t',
    wParamH: 'uint16_t'
});

const INPUT = koffi.struct('INPUT', {
    type: 'uint32_t',
    u: koffi.union({
        mi: MOUSEINPUT,
        ki: KEYBDINPUT,
        hi: HARDWAREINPUT
    })
});

export class WindowsInput implements Input {
    #SendInput: any
    #width: number
    #height: number

    constructor(width: number, height: number) {
        this.#width = width
        this.#height = height
        try {
            const user32 = koffi.load('user32.dll');
            this.#SendInput = user32.func('unsigned int __stdcall SendInput(unsigned int cInputs, INPUT *pInputs, int cbSize)');
        } catch (e: any) {
            console.log("error load dll " + e.toString())
        }
    }

    execCommand(type: InputType, value: InputValue, flags: InputFlags) {
        const inputs = []
        switch (type) {
            case InputType.KEYBOARD:
                inputs.push({
                    type: InputType.KEYBOARD, u: { ki: { wVk: toVirtualKeyboard(value.button), wScan: 0, dwFlags: 0, time: 0, dwExtraInfo: 0 } }
                }); break
            case InputType.MOUSE:
                const press = flags == 1 ? MouseEventFlags.LEFTDOWN | MouseEventFlags.LEFTUP : 0
                inputs.push({
                    type: InputType.MOUSE, u: { mi: { dx: value.x * (65536 / this.#width), dy: value.y * (65536 / this.#height), mouseData: 0, dwFlags: MouseEventFlags.ABSOLUTE | MouseEventFlags.MOVE | MouseEventFlags.VIRTUALDESK | press, time: 0, dwExtraInfo: 0 } },
                }); break;
            default: break;
        }
        this.#SendInput(inputs.length, inputs, koffi.sizeof(INPUT));
    }

    dispose(): void {
    }
}

enum MouseEventFlags {
    MOVE = 0x0001,
    LEFTDOWN = 0x0002,
    LEFTUP = 0x0004,
    RIGHTDOWN = 0x0008,
    RIGHTUP = 0x0010,
    MIDDLEDOWN = 0x0020,
    MIDDLEUP = 0x0040,
    XBUTTONDOWN = 0x0080,
    XBUTTONUP = 0x0100,
    WHEEL = 0x0800,
    HWHEEL = 0x1000,
    MOVE_NOCOALESCE = 0x2000,
    VIRTUALDESK = 0x4000,
    ABSOLUTE = 0x8000
}

