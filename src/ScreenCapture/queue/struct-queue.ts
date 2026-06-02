import { Struct, StructDef } from "./Struct.js";

const CACHE_LINE = 64;  // bytes (ARM/Intel/x64 standard)

export interface StructQueueOpts<D extends StructDef> {
    capacity?: number;              // MUST be power of 2 (default: 64)
    structDef: D;                   // Required: struct definition
    pack: number,
    buffer?: SharedArrayBuffer
}

export class StructQueue<D extends StructDef = StructDef> {
    // Shared memory layout
    private readonly sharedBuffer: SharedArrayBuffer;
    private readonly view: Int32Array;     // For Atomics: head/tail indices (32-bit words)
    private readonly data: Uint8Array;     // For struct data: byte-level access

    // Queue configuration (immutable after construction)
    private readonly cap: number;
    private readonly mask: number;
    private readonly structSize: number;   // Pre-computed struct size in bytes

    // Memory offsets
    private readonly hOff: number;  // head index offset (in 32-bit words)
    private readonly tOff: number;  // tail index offset (in 32-bit words)
    private readonly signalOff: number;        // For Atomics.wait/notify

    // Struct template
    private readonly structDef: D;
    private tmp: Struct<D>;

    constructor(opts: StructQueueOpts<D>) {
        const cap = opts.capacity ?? 64;
        this.structDef = opts.structDef;

        // Enforce power-of-2 capacity for efficient bitmask indexing
        if ((cap & (cap - 1)) !== 0) {
            console.warn('StructQueue: capacity rounded to power of 2');
            this.cap = 1 << Math.ceil(Math.log2(cap));
        } else {
            this.cap = cap;
        }

        this.mask = this.cap - 1;
        this.tmp = new Struct(this.structDef, opts.pack);
        this.structSize = this.tmp.size
        // Memory layout: [head:64B][tail:64B][signal:64B][data:cap x structSize]
        const dataBytes = this.cap * this.structSize;
        const totalBytes = CACHE_LINE * 3 + dataBytes;
        this.hOff = 0;
        this.tOff = CACHE_LINE / 4;  // 64 bytes / 4 = 16 words
        this.signalOff = this.tOff + CACHE_LINE / 4;
        if (!opts.buffer) {
            this.sharedBuffer = new SharedArrayBuffer(totalBytes);
        }
        else if (opts.buffer && opts.buffer.byteLength == totalBytes) {
            this.sharedBuffer = opts.buffer;
        }
        else throw new Error("buffer size not match")
        this.view = new Int32Array(this.sharedBuffer);
        this.data = new Uint8Array(this.sharedBuffer, CACHE_LINE * 3, dataBytes);
        Atomics.store(this.view, this.hOff, 0);
        Atomics.store(this.view, this.tOff, 0);
        Atomics.store(this.view, this.signalOff, 0);//2 init

    }

    /**
     * Push a single struct (plain object or Struct instance)
     * @param value - Struct to enqueue
     * @returns true if pushed successfully, false if queue was full
     */
    push(value: Struct<D>, signalConsumer = true): boolean {
        const head = Atomics.load(this.view, this.hOff);
        const nextHead = (head + 1) & this.mask;
        const tail = Atomics.load(this.view, this.tOff);

        if (nextHead === tail) return false;  // Queue full

        // Serialize struct to buffer at head position
        const byteOffset = head * this.structSize;

        this.data.set(new Uint8Array(value.buffer), byteOffset)
        // Release semantics: publish new head after data is written
        Atomics.store(this.view, this.hOff, nextHead);

        // Signal consumer if waiting
        if (signalConsumer) {
            Atomics.add(this.view, this.signalOff, 1);
            Atomics.notify(this.view, this.signalOff, 1);
        }

        return true;
    }

    /**
     * Push multiple structs from an array (batch operation)
     * @param values - Array of structs to enqueue
     * @param length - Optional: number of elements to push (default: values.length)
     * @returns Number of elements successfully pushed (may be < length if queue fills)
     */
    pushBatch(values: readonly Struct<D>[], length?: number, signalConsumer = true): number {
        const len = length ?? values.length;
        if (len === 0) return 0;
        const head = Atomics.load(this.view, this.hOff);
        const tail = Atomics.load(this.view, this.tOff);

        // Calculate available space (1 slot reserved to distinguish full/empty)
        const free = ((tail - head - 1 + this.cap) & this.mask);
        const toWrite = Math.min(len, free);
        if (toWrite === 0) return 0;

        // Copy with wraparound handling
        const toEnd = this.cap - head;
        if (toWrite <= toEnd) {
            // Contiguous write: single segment
            for (let i = 0; i < toWrite; i++)
                this.data.set(new Uint8Array(values[i].buffer), (head + i) * this.structSize)
        } else {
            // Wrapped write: split into two segments
            for (let i = 0; i < toEnd; i++)
                this.data.set(new Uint8Array(values[i].buffer), (head + i) * this.structSize)
            for (let i = 0; i < toWrite - toEnd; i++)
                this.data.set(new Uint8Array(values[toEnd + i].buffer), i * this.structSize)
        }

        Atomics.store(this.view, this.hOff, (head + toWrite) & this.mask);
        if (toWrite > 0 && signalConsumer) {
            Atomics.add(this.view, this.signalOff, toWrite);
            Atomics.notify(this.view, this.signalOff, 1); // Wake one waiter
        }

        return toWrite;
    }
    /**
     * Pop a single struct from the queue
     * @returns Struct plain object or null if queue is empty
     * 
     */
    pop(zeroCopy = false): Struct<D> | null {
        const tail = Atomics.load(this.view, this.tOff);
        const head = Atomics.load(this.view, this.hOff);

        if (head === tail) return null;  // Queue empty

        // Read struct from buffer at tail position
        const byteOffset = tail * this.structSize;
        zeroCopy ? Struct.toView(this.tmp, this.data, byteOffset) : this.tmp.setDataToStruct(this.data, byteOffset);

        // Release: advance tail after data is read
        const nextTail = (tail + 1) & this.mask;
        Atomics.store(this.view, this.tOff, nextTail);

        return this.tmp as Struct<D>;
    }
    /**
     * Pop all available structs, calling callback for each
     * @param fn - Callback receives each struct plain object
     * @returns Number of elements popped
     */
    popAll(fn: (value: Struct<D>) => void, zeroCopy = false): number {
        let tail = Atomics.load(this.view, this.tOff);
        const head = Atomics.load(this.view, this.hOff);
        let count = 0;

        while (tail !== head) {
            const byteOffset = tail * this.structSize;
            zeroCopy ? Struct.toView(this.tmp, this.data, byteOffset) : this.tmp.setDataToStruct(this.data, byteOffset);
            fn(this.tmp);
            tail = (tail + 1) & this.mask;
            count++;
        }

        if (count > 0) {
            Atomics.store(this.view, this.tOff, tail);
        }
        return count;
    }

    waitForData(timeoutMs = 0): boolean {
        const tail = Atomics.load(this.view, this.tOff);
        const head = Atomics.load(this.view, this.hOff);
        if (head !== tail) return true;

        const deadline = timeoutMs > 0 ? Date.now() + timeoutMs : Infinity;

        while (true) {
            const signalVal = Atomics.load(this.view, this.signalOff);

            // Re-check condition BEFORE waiting (critical!)
            if (Atomics.load(this.view, this.hOff) !== Atomics.load(this.view, this.tOff)) {
                return true;
            }

            const remaining = timeoutMs > 0 ? Math.max(0, deadline - Date.now()) : 0;
            const status = Atomics.wait(this.view, this.signalOff, signalVal, remaining);

            if (status === 'timed-out') return false;
            // 'ok' or 'not-equal' -> loop and re-check
        }
    }

    /**
     * Get number of elements currently in the queue
     * Note: Result may be stale by the time you use it in concurrent scenarios
     */
    used(): number {
        const head = Atomics.load(this.view, this.hOff);
        const tail = Atomics.load(this.view, this.tOff);
        return ((head - tail + this.cap) & this.mask);
    }

    /**
     * Get number of free slots available for pushing
     * Note: Result may be stale by the time you use it in concurrent scenarios
     */
    free(): number {
        const head = Atomics.load(this.view, this.hOff);
        const tail = Atomics.load(this.view, this.tOff);
        return ((tail - head - 1 + this.cap) & this.mask);
    }

    /** Get raw SharedArrayBuffer for advanced use (e.g., sharing with workers) */
    buffer(): SharedArrayBuffer {
        return this.sharedBuffer;
    }

    /** Get pre-computed struct size in bytes */
    getStructSize(): number {
        return this.structSize;
    }

    /** Get queue capacity (number of struct slots) */
    getCapacity(): number {
        return this.cap;
    }
}

/**
 * Create a StructQueue if SharedArrayBuffer is available
 * @param opts - Queue configuration options
 * @returns StructQueue instance or null if environment doesn't support SAB
 */
export function createStructQueue<D extends StructDef = StructDef>(
    opts: StructQueueOpts<D>
): StructQueue<D> | undefined {
    if (typeof SharedArrayBuffer === 'undefined') return undefined;
    return new StructQueue<D>(opts);
}
