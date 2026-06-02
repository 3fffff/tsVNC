export const TYPES = {
    int8: { bytes: 1, signed: true, float: false },
    uint8: { bytes: 1, signed: false, float: false },
    int16: { bytes: 2, signed: true, float: false },
    uint16: { bytes: 2, signed: false, float: false },
    int32: { bytes: 4, signed: true, float: false },
    uint32: { bytes: 4, signed: false, float: false },
    int64: { bytes: 8, signed: true, float: false },
    uint64: { bytes: 8, signed: false, float: false },
    float32: { bytes: 4, signed: false, float: true },
    float64: { bytes: 8, signed: false, float: true },
} as const;

export type TypeName = keyof typeof TYPES;
export type FieldDef = readonly [TypeName] | readonly [TypeName, number];
export type StructDef = Record<string, FieldDef>;

export class Struct<T extends StructDef = StructDef> {
    #buffer: ArrayBuffer | SharedArrayBuffer;
    #view: DataView;
    #definition: T;
    #pack: number;
    #le: boolean;
    #offsets: Record<keyof T, number>;
    size: number;

    constructor(def: T, pack?: number, le?: boolean, buffer?: ArrayBuffer | SharedArrayBuffer) {
        this.#definition = def;
        this.#pack = pack ?? 1;
        this.#le = le ?? true;

        // Calculate layout once - returns both size and offsets
        const { size, offsets } = Struct.#calcLayout(def, this.#pack);
        this.#buffer = buffer ?? new ArrayBuffer(size);
        this.#view = new DataView(this.#buffer);
        this.#offsets = offsets as Record<keyof T, number>;
        this.size = size;
        this.#build();
    }

    static #calcLayout(def: StructDef, pack = 1): { size: number; offsets: Record<string, number> } {
        let offset = 0;
        const packLimit = pack === 0 ? 8 : Math.min(pack, 8);
        const offsets: Record<string, number> = {};
        let maxAlign = 1;

        for (const [name, [typeName, cnt = 1]] of Object.entries(def)) {
            const info = TYPES[typeName as TypeName];
            if (!info) continue;

            const fieldAlign = pack === 1 ? 1 : Math.min(info.bytes, packLimit);
            offset = Math.ceil(offset / fieldAlign) * fieldAlign;
            offsets[name] = offset;

            maxAlign = Math.max(maxAlign, fieldAlign);
            offset += info.bytes * cnt;
        }

        // Final struct padding
        if (pack > 1) {
            const structAlign = Math.min(maxAlign, packLimit);
            offset = Math.ceil(offset / structAlign) * structAlign;
        }

        return { size: offset, offsets };
    }

    //  binds property accessors
    #build() {
        for (const [name, [typeName, cnt = 1]] of Object.entries(this.#definition)) {
            const info = TYPES[typeName as TypeName];
            if (!info) continue;

            const fieldOffset = this.#offsets[name as keyof T];
            const fieldCount = cnt;
            const fieldInfo = info;
            const fieldName = name;

            Object.defineProperty(this, fieldName, {
                enumerable: true,
                configurable: true,
                get: () => fieldCount === 1
                    ? this.#get(fieldOffset, fieldInfo)
                    : this.#getArray(fieldOffset, fieldInfo, fieldCount),
                set: (v) => fieldCount === 1
                    ? this.#set(fieldOffset, fieldInfo, v)
                    : this.#setArray(fieldOffset, fieldInfo, fieldCount, v),
            });
        }
    }

    #get(off: number, info: any): number | bigint {
        const { bytes, signed, float } = info;
        if (bytes === 1) return signed ? this.#view.getInt8(off) : this.#view.getUint8(off);
        if (bytes === 2) return signed ? this.#view.getInt16(off, this.#le) : this.#view.getUint16(off, this.#le);
        if (bytes === 4) return float
            ? this.#view.getFloat32(off, this.#le)
            : (signed ? this.#view.getInt32(off, this.#le) : this.#view.getUint32(off, this.#le));
        if (bytes === 8) return float
            ? this.#view.getFloat64(off, this.#le)
            : (signed ? this.#view.getBigInt64(off, this.#le) : this.#view.getBigUint64(off, this.#le));
        throw new Error(`Unsupported size: ${bytes}`);
    }

    #set(off: number, info: any, val: number | bigint) {
        const { bytes, signed, float } = info;
        if (bytes === 1) signed ? this.#view.setInt8(off, val as number) : this.#view.setUint8(off, val as number);
        else if (bytes === 2) signed ? this.#view.setInt16(off, val as number, this.#le) : this.#view.setUint16(off, val as number, this.#le);
        else if (bytes === 4) float
            ? this.#view.setFloat32(off, val as number, this.#le)
            : (signed ? this.#view.setInt32(off, val as number, this.#le) : this.#view.setUint32(off, val as number, this.#le));
        else if (bytes === 8) float
            ? this.#view.setFloat64(off, Number(val), this.#le)
            : (signed ? this.#view.setBigInt64(off, BigInt(val), this.#le) : this.#view.setBigUint64(off, BigInt(val), this.#le));
        else throw new Error(`Unsupported size: ${bytes}`);
    }

    #getArray(off: number, info: any, cnt: number) {
        const bytes = info.bytes;
        let Ctor: any;
        if (bytes === 1) Ctor = info.signed ? Int8Array : Uint8Array;
        else if (bytes === 2) Ctor = info.signed ? Int16Array : Uint16Array;
        else if (bytes === 4) Ctor = info.float ? Float32Array : (info.signed ? Int32Array : Uint32Array);
        else if (bytes === 8) Ctor = info.float ? Float64Array : (info.signed ? BigInt64Array : BigUint64Array);
        else throw new Error(`Unsupported byte size: ${bytes}`);
        return new Ctor(this.#buffer, off, cnt);
    }

    #setArray(off: number, info: any, cnt: number, val: any) {
        this.#getArray(off, info, cnt).set(ArrayBuffer.isView(val) || Array.isArray(val) ? val : [val]);
    }

    copyBufferFromStruct(buffer: Uint8Array, offset: number) {
        buffer.set(new Uint8Array(this.#buffer), offset);
    }

    setDataToStruct(buffer: Uint8Array, offset: number) {
        new Uint8Array(this.#buffer).set(buffer.subarray(offset, offset + this.#buffer.byteLength));
    }

    clone() {
        const c = new Struct(this.#definition, this.#pack, this.#le);
        new Uint8Array(c.#buffer).set(new Uint8Array(this.#buffer));
        return c;
    }

    get byteLength() { return this.#buffer.byteLength; }
    get buffer() { return this.#buffer; }

    static toView(v: Struct, externalBuffer?: Uint8Array, byteOffset?: number): boolean {
        if (externalBuffer && byteOffset !== undefined) {
            v.#buffer = externalBuffer.buffer;
            v.#view = new DataView(v.#buffer, externalBuffer.byteOffset + byteOffset);
            return true;
        }
        return false;
    }
    static size(def: StructDef, pack = 1): number {
        let off = 0, align = pack || 1;
        for (const [, [type, cnt = 1]] of Object.entries(def)) {
            const info = TYPES[type as TypeName];
            if (!info) return 0;
            align = Math.max(info.bytes, align);
            off = Math.ceil(off / align) * align + info.bytes * cnt;
        }
        return off;
    }
}