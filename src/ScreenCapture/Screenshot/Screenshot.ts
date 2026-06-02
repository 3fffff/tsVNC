export enum Encoding {
    //encodings
    RawEncoding = 0,  //working
    CopyRectEncoding = 1,  //working
    RreEncoding = 2,  //working
    CoRreEncoding = 4,  //error
    HextileEncoding = 5,  //working
    ZrleEncoding = 16, //working
    ZlibEncoding = 6, //working
}

export interface Screenshot {
    captureDesktop(): Uint8Array;
    getDesktopRect(): any
    dispose(): void
}