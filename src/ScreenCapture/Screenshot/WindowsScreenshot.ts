import koffi from "koffi"
import { Screenshot } from "./Screenshot.js";

const gdi32 = koffi.load('gdi32.dll');
const user32 = koffi.load('user32.dll');
const HANDLE = koffi.pointer('HANDLE', koffi.opaque());

export namespace GDI32 {
    export const RGBQUAD = koffi.struct('RGBQUAD', {
        rgbBlue: 'uint8',
        rgbGreen: 'uint8',
        rgbRed: 'uint8',
        rgbReserved: 'uint8'
    });

    export const BITMAPINFOHEADER = koffi.struct('BITMAPINFOHEADER', {
        biSize: 'uint32',
        biWidth: 'int32',
        biHeight: 'int32',
        biPlanes: 'uint16',
        biBitCount: 'uint16',
        biCompression: 'uint32',
        biSizeImage: 'uint32',
        biXPelsPerMeter: 'int32',
        biYPelsPerMeter: 'int32',
        biClrUsed: 'uint32',
        biClrImportant: 'uint32'
    });

    export const BITMAPINFO = koffi.struct('BITMAPINFO', {
        bmiHeader: 'BITMAPINFOHEADER',
        bmiColors: 'RGBQUAD',
    });

    export const SRCCOPY = 0x00CC0020;
    export const BitBlt = gdi32.func('bool BitBlt(HANDLE hObject, int nXDest, int nYDest, int nWidth, int nHeight, HANDLE hObjectSource, int nXSrc, int nYSrc, int dwRop)');
    export const GetDIBits = gdi32.func('int GetDIBits(HANDLE hdc, HANDLE hbm, uint32 start, uint32 cLines, _Inout_ uint8* lpvBits, BITMAPINFO* lpbmi, uint32 usage)');
    export const CreateCompatibleBitmap = gdi32.func('HANDLE CreateCompatibleBitmap(HANDLE hDC, int nWidth, int nHeight)');
    export const CreateCompatibleDC = gdi32.func('HANDLE CreateCompatibleDC(HANDLE hDC)');
    export const DeleteDC = gdi32.func('bool DeleteDC(HANDLE hDC)');
    export const DeleteObject = gdi32.func('bool DeleteObject(HANDLE hObject)');
    export const SelectObject = gdi32.func('HANDLE SelectObject(HANDLE hDC, HANDLE hObject)');
}

export namespace User32 {
    export const RECT = koffi.struct('RECT', {
        left: 'int32_t',
        top: 'int32_t',
        right: 'int32_t',
        bottom: 'int32_t'
    });

    export const GetDC = user32.func('HANDLE GetDC(HANDLE hWnd)');
    export const GetDesktopWindow = user32.func('HANDLE GetDesktopWindow()');
    export const GetWindowDC = user32.func('HANDLE GetWindowDC(HANDLE hWnd)');
    export const ReleaseDC = user32.func('HANDLE ReleaseDC(HANDLE hWnd, HANDLE hDC)');
    export const GetWindowRect = user32.func('int GetWindowRect(HANDLE hWnd, _Out_ RECT* rect)');
    export const SetProcessDPIAware = user32.func('bool SetProcessDPIAware()');
}

export class WindowsScreenshot implements Screenshot {
    #handle: any;
    #windowRect: any;
    #hdcSrc: any;
    #width: number;
    #height: number;
    #hdcDest: any;

    #outputBuffer: Uint8Array;
    #gdiBitmapInfo: any;
    #hBitmap: any

    constructor() {
        User32.SetProcessDPIAware();
        this.#handle = User32.GetDesktopWindow();
        this.#windowRect = {};
        User32.GetWindowRect(this.#handle, this.#windowRect);
        this.#hdcSrc = User32.GetWindowDC(this.#handle);

        this.#width = this.#windowRect.right - this.#windowRect.left;
        this.#height = this.#windowRect.bottom - this.#windowRect.top;
        this.#hdcDest = GDI32.CreateCompatibleDC(this.#hdcSrc);

        const totalSize = this.#width * this.#height * 4;
        this.#outputBuffer = new Uint8Array(totalSize);

        this.#gdiBitmapInfo = {
            bmiHeader: {
                biSize: koffi.sizeof(GDI32.BITMAPINFOHEADER),
                biWidth: this.#width,
                biHeight: -this.#height, //rotate image
                biPlanes: 1,
                biBitCount: 32,        
                biCompression: 0,        // BI_RGB
                biSizeImage: totalSize,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0
            }
        };
        this.#hBitmap = GDI32.CreateCompatibleBitmap(this.#hdcSrc, this.#width, this.#height);
    }

    captureDesktop(): Uint8Array {

        const hOld = GDI32.SelectObject(this.#hdcDest, this.#hBitmap);

        GDI32.BitBlt(this.#hdcDest, 0, 0, this.#width, this.#height, this.#hdcSrc, this.#windowRect.left, this.#windowRect.top, GDI32.SRCCOPY);

        GDI32.GetDIBits(this.#hdcDest, this.#hBitmap, 0, this.#height, this.#outputBuffer, this.#gdiBitmapInfo, 0);

        GDI32.SelectObject(this.#hdcDest, hOld);

        return this.#outputBuffer.slice();
    }

    getDesktopRect(): any {
        return this.#windowRect;
    }

    dispose(): void {
        GDI32.DeleteDC(this.#hdcDest);
        User32.ReleaseDC(this.#handle, this.#hdcSrc);
        GDI32.DeleteObject(this.#hBitmap);
        this.#handle = null;
        this.#outputBuffer = null as any;
    }
}
