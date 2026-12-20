import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { Remote, Workly } from './Worker/workly.js';
import { nodeEndpoint } from './Worker/NodeWorkly.js';

// Resolve paths correctly to avoid "Cannot find module" errors
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WORKER_PATH = join(__dirname, '../ScreenCapture/Screenshot/worker.js');
interface WorkerApi {
    screenInit: (osType: string) => Promise<void>;
    captureScreenshot: () => void;
    popAllFrames: () => ArrayBuffer;
    stopCapture: () => void
}

export class Framebuffer {
    width: number | undefined;
    height: number | undefined;
    DesktopName: string;
    #rect: any;
    frameQueue: Uint8Array[] = []

    workerProxy: Remote<WorkerApi> | undefined;

    // Lazy Init State
    #osType: string;

    constructor(DesktopName: string, osType: string) {
        this.DesktopName = DesktopName;
        this.#osType = osType;
    }

    async init(): Promise<void> {
        const worker = new Worker(WORKER_PATH);
        this.workerProxy = await Workly.proxy<WorkerApi>(nodeEndpoint(worker));
        this.#rect = await this.workerProxy.screenInit(this.#osType)
        this.width = this.#rect.right - this.#rect.left
        this.height = this.#rect.bottom - this.#rect.top
    }

    async startCapture() {
        await this.workerProxy!.captureScreenshot();
    }

    async sendFrames(): Promise<Uint8Array> {
        const outputBuffer = await this.workerProxy?.popAllFrames()

        return new Uint8Array(outputBuffer!);
    }

    get Rect() {
        return this.#rect;
    }

    async dispose() {
        await this.workerProxy!.stopCapture()
    }
}