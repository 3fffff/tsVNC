
import { parentPort } from "worker_threads";
import { Struct } from "../queue/Struct.js";
import { Screenshot } from "./Screenshot.js";
import { WindowsScreenshot } from "./WindowsScreenshot.js";
import { ZrleEncoder } from "./Encodings/ZrleEncoder.js";
import { SPSCQueue } from "../queue/SPSCQueue.js";

let queue: SPSCQueue | undefined;
let screen: Screenshot | undefined;
let structData: any
const encoding: ZrleEncoder = new ZrleEncoder()
let rect: any
let controlFlag: Int32Array | null = null;
var rectHeader = new Uint8Array(12);
var headerView = new DataView(rectHeader.buffer);
var outputBuffer: Uint8Array | null = null;

parentPort?.on('message', async (e: any) => {
    if (e.type === 'init') {
        controlFlag = new Int32Array(e.controlBuffer);
        if (e.osType == "Windows")
            screen = new WindowsScreenshot()
        else if (e.osType == "Linux")
            screen = new WindowsScreenshot()
        else {
            parentPort?.postMessage({
                type: 'error',
                message: "incorrect OS type"
            })
        }
        if (screen) {
            rect = screen.getDesktopRect()
            const width = rect.right - rect.left;
            const height = rect.bottom - rect.top;
            outputBuffer = new Uint8Array(width * height * 2)

            headerView.setUint16(0, rect.left);
            headerView.setUint16(2, rect.top);
            headerView.setUint16(4, width);
            headerView.setUint16(6, height);
            headerView.setUint32(8, 16);
            // Reconstruct queue from SHARED buffer
            parentPort?.postMessage({
                type: 'rect',
                rect
            })
        }
    }
    if (screen) {
        if (e.type == "queue") {
            const structOpts: {
                structDef: any;
                pack: number;
                capacity: any;
                buffer: any;
            } = {
                structDef: e.structDef,
                pack: e.pack,  // 16-byte alignment for SIMD
                capacity: e.capacity,  // Power of 2
                buffer: e.buffer
            }
            queue = new SPSCQueue(structOpts);
            structData = new Struct(structOpts.structDef, structOpts.pack);
        } else if (e.type === 'capture') {
            if (screen && queue && structData) {
                while (Atomics.load(controlFlag!, 0) === 1) {

                    if (queue.free() === 0) {
                        Atomics.wait(controlFlag!, 0, 1, 15);
                        continue;
                    }
                    const img = screen.captureDesktop();
                    const hex = await encoding.encode(img, rect.right - rect.left, rect.bottom - rect.top);
                    if (hex) {
                        const buf = new Uint8Array(structData.buffer)
                        buf.set(new Uint8Array(rectHeader.buffer, 0, rectHeader.length), 0);  // Write pixel data
                        buf.set(new Uint8Array(hex.buffer, 0, hex.length), 12);  // Write pixel data
                        structData.dataSize = hex.length + 12;
                        queue.push(structData);
                    }
                    await new Promise(resolve => setImmediate(resolve));
                }
            }
        }
    }
    if (e.type == "stop") {
        if (controlFlag) Atomics.store(controlFlag, 0, 0);
        screen?.dispose();
    }
});