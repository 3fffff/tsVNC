import { errorMonitor } from "events";
import { SyncObject } from "./SyncObject.js"

export type IdentifierData = [
    number,
    string,
    string
];

/**
 * Function used to release an acquired synchronization object.
 */
export type ReleaseSemaphore = () => void;

export class Semaphore extends SyncObject {

    static INDEX = 1;
    static UNLOCKED = 0;
    static LOCKED = 1;

    constructor(identifier: number, capacity: number) {
        if (capacity <= 0)
            throw new Error("capacity must be positive value")
        super(identifier, capacity, capacity)
    }

    static acquire(token: Int32Array, timeout?: number) {
        while (true) {
            const available = Atomics.load(token, Semaphore.INDEX)
            if (available === 0) {
                const result = Atomics.wait(token, Semaphore.INDEX, 0, timeout)
                if (result === 'timed-out')
                    return result
            } else if (Atomics.compareExchange(token, Semaphore.INDEX, available, available - 1) === available)
                return Semaphore.buildReleaseFunc(token)
        }
    }

    async acquireAsync(token: Int32Array, timeout?: number) {
        while (true) {
            const available = Atomics.load(token, Semaphore.INDEX);
            if (available === 0) {
                const waitResult = Atomics.waitAsync(token, Semaphore.INDEX, 0, timeout);
                let finalResult = waitResult.async ? await waitResult.value : waitResult.value;
                if (finalResult === 'timed-out')
                    return finalResult;
            }
            else if (Atomics.compareExchange(token, Semaphore.INDEX, available, available - 1) === available) {
                return Semaphore.buildReleaseFunc(token);

            }
        }
    }

    static buildReleaseFunc(token: Int32Array) {
        let released = false;
        return (() => {
            if (released)
                throw new Error('The semaphore has already been released and cannot be released again.');

            const count = Atomics.load(token, Semaphore.INDEX)
            const maxCount = Atomics.load(token, 2)
            if (count > maxCount)
                throw Error("Release error")
            Atomics.add(token, Semaphore.INDEX, 1);
            Atomics.notify(token, Semaphore.INDEX, 1);
            released = true;
        }) as ReleaseSemaphore;
    }
}