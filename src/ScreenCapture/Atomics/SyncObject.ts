export class SyncObject {
    #buffer
    #array

    constructor(id: number, initialValue: number = 0, capacity: number = 0) {
        if (globalThis.crossOriginIsolated !== undefined && !crossOriginIsolated) {
            throw new Error('Cannot operate:  Cross origin is not isolated. See https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer#security_requirements for details.');
        }
        this.#buffer = new SharedArrayBuffer(12);
        this.#array = new Int32Array(this.#buffer);
        Atomics.store(this.#array, 0, id);
        Atomics.store(this.#array, 1, initialValue);
        Atomics.store(this.#array, 2, capacity)
    }

    get Token(): Int32Array {
        return this.#array
    }
}
