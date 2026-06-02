import { SyncObject } from "./SyncObject.js";


export class Event extends SyncObject {
    #threadToNofity: number

    constructor(identifier: number, threadToNotify: number) {
        super(identifier);
        this.#threadToNofity = threadToNotify
    }
    signal() {
        Atomics.store(this.Token, 0, 1);
        Atomics.notify(this.Token, 0, this.#threadToNofity);
    }
}