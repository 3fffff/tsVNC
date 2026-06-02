import { Worker } from 'node:worker_threads';
import { createStructQueue, StructQueue } from '../ScreenCapture/queue/struct-queue.js';
import { Encoding } from './Screenshot/Screenshot.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { Struct, StructDef } from './queue/Struct.js';

// Resolve paths correctly to avoid "Cannot find module" errors
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WORKER_PATH = join(__dirname, '../ScreenCapture/Screenshot/worker.js');

export class Framebuffer {
    width: number | undefined;
    height: number | undefined;
    DesktopName: string;
    #rect: any;
    #bufferFormat: Uint8Array = new Uint8Array([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]);

    queue: StructQueue | undefined;
    encode: Encoding = Encoding.RawEncoding;
    worker: Worker | undefined;

    #bufferRect: Uint8Array = new Uint8Array(16)
    #bufferRectView: DataView | undefined

    // Lazy Init State
    #initPromise: Promise<void> | null = null;
    #resolveInit: (() => void) | null = null;
    #rejectInit: ((err: Error) => void) | null = null;
    #osType: string;
    #frameSend: boolean = false
    #controlBuffer: SharedArrayBuffer = new SharedArrayBuffer(4);
    #controlFlag: Int32Array = new Int32Array(this.#controlBuffer);

    constructor(DesktopName: string, osType: string) {
        this.DesktopName = DesktopName;
        this.#osType = osType;
    }

    async init(): Promise<void> {
        if (this.#initPromise) {
            return this.#initPromise;
        }

        this.#initPromise = new Promise((resolve, reject) => {
            this.#resolveInit = resolve;
            this.#rejectInit = reject;
            this.#startWorker();
        });

        return this.#initPromise;
    }

    updatePixelBuffer(buffer: Uint8Array) {
        if (!this.#initPromise) return;
        this.worker?.postMessage({
            type: 'pixelbuffer',
            data: buffer
        });
    }

    #startWorker() {
        try {
            this.worker = new Worker(WORKER_PATH);
        } catch (err) {
            // Catch synchronous Worker creation errors (e.g., file not found)
            if (this.#rejectInit) this.#rejectInit(err as Error);
            return;
        }

        // Handle Worker Runtime Errors (Crucial for fixing "Uncaught Error")
        this.worker.on('error', (err) => {
            console.error('[Framebuffer] Worker error:', err);
            if (this.#rejectInit) this.#rejectInit(err);
        });

        this.worker.on('messageerror', (err) => {
            console.error('[Framebuffer] Worker message error:', err);
            if (this.#rejectInit) this.#rejectInit(err);
        });

        this.worker.on('message', (event: any) => {
            try {
                if (event.type === 'rect') {
                    this.#rect = event.rect;
                    this.width = this.#rect.right - this.#rect.left;
                    this.height = this.#rect.bottom - this.#rect.top;

                    this.#bufferRectView = new DataView(this.#bufferRect.buffer)
                    this.#bufferRectView.setUint8(0, 0)
                    this.#bufferRectView.setUint8(1, 0)
                    this.#bufferRectView.setUint16(2, 1)// count frames
                    this.#bufferRectView.setUint16(4, this.#rect.left)
                    this.#bufferRectView.setUint16(6, this.#rect.top)
                    this.#bufferRectView.setUint16(8, this.width)
                    this.#bufferRectView.setUint16(10, this.height)
                    this.#bufferRectView.setUint32(12, Encoding.ZrleEncoding)//encoding

                    const imageDef = {
                        data: ['uint8', this.width * this.height * 4],
                        dataSize: ['uint32']
                    } as const;

                    this.queue = createStructQueue({
                        structDef: imageDef,
                        pack: 1,
                        capacity: 32
                    });

                    // Transfer buffer to worker
                    this.worker?.postMessage({
                        type: 'queue',
                        buffer: this.queue?.buffer(),
                        structDef: imageDef,
                        pack: 1,
                        capacity: 32,

                    }, []);

                    if (this.#resolveInit) this.#resolveInit();
                }
            } catch (err) {
                if (this.#rejectInit) this.#rejectInit(err as Error);
            }
        });

        this.worker.postMessage({
            type: 'init',
            osType: this.#osType,
            controlBuffer: this.#controlBuffer
        });
    }

    async startSendFrameBuffer() {
        if (this.#frameSend) return;
        this.init();
        this.#frameSend = true;

        // Signal worker to START (1)
        Atomics.store(this.#controlFlag, 0, 1);
        this.worker?.postMessage({ type: 'capture' });
    }

    async stopSendFrameBuffer() {
        if (!this.#frameSend) return;
        this.#frameSend = false;

        // Signal worker to STOP (0)
        Atomics.store(this.#controlFlag, 0, 0);
        // Wake up the worker IMMEDIATELY if it is sleeping
        Atomics.notify(this.#controlFlag, 0);

        await new Promise(resolve => setTimeout(resolve, 50));
    }


    sendFrames(): Uint8Array | undefined {
        const frames: Array<{ buffer: ArrayBuffer; dataSize: number }> = [];

        // popAll reuses the internal struct instance, so we MUST clone the data immediately
        const count = this.queue?.popAll((frame: any) => {
            frames.push({
                buffer: frame.buffer.slice(0, frame.dataSize),
                dataSize: frame.dataSize
            });
        });
        if (!count || count === 0) {
            return new Uint8Array(4);
        }
        let totalPixelSize = 0;
        for (const f of frames) totalPixelSize += f.dataSize;

        const totalSize = 4 + count * 12 + totalPixelSize;
        const outputBuffer = new Uint8Array(totalSize);
        const view = new DataView(outputBuffer.buffer);

        // Message header
        view.setUint8(0, 0);  // FramebufferUpdate
        view.setUint8(1, 0);  // padding
        view.setUint16(2, count);  // number of rectangles

        // Reuse the 12-byte rectangle header portion (x,y,w,h,encoding)
        const rectHeader = this.#bufferRect.subarray(4, 16);  // bytes 4-15

        let offset = 4;  // Start after message header
        for (const frame of frames) {
            outputBuffer.set(rectHeader, offset);  // Write 12-byte rect header
            offset += 12;
            outputBuffer.set(new Uint8Array(frame.buffer, 0, frame.dataSize), offset);  // Write pixel data
            offset += frame.dataSize;
        }

        return outputBuffer;
    }

    get Rect() {
        return this.#rect;
    }

    get framesHeader() {
        return this.#bufferRect;
    }

    get pixelFormat() {
        return this.#bufferFormat;
    }

    dispose() {
        this.stopSendFrameBuffer()
        this.worker?.postMessage({ type: 'stop' });
        this.worker?.terminate();
    }
}