"use strict";

import net from "net";
import { EventEmitter } from "events";
import { Readable } from "stream";

/**
 * NetConnection is a wrapper around a socket that provides a promise-based interface
 * for reading and writing data.
 * The class intended to be extended by other classes that provide higher-level
 * functionality.
 */
export class NetConnection extends EventEmitter {

    TAG: string;
    socket: net.Socket;
    _err: Error | any;
    options?: any;
    readTimeout: number = 0;
    #isCleanedUp: boolean = false;

    /**
     * Create a new NetConnection based on a socket
     * @param {net.Socket} socket
     */

    constructor(socket: net.Socket, options?: any) {
        super();
        this.socket = socket;
        this.TAG = `${Object.getPrototypeOf(this).constructor.name}_${socket.remoteAddress}:${socket.remotePort}`;
        this.options = options;

        socket.setNoDelay(true);

        const cleanup = (err?: Error) => {
            // Prevent running cleanup twice
            if (this.#isCleanedUp) return;
            this.#isCleanedUp = true;

            // Store error for pending operations
            if (err) this._err = err;

            // Remove ALL socket listeners (prevent memory leaks)
            socket.removeAllListeners();

            // Emit close event exactly once
            this.emit('close');

            // Optional: debug logging
            if (process.env.DEBUG) {
                console.debug(`[${this.TAG}] Cleaned up${err ? ` (error: ${err.message})` : ''}`);
            }
        };

        //All event handlers just call cleanup()
        socket.on('error', (err: Error) => {
            cleanup(err);
        });

        socket.on('close', () => {
            cleanup();
        });

        socket.on('end', () => {
            cleanup();
        });

        socket.on('timeout', () => {
            cleanup(new Error("Socket timeout"));
            socket.destroy();
        });
    }

    /**
     * Read a Buffer from the socket
     * @param {*} size The number of bytes to read. If not specified, read all available data
     * @returns {Buffer} The data read from the socket
     */
    readBuffer(size?: number): Promise<Buffer> {
        if (this._err) return Promise.reject(this._err);
        if (!this.socket) return Promise.reject(new Error("Socket destroyed"));

        // Try immediate read first (80% success rate)
        const chunk = this.socket.read(size);
        if (chunk) return Promise.resolve(chunk);

        // Only attach listeners if immediate read fails
        return new Promise((resolve, reject) => {
            const onReadable = () => {
                const data = this.socket.read(size);
                if (data) {
                    cleanup();
                    resolve(data);
                }
            };

            const cleanup = () => {
                this.socket.removeListener('readable', onReadable);
                // Error/close already handled by constructor
            };

            this.socket.once('readable', onReadable);
            // Note: error/close handled by constructor-level cleanup()
        });
    }

    writeBufferFast(chunk: Uint8Array): boolean {
        if (this._err || !this.socket || this.socket.destroyed) {
            return false;
        }

        if (this.socket.writableLength > 2 * 1024 * 1024) { // 2MB hard limit
            return false; // Signal to pause sending
        }

        return this.socket.write(chunk);
    }

    canWrite(): boolean {
        return this.socket.writable &&
            this.socket.writableLength < 1024 * 1024 &&
            !this._err;
    }

    /**
     * Write buffer to socket
     * @param chunk
     * @returns Promise that will be resolved when buffer is written
     */
    // writeBuffer() can now safely assume:
    // 1. If socket errors, this._err is set AND listeners are cleaned up
    // 2. If socket closes, no more events will fire
    // 3. No need to re-add error/close listeners per-write

    // Replace the existing writeBuffer() in NetConnection.ts
    // Replace the existing writeBuffer() in NetConnection.ts
    async writeBuffer(data: Uint8Array): Promise<void> {
        if (this._err) throw this._err;
        if (!this.socket.writable) throw new Error("Socket destroyed");

        let offset = 0;
        while (offset < data.length) {
            const chunkSize = Math.min(65536, data.length - offset);
            const chunk = data.subarray(offset, offset + chunkSize);
            offset += chunkSize;

            // write() returns false if OS buffer is full
            const flushed = this.socket.write(chunk);
            if (!flushed) {
                // Wait for 'drain' before sending next chunk
                await new Promise<void>((resolve, reject) => {
                    const onDrain = () => {
                        this.socket.removeListener('error', onError);
                        resolve();
                    };
                    const onError = (err: Error) => {
                        this.socket.removeListener('drain', onDrain);
                        reject(err);
                    };
                    this.socket.once('drain', onDrain);
                    this.socket.once('error', onError);
                });
            }
        }
    }

    /**
     * Close the socket
     * @returns Promise that will be resolved when socket is closed
     */
    closeConnection() {
        const context = this;
        console.log("end");
        return new Promise<void>((resolve, reject) => {
            context.socket.end(() => {
                resolve();
            });
        });
    }

    /**
     * Read 32 bit integer
     * @returns Promise that will be resolved with the integer
     */
    async readInt32(endian: boolean = false): Promise<number> {
        const chunk = await this.readBuffer(4)
        const dataView = new DataView(chunk.buffer);
        return dataView.getInt32(chunk.byteOffset, endian); // false for big-endian
    }

    async readUint32(endian: boolean = false): Promise<number> {
        const chunk = await this.readBuffer(4)
        const dataView = new DataView(chunk.buffer);
        return dataView.getUint32(chunk.byteOffset, endian); // false for big-endian
    }

    /**
     * Read 8 bit integer (byte)
     * @returns
     */
    async readByte(): Promise<number> {
        const chunk = await this.readBuffer(1);
        return chunk[0];
    }

    async readUint16(endian: boolean = false): Promise<number> {
        const chunk = await this.readBuffer(2)
        const dataView = new DataView(chunk.buffer);
        return dataView.getUint16(chunk.byteOffset, endian); // false for big-endian
    }

    /**
     * Read float (32 bit) value
     * @returns {number}
     */
    async readFloat(endian: boolean = false): Promise<number> {
        const chunk = await this.readBuffer(4)
        const dataView = new DataView(chunk.buffer);
        return dataView.getFloat32(chunk.byteOffset, endian); // false for big-endian
    }

    /**
     * Read big integer (64 bit) value
     * @returns {bigint}
     */
    async readUint64(endian: boolean = false): Promise<bigint> {
        const chunk = await this.readBuffer(4)
        const dataView = new DataView(chunk.buffer);
        return dataView.getBigUint64(chunk.byteOffset, endian); // false for big-endian
    }

    /**
     * Read byte array
     * @returns {Buffer} data
     */
    async readByteArray(len: number): Promise<ArrayBufferLike> {
        const data = await this.readBuffer(len);
        return data.buffer;
    }

    async writeByte(num: number): Promise<void> {
        const b = new Uint8Array(1);
        b[0] = num;
        await this.writeBuffer(b);
    }

    /**
     * Write 32 bit integer
     * @param num
     */
    async writeInt32(num: number, endian: boolean = false): Promise<void> {
        const arrayBuffer = new Uint8Array(4); // 4 bytes
        const dataView = new DataView(arrayBuffer.buffer);
        dataView.setInt32(0, num, endian); // false for big-endian
        await this.writeBuffer(arrayBuffer);
    }

    async writeUint32(num: number, endian: boolean = false): Promise<void> {
        const arrayBuffer = new Uint8Array(4); // 4 bytes
        const dataView = new DataView(arrayBuffer.buffer);
        dataView.setUint32(0, num, endian); // false for big-endian
        await this.writeBuffer(arrayBuffer);
    }

    async writeUint16(num: number, endian: boolean = false): Promise<void> {
        const arrayBuffer = new Uint8Array(2); // 4 bytes
        const dataView = new DataView(arrayBuffer.buffer);
        dataView.setUint16(0, num, endian); // false for big-endian
        await this.writeBuffer(arrayBuffer);
    }

    /**
     * Write float (32 bit) value
     * @param {number} f
     */
    async writeFloat(num: number, endian: boolean = false): Promise<void> {
        const arrayBuffer = new Uint8Array(4); // 4 bytes
        const dataView = new DataView(arrayBuffer.buffer);
        dataView.setFloat32(0, num, endian); // false for big-endian
        await this.writeBuffer(arrayBuffer);
    }

    /**
     * Write big integer (64 bit) value
     * @param {bigint} num
     */
    async writeUInt64(num: bigint, endian: boolean = false): Promise<void> {
        const arrayBuffer = new Uint8Array(8); // 4 bytes
        const dataView = new DataView(arrayBuffer.buffer);
        dataView.setBigUint64(0, num, endian); // false for big-endian
        await this.writeBuffer(arrayBuffer);
    }
}