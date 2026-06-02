import { Screenshot } from "./Screenshot.js";

export class LinuxScreenshot implements Screenshot {
    getDesktopRect() {
        throw new Error("Method not implemented.");
    }
    captureDesktop(): Uint8Array {
        throw new Error("Method not implemented.");
    }
    dispose(): void {
    }
}