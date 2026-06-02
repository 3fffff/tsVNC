
import { parentPort } from "worker_threads";
import { createStructQueue, StructQueue } from "../queue/struct-queue.js";
import { Struct } from "../queue/Struct.js";
import { Encoding, Screenshot } from "./Screenshot.js";
import { WindowsScreenshot } from "./WindowsScreenshot.js";
import { HextileEncoder } from "./Encodings/HextileEncoder.js";
import { ZrleEncoder } from "./Encodings/ZrleEncoder.js";

let queue: StructQueue | undefined;
let screen: Screenshot | undefined;
//let encode: Encoding = Encoding.RawEncoding
let structData: any
const encoding: ZrleEncoder = new ZrleEncoder()
let rect: any
let controlFlag: Int32Array | null = null;

parentPort?.on('message', async(e: any) => {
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
            queue = createStructQueue(structOpts);
            structData = new Struct(structOpts.structDef, structOpts.pack);
        } else if (e.type === 'capture') {
            if (screen && queue && structData) {
                while (Atomics.load(controlFlag!, 0) === 1) {
                    if (queue.used() > 0.8 * queue.getCapacity()) {
                        Atomics.wait(controlFlag!, 0, 1, 200);
                        continue
                    }
                    const img = screen.captureDesktop();
                    const hex =await encoding.encode(img, rect.right - rect.left, rect.bottom - rect.top);

                    if (hex) {
                        structData.setDataToStruct(hex, 0);
                        structData.dataSize = hex.length;
                        if (queue.used() < 0.95 * queue.getCapacity()) {
                            queue.push(structData);
                        }

                    }
                      const waitTime = queue.used() > queue.getCapacity() * 0.5 ? 50 : 5;
                    // This prevents 100% CPU lockup. 
                    // If Main Thread changes flag to 0 and calls notify(), this wakes up INSTANTLY.
                    Atomics.wait(controlFlag!, 0, 1, waitTime);
                }
            }
        }
    }
    if (e.type == "stop") {
        if (controlFlag) Atomics.store(controlFlag, 0, 0);
        screen?.dispose();
    }
});