
export type OpType = 'apply' | 'get' | 'set' | 'construct';

export type Endpoint = {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message' | 'error' | 'messageerror', fn: (e: any) => void): void;
  removeEventListener?(type: 'message' | 'error' | 'messageerror', fn: (e: any) => void): void;
  start?(): void;
  terminate?(): void;
  close?(): void;
  oURL?: string;
};

export type RemoteNode<T> = (T extends abstract new (...args: infer A) => infer R
  ? new (...args: A) => Promise<Remote<R>>
  : T extends (...args: infer A) => infer R
  ? (...args: A) => Promise<Awaited<R>>
  : { [K in keyof T]: RemoteNode<T[K]> }) & {
    $get(): Promise<Awaited<T>>;
    $set(value: Awaited<T>): Promise<boolean>;
  };

export type Remote<T> = RemoteNode<T> & { destroy(): void };

export function transfer<T extends Transferable | ArrayBufferView | SharedArrayBuffer>(value: T): T {
  return { __transfer: true, value } as unknown as T;
}

function isTransferable(v: unknown): v is Transferable {
  if (typeof v !== 'object' || v === null) return false;
  const c = (v as any).constructor;
  if (c === Object || c === Array || c === undefined) return false;
  switch (Object.prototype.toString.call(v)) {
    case '[object ArrayBuffer]':
    case '[object OffscreenCanvas]':
    case '[object ImageBitmap]':
    case '[object MessagePort]':
    case '[object ReadableStream]':
    case '[object WritableStream]':
    case '[object TransformStream]':
      return true;
    default:
      return false;
  }
}

function shouldProxy(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;

  let proto = Object.getPrototypeOf(v);
  if (proto === null || proto === Object.prototype) return false;

  while (proto && proto !== Object.prototype) {
    const ctor = proto.constructor;
    if (ctor && (globalThis as any)[ctor.name] === ctor) return false;

    const hasBehavior = Object.getOwnPropertyNames(proto).some((k) => {
      if (k === 'constructor') return false;
      const desc = Object.getOwnPropertyDescriptor(proto, k);
      return typeof desc?.value === 'function' || typeof desc?.get === 'function' || typeof desc?.set === 'function';
    });
    if (hasBehavior) return true;

    proto = Object.getPrototypeOf(proto);
  }

  return false;
}

/**
* recursive expansion and transformation of a tree (consisting of arrays and simple structures) using a "copy-on-write" approach:
* only those branches in which at least one node has changed are copied.
*
* @example
* // pack:
* // { id: 1, cb: fn, buf: transfer(view) }  -->  { id: 1, cb: { __port: MessagePort }, buf: view } (+ [port2, buffer] to transferList)
*
* // unpack:
* // { id: 1, cb: { __port: MessagePort }, buf: view }  -->  { id: 1, cb: RemoteProxy(fn), buf: view }
*/
function mapTree(item: any, fn: (v: any) => any): any {
  if (!item || (typeof item !== 'object' && typeof item !== 'function')) return item;
  const mapped = fn(item);
  if (mapped !== item) return mapped;
  if (Array.isArray(item) || item.constructor === Object) {
    let copy: any;
    for (const k of Object.keys(item)) {
      const res = mapTree(item[k], fn);
      if (res !== item[k]) (copy ??= Array.isArray(item) ? item.slice() : { ...item })[k] = res;
    }
    return copy || item;
  }
  return item;
}

class WorklyChannel {
  private destroyed = false;
  private cbs = new Map<string, [(v: any) => void, (e: any) => void]>();
  private targets = new Map<string, any>();
  private gc: any;
  private FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
  private getID = (tag: 'cb' | 'fn') => `${Date.now()}-${Math.random().toString(36).slice(2)}${tag}`;

  constructor(private ep: Endpoint, root?: any) {
    if (root !== undefined) this.targets.set('root', Promise.resolve(root));
    const FR = (globalThis as any).FinalizationRegistry;
    this.gc = FR ? new FR((id: string) => !this.destroyed && this.safePost({ tid: id, op: 'free' })) : null;
    ep.addEventListener('message', this.onMsg);
    ep.addEventListener('error', this.onErr);
    ep.addEventListener('messageerror', this.onErr);
    ep.start?.();
  }

  private safePost(msg: any, list?: Transferable[]) {
    const unique = list?.length ? [...new Set(list)] : undefined;
    unique ? this.ep.postMessage(msg, unique) : this.ep.postMessage(msg);
  }

  private addFunctionToTarget(obj: any) {
    const id = this.getID('fn');
    this.targets.set(id, obj);
    return { __ref: id };
  }

  private pack = (item: unknown, list: Transferable[]) => mapTree(item, (v) => {
    if (isTransferable(v)) return list.push(v), v;
    if (v && typeof v === 'object' && (v as any).__transfer === true) {
      const tr = ArrayBuffer.isView(v.value) ? v.value.buffer : v.value;
      if (isTransferable(tr)) list.push(tr);
      return v.value;
    }
    return typeof v === 'function' || shouldProxy(v) ? this.addFunctionToTarget(v) : v;
  });

  private unpack = (item: unknown) => mapTree(item, (v) => {
    if (v && typeof v === 'object' && typeof v.__ref === 'string') {
      const p = _proxy(this, v.__ref);
      this.gc?.register(p, v.__ref);
      return p;
    }
    return v;
  });

  private onMsg = async ({ data }: MessageEvent<any>) => {
    if (!data) return;
    if (this.ep.oURL) { URL.revokeObjectURL(this.ep.oURL); delete this.ep.oURL; }
    if (data.op) {
      const list: Transferable[] = [];
      try {
        if (data.op === 'free') {
          this.targets.delete(data.tid);
          return;
        }

        const keys: string[] = data.path ?? [];
        if (keys.some((k) => this.FORBIDDEN.has(k))) {
          throw new Error(`Forbidden property access: ${keys.join('.')}`);
        }

        let parent = await this.targets.get(data.tid);
        if (parent === undefined) {
          throw new Error(`Target "${data.tid}" not found`);
        }

        for (let i = 0; i < keys.length - 1; i++) {
          parent = parent?.[keys[i]];
        }

        const last = keys.at(-1);
        const target = last !== undefined ? parent?.[last] : parent;
        const args = data.args ? this.unpack(data.args) : [];

        let rawRes: any;
        switch (data.op) {
          case 'get':
            rawRes = target;
            break;

          case 'set':
            if (!parent || last === undefined) {
              throw new Error('Cannot set root target directly');
            }
            parent[last] = args[0];
            rawRes = true;
            break;

          case 'apply':
            if (typeof target !== 'function') {
              throw new TypeError(`"${keys.join('.') || data.tid}" is not a function`);
            }
            rawRes = await target.apply(last !== undefined ? parent : undefined, args);
            break;

          case 'construct':
            if (typeof target !== 'function') {
              throw new TypeError(`"${keys.join('.') || data.tid}" is not a constructor`);
            }
            rawRes = this.addFunctionToTarget(new target(...args));
            break;
        }

        const value = this.pack(rawRes, list);
        this.safePost({ id: data.id, value }, list);
      } catch (e) {
        const error = e instanceof Error
          ? { name: e.name, message: e.message, stack: e.stack }
          : { name: 'Error', message: String(e) };
        this.safePost({ id: data.id, error });
      }
    } else {
      const cb = data.id && this.cbs.get(data.id);
      if (!cb) return;
      this.cbs.delete(data.id);
      if (data.error != null) {
        const d = data.error;
        const err = new Error(typeof d === 'string' ? d : d.message);
        if (typeof d === 'object') { err.name = d.name || 'Error'; if (d.stack) err.stack = d.stack; }
        return cb[1](err);
      }
      cb[0](this.unpack(data.value));
    }
  };

  private onErr = (e: any) => this.destroy(new Error(e?.message || e?.error?.message || 'Worker error'));

  call<T>(tid: string, op: OpType, path: string[], rawArgs?: unknown[]): Promise<T> {
    if (this.destroyed) return Promise.reject(new Error('Workly destroyed'));
    const id = this.getID('cb');
    return new Promise<T>((resolve, reject) => {
      this.cbs.set(id, [resolve, reject]);
      try {
        const list: Transferable[] = [];
        this.safePost({ id, tid, path, args: rawArgs?.map((a) => this.pack(a, list)), op }, list);
      } catch (err) { this.cbs.delete(id); reject(err); }
    });
  }

  destroy = (err = new Error('Worker terminated')) => {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.ep.oURL) { URL.revokeObjectURL(this.ep.oURL); delete this.ep.oURL; }
    this.cbs.forEach(([, rej]) => rej(err));
    this.cbs.clear();
    this.targets.clear();
    (['message', 'error', 'messageerror'] as const).forEach((t) =>
      this.ep.removeEventListener?.(t, t === 'message' ? this.onMsg : this.onErr)
    );
    this.ep.close?.();
    (this.ep.terminate?.() as any)?.catch?.(() => { });
  };
}

function _proxy<T = any>(ch: WorklyChannel, tid = 'root', path: string[] = []): T {
  const cache = new Map<string, any>();
  const CAP = 64;
  return new Proxy(function () { } as any, {
    get(_, prop: string | symbol) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === 'destroy' && tid === 'root' && !path.length) return ch.destroy;
      if (prop === '$get') return () => ch.call(tid, 'get', path);
      if (prop === '$set') return (v: unknown) => ch.call(tid, 'set', path, [v]);
      let hit = cache.get(prop);
      if (hit) { cache.delete(prop); cache.set(prop, hit); return hit; }
      hit = _proxy(ch, tid, [...path, prop]);
      cache.set(prop, hit);
      if (cache.size > CAP) cache.delete(cache.keys().next().value!);
      return hit;
    },
    set(_, prop: string, val: any) {
      if (typeof prop !== 'symbol') ch.call(tid, 'set', [...path, prop], [val]).catch((e) => console.error('[workly]', e));
      return true;
    },
    apply: (_, __, args) => ch.call(tid, 'apply', path, args),
    construct: (_, args) => ch.call(tid, 'construct', path, args),
  }) as T;
}

export function proxy<T = any>(target: string | URL | Function | Endpoint): Remote<T> {
  let w: Endpoint;
  if (typeof target === 'string' || target instanceof URL) {
    w = new Worker(target, { type: 'module' });
  } else if (typeof target === 'function') {
    const deps = [transfer, isTransferable, mapTree, WorklyChannel, shouldProxy, _proxy, expose].map(String).join('\n');
    const isClass = /^\s*class[\s{]/.test(Function.prototype.toString.call(target));
    const url = URL.createObjectURL(
      new Blob([`${deps}\nexpose(Promise.resolve().then(() => (${target})${isClass ? '' : '()'}));`], { type: 'application/javascript' })
    );
    w = Object.assign(new Worker(url, { type: 'module' }), { oURL: url });
  } else {
    w = target;
  }
  return _proxy<Remote<T>>(new WorklyChannel(w));
}

export function expose(target: any, ep: Endpoint = globalThis as unknown as Endpoint): () => void {
  return new WorklyChannel(ep, target).destroy;
}
export const Workly = { proxy, expose, transfer };