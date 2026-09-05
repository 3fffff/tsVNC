import { randomBytes, createCipheriv } from 'node:crypto';
import { NetConnection } from '../Network/NetConnection.js';
import { NetService } from '../Network/NetService.js';
import { Framebuffer } from '../ScreenCapture/FrameBuffer.js';
import { Input, InputFlags, InputType, InputValue } from '../Input/Input.js';

export enum ServerMessages {
    FramebufferUpdate = 0,
    SetColorMapEntries = 1,
    Bell = 2,
    ServerCutText = 3,
}

export enum ClientMessages {
    SetPixelFormat = 0,
    ReadColorMapEntries = 1,
    SetEncodings = 2,
    FramebufferUpdateRequest = 3,
    KeyEvent = 4,
    PointerEvent = 5,
    ClientCutText = 6,
}

export class VncServer {
    password: string;
    port: number;
    name: string;
    server: NetService;
    verMajor: string = '3';
    verMinor: string = '8';
    frameBuffer: Framebuffer | undefined;
    connection: NetConnection | undefined;
    input: Input | undefined;

    constructor(password: string, port: number, name: string) {
        this.password = password;
        this.port = port;
        this.name = name;

        try {
            this.server = new NetService(port);
        } catch (err) {
            console.error(err);
            throw new Error("Failed to start server");
        }
    }

    async start() {
        if (process.platform === "win32") {
            const { WindowsInput } = await import('../Input/WindowsInput.js');
            this.frameBuffer = new Framebuffer(this.name, "Windows");
            await this.frameBuffer.init();
            if (!this.frameBuffer.width || !this.frameBuffer.height) throw new Error("Unable to init framebuffer");
            this.input = new WindowsInput(this.frameBuffer.width, this.frameBuffer.height);
        } else {
            const { LinuxInput } = await import('../Input/LinuxInput.js');
            this.frameBuffer = new Framebuffer(this.name, "Linux");
            await this.frameBuffer.init();
            if (!this.frameBuffer.width || !this.frameBuffer.height) throw new Error("Unable to init framebuffer");
            this.input = new LinuxInput(this.frameBuffer.width, this.frameBuffer.height);
        }

        await this.server.listen();
        console.log(`Listening. port: ${this.port}. serverType: tcp`);

        while (true) {
            try {
                this.connection = await this.server.accept();
                if (!this.connection) continue;
                console.log(`Accept. acceptPromise: tcp_${this.port}`);
                if ((this.connection as any).socket) {
                    (this.connection as any).socket.setNoDelay(true);
                }

                // Handle client concurrently (fire & forget)
                this.#VNCStateMachine().catch(err => console.error('StateMachine crashed:', err));
            } catch (err) {
                console.error('Accept error:', err);
            }
        }
    }

    async #VNCStateMachine() {
        try {
            await this.#setProtocolVersion();
            await this.#getProtocolVersion();
            console.log("Awaiting Authentication");

            if (!await this.#vncAuth(this.password)) {
                console.log("Authentication failed!");
                this.connection?.closeConnection();
                return;
            }
            console.log("Authentication successful!");

            const shareServer = await this.#readClientInit();
            console.log(`shareServer: ${shareServer}`);

            await this.#setFrameBufferData();
            console.log("Starting concurrent RFB loops...");

            // Run command reader and frame sender CONCURRENTLY
            // This prevents large frame writes from blocking pointer/key events
            await Promise.allSettled([
                this.#commandReaderLoop(),
                this.#frameWriterLoop()
            ]);
        } catch (err) {
            console.error('[VNC] StateMachine error:', err);
        } finally {
            console.log("Connection closed. Cleaning up resources...");
            this.connection?.closeConnection();
            this.input?.dispose();
            this.frameBuffer?.stopSendFrameBuffer();
        }
    }

    async #commandReaderLoop() {
        while (true) {
            const msg = await this.connection?.readByte();
            if (msg === null || msg === undefined) break; // Client disconnected

            try {
                switch (msg as ClientMessages) {
                    case ClientMessages.SetPixelFormat:
                        await this.#setPixelFormat();
                        break;
                    case ClientMessages.SetEncodings:
                        await this.#setEncodings();
                        break;
                    case ClientMessages.FramebufferUpdateRequest:
                        await this.#frameBufferUpdateRequest();
                        break;
                    case ClientMessages.PointerEvent:
                        await this.#mouseEvent();
                        break;
                    case ClientMessages.KeyEvent:
                        await this.#keyboardEvent();
                        break;
                    case ClientMessages.ClientCutText:
                        await this.#clientCutText();
                        break;
                    default:
                        console.warn(`Unknown client message: 0x${msg.toString(16)}`);
                }
            } catch (err) {
                console.error('[Reader Loop] Error:', err);
                break;
            }
        }
    }

    async #frameWriterLoop() {
        while (true) {
            if (!this.frameBuffer || !this.connection) break;

            const result = this.frameBuffer.sendFrames();
            if (result && result.length > 4) {
                try {
                    await this.connection.writeBuffer(result);
                } catch (err) {
                    break; // Client disconnected
                }
            } else {
                // Yield immediately (0ms). Keeps CPU low while allowing
                // #commandReaderLoop to process pointer/keyboard events instantly.
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
    }
    async #frameBufferUpdateRequest() {
        const incremental = await this.connection?.readByte();
        const x = await this.connection?.readUint16();
        const y = await this.connection?.readUint16();
        const w = await this.connection?.readUint16();
        const h = await this.connection?.readUint16();

        if (x == undefined || y == undefined || w == undefined || h == undefined) return;

        // Validation
        if (x < 0 || y < 0 || w <= 0 || h <= 0) return;
        if (x + w > (this.frameBuffer?.width || 0)) return;
        if (y + h > (this.frameBuffer?.height || 0)) return;

        // Note: Actual frame sending is handled by #frameWriterLoop continuously
    }

    async #mouseEvent() {
        const click = await this.connection?.readByte();
        const X = await this.connection?.readUint16();
        const Y = await this.connection?.readUint16();

        if (X != undefined && Y != undefined && this.frameBuffer && this.input) {
            const val: InputValue = { button: 0, x: X, y: Y };
            this.input.execCommand(InputType.MOUSE, val, click as InputFlags);
        }
    }

    async #keyboardEvent() {
        const pressed = await this.connection?.readByte();
        await this.connection?.readBuffer(2); // padding
        const key = await this.connection?.readUint32();

        if (key != undefined && pressed != null && this.input) {
            const val: InputValue = { button: key, x: 0, y: 0 };
            this.input.execCommand(
                InputType.KEYBOARD,
                val,
                pressed ? InputFlags.BUTTON_PRESS : InputFlags.NOTHING
            );
        }
    }

    async #setPixelFormat() {
        await this.connection?.readBuffer(3); // padding
        const buffer = await this.connection?.readBuffer(16);
        if (buffer && this.frameBuffer) {
            this.frameBuffer.updatePixelBuffer(buffer);
        }
    }

    async #setEncodings() {
        await this.connection?.readByte(); // padding
        const len = await this.connection?.readUint16();
        if (len == null) return;

        const enc: number[] = [];
        for (let i = 0; i < len; i++) {
            const e = await this.connection?.readUint32();
            if (e !== undefined) enc.push(e);
        }
        // You can filter/store encodings here if needed
    }

    async #clientCutText() {
        await this.connection?.readBuffer(3);
        const len = await this.connection?.readUint32();
        if (len) {
            const text = await this.connection?.readBuffer(len);
            console.log(`[Clipboard] Client sent: ${new TextDecoder().decode(text)}`);
        }
    }

    // --- Handshake & Auth ---

    async #setProtocolVersion() {
        const buf = new TextEncoder().encode(`RFB 003.00${this.verMinor}\n`);
        await this.connection?.writeBuffer(buf);
    }

    async #getProtocolVersion() {
        const b = await this.connection?.readByteArray(12);
        if (b == null) return;
        const ba = new Uint8Array(b);

        if (ba[0] == 0x52 && ba[1] == 0x46 && ba[2] == 0x42 && ba[3] == 0x20 &&
            ba[4] == 0x30 && ba[5] == 0x30 && ba[6] == 0x33 && ba[7] == 0x2e &&
            (ba[8] == 0x30 || ba[8] == 0x38) &&
            (ba[9] == 0x30 || ba[9] == 0x38) &&
            (ba[10] == 0x33 || ba[10] == 0x36 || ba[10] == 0x37 || ba[10] == 0x38 || ba[10] == 0x39) &&
            ba[11] == 0x0a) {
            this.verMajor = '3';
            switch (ba[10]) {
                case 0x33: case 0x36: this.verMinor = '3'; break;
                case 0x37: this.verMinor = '7'; break;
                case 0x38: case 0x39: this.verMinor = '8'; break;
            }
        }
    }

    async #readClientInit(): Promise<boolean> {
        return (await this.connection?.readByte() === 1);
    }

    async #setFrameBufferData() {
        if (!this.frameBuffer || !this.frameBuffer.width || !this.frameBuffer.height) return;

        await this.connection?.writeUint16(this.frameBuffer.width);
        await this.connection?.writeUint16(this.frameBuffer.height);
        await this.connection?.writeBuffer(new Uint8Array([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]));

        const nameBuf = new TextEncoder().encode(this.frameBuffer.DesktopName);
        await this.connection?.writeUint32(nameBuf.length);
        await this.connection?.writeBuffer(nameBuf);

        // Start worker capture after handshake completes
        await this.frameBuffer.startSendFrameBuffer();
    }

    PasswordToKey(password: string): Uint8Array {
        const encoder = new TextEncoder();
        const key = encoder.encode(password);
        const key8 = new Uint8Array(8);
        for (let i = 0; i < key.length; i++) key8[i] = key[i];

        // VNC reverse byte order
        for (let i = 0; i < 8; i++) {
            key8[i] = ((key8[i] & 0x01) << 7) |
                ((key8[i] & 0x02) << 5) |
                ((key8[i] & 0x04) << 3) |
                ((key8[i] & 0x08) << 1) |
                ((key8[i] & 0x10) >> 1) |
                ((key8[i] & 0x20) >> 3) |
                ((key8[i] & 0x40) >> 5) |
                ((key8[i] & 0x80) >> 7);
        }
        return key8;
    }

    encryptDES(text: Uint8Array, key: Uint8Array): Uint8Array {
        const algorithm = 'des-ecb';
        const cipher = createCipheriv(algorithm, key, null);
        const encrypted = cipher.update(text);
        cipher.final();
        return encrypted;
    }

    async #vncAuth(password: string): Promise<boolean> {
        if (this.password === "") {
            if (this.verMinor === '3') await this.connection?.writeUint32(1);
            else await this.connection?.writeBuffer(new Uint8Array([1, 1]));

            if (this.verMinor >= '7') await this.connection?.readByte();
            if (this.verMinor === '8') await this.connection?.writeUint32(0);
            return true;
        }

        const text = randomBytes(16);
        const key = this.PasswordToKey(password);
        const result = this.encryptDES(text, key);

        await this.connection?.writeBuffer(result);
        const receivedBytes = await this.connection?.readBuffer(16);

        let authOK = true;
        if (receivedBytes) {
            for (let i = 0; i < result.length; i++) {
                if (receivedBytes[i] !== result[i]) {
                    authOK = false;
                    break;
                }
            }
        }

        if (authOK) {
            await this.connection?.writeUint32(0);
            return true;
        }

        await this.connection?.writeUint32(1);
        if (this.verMinor !== '8') return false;

        const errorMsg = "Wrong password, sorry";
        await this.connection?.writeUint32(errorMsg.length);
        await this.connection?.writeBuffer(new TextEncoder().encode(errorMsg));
        return false;
    }
}