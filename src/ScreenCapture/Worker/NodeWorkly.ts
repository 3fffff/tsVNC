import { Endpoint } from "./workly.js";

export interface NodeEndpoint {
  postMessage(message: any, transfer?: readonly any[]): void;
  on(type: string, listener: (...args: any[]) => void): void;
  off?(type: string, listener: (...args: any[]) => void): void;
  removeListener?(type: string, listener: (...args: any[]) => void): void;
  start?: () => void;
  terminate?: () => Promise<number> | void;
  close?: () => void;
}

export function nodeEndpoint(nep: NodeEndpoint): Endpoint {
  const map = new WeakMap<EventListener, (...args: any[]) => void>();

  return {
    postMessage: nep.postMessage.bind(nep),
    addEventListener(type, listener: any) {
      const fn =
        type === 'message'
          ? (data: unknown) => listener({ data })
          : (err: unknown) => listener(err instanceof Error ? err : { error: err });
      map.set(listener, fn);
      nep.on(type, fn);
    },
    removeEventListener(type, listener: any) {
      const fn = map.get(listener);
      if (fn) {
        (nep.off ?? nep.removeListener)?.call(nep, type, fn);
        map.delete(listener);
      }
    },
    start: nep.start?.bind(nep),
    terminate: nep.terminate?.bind(nep),
    close: nep.close?.bind(nep),
  };
}
