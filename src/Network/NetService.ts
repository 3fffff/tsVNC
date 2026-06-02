import net from "net";
import { NetConnection } from "./NetConnection.js";
/**
 * NetService is a TCP or TLS server that listen on a port and create a NetConnection for each connection
 */
export class NetService {

    TAG: string;
    #server: net.Server;
    serverType: string;
    port: number | string;
    options?: any;

    private listenPromise?: WaitPromise;
    private acceptPromise?: AcceptPromise;

    private acceptWaitingList: NetConnection[] = [];
    private isClientAcceptConnections: boolean = false;
    /**
     * Create a new NetService
     * @param port port to listen
     * @param connClass A class that extends NetConnection
     * @param options optional options for the NetConnection
     */
    constructor(portOrPath: number | string, options?: any) {
        this.port = portOrPath;
        this.options = options;
        this.#server = net.createServer();
        if (typeof this.port === "string" && this.port.startsWith("/")) {
            this.serverType = "unix";
        } else {
            this.serverType = "tcp";
        }
        this.TAG = `${this.serverType}_${this.port}`;

        this.isClientAcceptConnections = true;

        this.#server.on('connection', (socket: net.Socket) => {
            this.#onConnection(socket);
        });
        this.#server.on('close', () => {
            this.onClose();
        });
        this.#server.on('error', (error) => {
            this.onError(error);
        });

        this.#server.on('listening', () => {
            const addr = this.#server.address();
            if (addr && typeof addr !== "string") {
                this.port = addr.port;
                this.TAG = `${this.serverType}_${this.port}`;
            }
            console.log(`Listening. port: ${this.port}. serverType: ${this.serverType}`);

            if (this.listenPromise) {
                this.listenPromise.resolve();
                this.listenPromise = undefined;
            }
        });

        console.log(`Create ${this.serverType} server on port ${this.port}`);
    }

    /**
     * Listen for connections
     * @returns A promise that resolves when the server is listening
     */
    listen(options?: net.ListenOptions): Promise<void> {
        if (options && !options.port) {
            if (typeof this.port === "string" && this.port.startsWith("/")) {
                options.path = this.port;
            } else if (typeof this.port === "number") {
                options.port = this.port;
            }
            this.#server.listen(options);
        } else {
            this.#server.listen(this.port);
        }
        return new Promise<void>((resolve, reject) => {
            this.listenPromise = {
                resolve,
                reject
            };
        });
    }

    /**
     * Close the server and stop listening for connections
     */
    close() {
        if (this.#server) {
            console.log(`Close server`);
            this.#server.close();
        }
    }

    /**
     * Handle a new connection. Create a new NetConnection and add event handlers
     * @param socket
     */
    #onConnection(socket: net.Socket) {
        console.log(`HandleConnection. remoteAddress: ${socket.remoteAddress}`);
        const netConn = new NetConnection(socket, this.options);
        const errorHandler = (err: any) => {
            console.log(`Connection error`, err);
        };
        const closeHandler = (err: any) => {
            console.log(`${this.TAG}: connection closed`);
            socket.end();
        };
        netConn.on("error", errorHandler);
        netConn.on("close", closeHandler)
        if (this.acceptPromise) {
            console.log(`Found acceptPromise. resolve it`);
            this.acceptPromise.resolve(netConn);
            this.acceptPromise = undefined;
        } else if (this.isClientAcceptConnections) {
            console.log(`No acceptPromise. Add to waiting list`);
            this.acceptWaitingList.push(netConn);
        } else {
            console.log(`Client is not accepting connections. Expecting extended NetConnection class to handle connection`);
        }
    }

    /**
     * Accept a connection. If there is a connection waiting in the acceptWaitingList return it
     * otherwise return a promise that resolves when a connection is made
     * @returns A promise that resolves to a NetConnection
     */
    accept(): Promise<NetConnection> {
        return new Promise<NetConnection>((resolve, reject) => {
            this.acceptPromise = {
                resolve,
                reject
            };
            console.log(`Accept. acceptPromise: ${this.TAG}`);
            if (this.acceptWaitingList.length > 0) {
                const netConn = this.acceptWaitingList.shift();
                if (netConn) {
                    console.log(`accept waiting list. resolve`);
                    this.acceptPromise.resolve(netConn);
                    this.acceptPromise = undefined;
                }
            }
        });
    }

    /**
     * Handle server close event
     */
    onClose() {
        console.log(`onClose`);
        if (this.listenPromise) {
            this.listenPromise.reject(new Error("Server closed"));
            this.listenPromise = undefined;
        }
        if (this.acceptPromise) {
            this.acceptPromise.reject(new Error("Server closed"));
            this.acceptPromise = undefined;
        }
    }

    /**
     * Handle server error event. If there is a listenPromise reject it
     * @param error
     */
    onError(error: any) {
        console.log(`Error`, error);
        if (this.listenPromise) {
            this.listenPromise.reject(error);
            this.listenPromise = undefined;
        }
    }
}

export type WaitPromise = {
    resolve: () => void,
    reject: (error: Error) => void
};

export type AcceptPromise = {
    resolve: (conn: NetConnection) => void,
    reject: (error: Error) => void
};