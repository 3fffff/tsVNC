import koffi from "koffi";
import { Screenshot } from "./Screenshot.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const lib = koffi.load(path.join(__dirname, "liblinuxscreen.so"));

const RECT = koffi.struct('RECT', {
    left: 'int32_t',
    top: 'int32_t',
    right: 'int32_t',
    bottom: 'int32_t'
});

const init_capture = lib.func('int init_capture(_Out_ RECT* rect)');
const capture_frame = lib.func('int capture_frame(_Out_ uint8_t* buffer, int buffer_size)');
const cleanup_capture = lib.func('void cleanup_capture()');

export class LinuxScreenshot implements Screenshot {
    #windowRect: any;
    #width: number;
    #height: number;
    #outputBuffer: Uint8Array;

    constructor() {
        this.#windowRect = {};
        const status = init_capture(this.#windowRect);
        if (status !== 0) {
            throw new Error(`Failed to initialize Linux capture: ${status}`);
        }

        this.#width = this.#windowRect.right - this.#windowRect.left;
        this.#height = this.#windowRect.bottom - this.#windowRect.top;
        
        // BGRA format
        this.#outputBuffer = new Uint8Array(this.#width * this.#height * 4);
    }

    captureDesktop(): Uint8Array {
        capture_frame(this.#outputBuffer, this.#outputBuffer.byteLength);
        return this.#outputBuffer.slice();
    }

    getDesktopRect(): any {
        return this.#windowRect;
    }

    dispose(): void {
        cleanup_capture();
        this.#outputBuffer = null as any;
    }
}
