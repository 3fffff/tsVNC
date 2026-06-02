import koffi from "koffi"
import { Screenshot } from "./Screenshot.js";

const gdi32 = koffi.load('gdi32.dll');
const user32 = koffi.load('user32.dll');
const shcore = koffi.load('Shcore.dll')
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
    export const SRCCOPY = 0x00CC0020; // BitBlt dwRop parameter
    export const CAPTUREBLT = 0x40000000
    export const BitBlt = gdi32.func('bool BitBlt(HANDLE hObject, int nXDest, int nYDest,int nWidth, int nHeight, HANDLE hObjectSource,int nXSrc, int nYSrc, int dwRop)');
    export const GetDIBits = gdi32.func('int GetDIBits(HANDLE hdc,HANDLE hbm,uint32 start,uint32 cLines, _Inout_ uint8* lpvBits, BITMAPINFO* lpbmi, uint32 usage)')
    export const CreateCompatibleBitmap = gdi32.func('HANDLE CreateCompatibleBitmap(HANDLE hDC, int nWidth,int nHeight)');
    export const CreateCompatibleDC = gdi32.func('HANDLE CreateCompatibleDC(HANDLE hDC)');
    export const DeleteDC = gdi32.func('bool DeleteDC(HANDLE hDC)');
    export const DeleteObject = gdi32.func('bool DeleteObject(HANDLE hObject)');
    export const SelectObject = gdi32.func('HANDLE SelectObject(HANDLE hDC, HANDLE hObject)');
}

/// Helper class containing User32 API functions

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
    export const GetForegroundWindow = user32.func('HANDLE GetForegroundWindow()');
    export const SetProcessDPIAware = user32.func('bool SetProcessDPIAware()');
}

export namespace Shcore {
    export const GetDpiForMonitor = shcore.func('HANDLE GetDpiForMonitor(HANDLE hMonitor, int dpiType, _Out_ uint* dpiX, _Out_ uint* dpiY)');
}

function captureWindowFromDC(hdcSrc: number, windowRect: any, width: number, height: number, hdcDest: any): Uint8Array {
    // create a bitmap we can copy it to,
    const hBitmap = GDI32.CreateCompatibleBitmap(hdcSrc, width, height);
    // select the bitmap object
    const hOld = GDI32.SelectObject(hdcDest, hBitmap);
    // bitblt over
    GDI32.BitBlt(hdcDest, 0, 0, width, height, hdcSrc, windowRect.left, windowRect.top, GDI32.SRCCOPY);
    // Calculate proper stride (row size aligned to 4 bytes)
    const stride = Math.ceil((width * 24) / 32) * 4; // or: ((width * 3 + 3) & ~3)
    const size = stride * height;
    const pixels = new Uint8Array(size);
    const BI_RGB = 0
    const DIB_RGB_COLORS = 0
    const info = { bmiHeader: { biSize: koffi.sizeof(GDI32.BITMAPINFO), biWidth: width, biHeight: height, biPlanes: 1, biBitCount: 24, biCompression: BI_RGB, biSizeImage: size } };
    const result = GDI32.GetDIBits(hdcDest, hBitmap, 0, height, pixels, info, DIB_RGB_COLORS)
    // restore selection
    GDI32.SelectObject(hdcDest, hOld);
    GDI32.DeleteObject(hBitmap);
    const canvas = createCanvas(pixels, width, height)
    return canvas;
}

function createCanvas(pix: Uint8Array, width: number, height: number) {
    const pixels = new Uint8Array(width * height * 4)
    const stride = ((width * 3 + 3) & ~3); // 4-byte aligned
    let idx = 0;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            // Flip Y coordinate only (DIB is bottom-up)
            const srcY = height - 1 - y;
            const pp = srcY * stride + x * 3;  // Use x directly, no flip

            pixels[idx++] = pix[pp + 0];    // Red (BGR→RGB)
            pixels[idx++] = pix[pp + 1];    // Green
            pixels[idx++] = pix[pp + 2];    // Blue
            pixels[idx++] = 255;               // Alpha
        }
    }
    return pixels
}

export class WindowsScreenshot implements Screenshot {
    #handle
    #windowRect: any
    #hdcSrc
    #width
    #height
    #hdcDest

    constructor() {
        User32.SetProcessDPIAware();
        this.#handle = User32.GetDesktopWindow();
        this.#windowRect = {}
        User32.GetWindowRect(this.#handle, this.#windowRect);
        this.#hdcSrc = User32.GetWindowDC(this.#handle);
        // get the size
        this.#width = this.#windowRect.right - this.#windowRect.left;
        this.#height = this.#windowRect.bottom - this.#windowRect.top;
        // create a device context we can copy to
        this.#hdcDest = GDI32.CreateCompatibleDC(this.#hdcSrc);
    }
    captureDesktop(): Uint8Array {
        // get te hDC of the target window
        const img = captureWindowFromDC(this.#hdcSrc, this.#windowRect, this.#width, this.#height, this.#hdcDest);
        return img;
    }
    getDesktopRect(): any {
        return this.#windowRect
    }
    dispose(): void {
        GDI32.DeleteDC(this.#hdcDest);
        User32.ReleaseDC(this.#handle, this.#hdcSrc);
        this.#handle = null
    }
}