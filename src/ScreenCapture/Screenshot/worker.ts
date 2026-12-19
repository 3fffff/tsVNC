import { parentPort } from 'node:worker_threads';
import { nodeEndpoint } from '../Worker/NodeWorkly.js';
import { Screenshot } from "./Screenshot.js";
import { WindowsScreenshot } from "./WindowsScreenshot.js";
import { ZrleEncoder } from "./Encodings/ZrleEncoder.js";
import { expose, transfer } from '../Worker/workly.js';
import { HextileEncoder } from "./Encodings/HextileEncoder.js";

let screen: Screenshot | undefined;
const encoding: HextileEncoder = new HextileEncoder()
let rect: any
let running = false;
const encodedQueue: Uint8Array[] = [];

function screenInit(osType: string) {
    if (osType == "Windows")
        screen = new WindowsScreenshot()
    else if (osType == "Linux")
        screen = new WindowsScreenshot()
    rect = screen!.getDesktopRect()
    return rect
}

async function captureScreenshot() {
    if (!screen) return
    running = true
    while (running) {
        //   console.time()
        const img = screen.captureDesktop();

        //  const hex = await encoding.encode(img, rect.right - rect.left, rect.bottom - rect.top);
        //   console.timeEnd()
        encodedQueue.push(img);
        await new Promise(r => setImmediate(r));
    }
}

export async function popAllFrames(): Promise<ArrayBuffer | null> {
    if (encodedQueue.length === 0) return null;

    // Атомарно забираем все кадры и очищаем очередь
    const frames = encodedQueue.length > 5 ? encodedQueue.slice(encodedQueue.length - 5, encodedQueue.length) : encodedQueue.slice();
    encodedQueue.length = 0

    let totalPayloadSize = 0;
    for (const frame of frames) {
        totalPayloadSize += frame.byteLength;
    }

    // 4 байта — заголовок FramebufferUpdate.
    // ВАЖНО: Если encoding.encode НЕ включает 12-байтный заголовок прямоугольника (x, y, w, h, encoding)
    const totalSize = 4 + (frames.length * 12) + totalPayloadSize;

    const outputBuffer = new Uint8Array(totalSize);
    const view = new DataView(outputBuffer.buffer);

    // Заголовок сообщения FramebufferUpdate (RFC 6143)
    view.setUint8(0, 0);              // message-type: 0 (FramebufferUpdate)
    view.setUint8(1, 0);              // padding
    view.setUint16(2, frames.length); // number-of-rectangles (big-endian по умолчанию в DataView)

    let offset = 4;
    for (const frame of frames) {
        const hex = await encoding.encode(frame, rect.right - rect.left, rect.bottom - rect.top);
        outputBuffer.set(hex, offset);
        offset += hex.byteLength;
    }

    // Передаем владение ArrayBuffer в главный поток без копирования памяти
    return transfer(outputBuffer.buffer.slice(0, offset));
}

function stopCapture() { running = false; }

if (parentPort) {
    expose({ screenInit, captureScreenshot, popAllFrames, stopCapture }, nodeEndpoint(parentPort));
}