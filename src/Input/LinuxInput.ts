import koffi from "koffi"
import { REL_EVENTS, ABS_EVENTS, UI, EV, UinputEnableActions, KEY_EVENTS, struct_stat, input_event } from "./events.js"
import { Input, InputFlags, InputType, InputValue } from "./Input.js";

const libc = koffi.load('libc.so.6');
const open = libc.func('int open(const char *path, int flags, unsigned int mode)');
const close = libc.func('int close(int fd)');
const ioctl = libc.func('int ioctl(int fd, unsigned long request, ...)');
const getuid = libc.func('uint32_t getuid(void)')
const getegid = libc.func('uint32_t getegid(void)')
const write = libc.func('int write(int fd, const void* buf, uint count)')

export class LinuxInput implements Input {
    #fd: number
    #width: number
    #height: number

    constructor(width: number, height: number) {
        this.#width = width
        this.#height = height
        this.#fd = this.uinputConfig(1 | 2)
    }

    uinputConfig(setup_opt: number): number {
        if (getuid() || getegid())
            console.log("You're advised to run this program as root, or YMMV.")

        const fd = open("/dev/uinput", 1, 0);

        if (fd < 0) {
            console.log("failed to open uinput device");
            return -1;
        }

        if (setup_opt & UinputEnableActions.ENABLE_KEY) {
            if (ioctl(fd, UI.SET_EVBIT, 'int', EV.KEY)) {
                console.log("UI_SET_EVBIT EV_KEY failed\n");
                return -1;
            }

            for (var evt in KEY_EVENTS) {
                if (ioctl(fd, UI.SET_KEYBIT, 'int', KEY_EVENTS[evt])) {
                    console.log("UI_SET_KEYBIT %d failed\n", KEY_EVENTS[evt]);
                    return -1;
                }
            }
        }

        if (setup_opt & UinputEnableActions.ENABLE_REL) {
            if (ioctl(fd, UI.SET_EVBIT, 'int', EV.REL)) {
                console.log("UI_SET_EVBIT EV_REL failed\n");
                return -1;
            }

            for (var evt in REL_EVENTS) {
                if (ioctl(fd, UI.SET_RELBIT, 'int', REL_EVENTS[evt])) {
                    console.log("UI_SET_RELBIT %d failed\n", REL_EVENTS[evt]);
                    return -1;
                }
            }
        }

        if (setup_opt & UinputEnableActions.ENABLE_ABS) {
            if (ioctl(fd, UI.SET_EVBIT, 'int', EV.ABS)) {
                console.log("UI_SET_EVBIT EV_ABS failed\n");
                return -1;
            }

            for (const evt in ABS_EVENTS) {
                if (ioctl(fd, UI.SET_ABSBIT, 'int', ABS_EVENTS[evt])) {
                    console.log("UI_SET_ABSBIT %d failed\n", ABS_EVENTS[evt]);
                    return -1;
                }
            }
        }
        const deviceName = "nodejs virtual keyboard"
        const device = new Uint8Array(80)
        for (let i = 0; i < deviceName.length; i++)
            device[i] = deviceName.charCodeAt(i)
        const BUS_VIRTUAL = 0x06
        const usetup = {
            id: {
                bustype: BUS_VIRTUAL,
                vendor: 0x2333,
                product: 0x6666,
                version: 1
            },
            name: device,
            ff_effects_max: 0
        };

        if (ioctl(fd, UI.DEV_SETUP, 'uinput_setup*', usetup)) {
            console.log("UI_DEV_SETUP ioctl failed");
            return -1
        }

        if (ioctl(fd, UI.DEV_CREATE)) {
            console.log("UI_DEV_CREATE ioctl failed");
            return -1
        }
        return fd
    }

    execCommand(type: InputType, value: InputValue, flags: InputFlags) {
        const uev = {
            time: { tv_sec: 0, tv_usec: 0 },
            type: type,
            code: 0,
            value: value
        }
        switch (type) {
            case InputType.KEYBOARD: break
            case InputType.MOUSE: break
            default: break;
        }
        write(this.#fd, koffi.as(uev, 'input_event*'), koffi.sizeof(input_event));
    }
    
    dispose() {
        close(this.#fd)
    }
}