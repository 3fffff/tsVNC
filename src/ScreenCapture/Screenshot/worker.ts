import { parentPort } from 'node:worker_threads';
import { nodeEndpoint } from '../Worker/NodeWorkly.js';
import { Screenshot } from "./Screenshot.js";
import { ZrleEncoder } from "./Encodings/ZrleEncoder.js";
import { expose, transfer } from '../Worker/workly.js';
import { HextileEncoder } from "./Encodings/HextileEncoder.js";

let screen: Screenshot | undefined;
const encoding: ZrleEncoder = new ZrleEncoder()
let rect: any
let running = false;
const encodedQueue: Uint8Array[] = [];
const MAX_FRAMES = 5

async function screenInit(osType: string) {
    if (osType == "Windows") {
        const { WindowsScreenshot } = await import('./WindowsScreenshot.js');
        screen = new WindowsScreenshot()
    }
    else if (osType == "Linux") {
        const { LinuxScreenshot } = await import('./LinuxScreenshot.js');
        screen = new LinuxScreenshot()
    }
    rect = screen!.getDesktopRect()
    return rect
}

async function captureScreenshot() {
    if (!screen) return
    running = true
    try {
        while (running) {
            const img = screen.captureDesktop();

            if (encodedQueue.length >= MAX_FRAMES)
                encodedQueue.shift()

            encodedQueue.push(img);
            await new Promise(r => setTimeout(r, 16));
        }
    } finally {
        screen.dispose();
        screen = undefined;
        encodedQueue.length = 0;
    }
}

export async function popAllFrames(): Promise<ArrayBuffer | null> {
    if (encodedQueue.length === 0) return null;

    const frames = encodedQueue.slice();

    let totalPayloadSize = 0;
    for (const frame of frames) {
        totalPayloadSize += frame.byteLength;
    }

    const encodedFrames = []
    let totalSize = 4;
    for (const frame of frames) {
        const hex = await encoding.encode(frame, rect.right - rect.left, rect.bottom - rect.top);
        encodedFrames.push(hex)
        totalSize += hex.byteLength;
    }

    const outputBuffer = new Uint8Array(totalSize);
    const view = new DataView(outputBuffer.buffer);

    // FramebufferUpdate (RFC 6143)
    view.setUint8(0, 0);              // message-type: 0 (FramebufferUpdate)
    view.setUint8(1, 0);              // padding
    view.setUint16(2, frames.length); // number-of-rectangles (big-endian by default DataView)

    let offset = 4
    for (const encoded of encodedFrames) {
        outputBuffer.set(encoded, offset);
        offset += encoded.byteLength;
    }

    return transfer(outputBuffer.buffer);
}

function stopCapture() { running = false; }

if (parentPort) {
    expose({ screenInit, captureScreenshot, popAllFrames, stopCapture }, nodeEndpoint(parentPort));
}