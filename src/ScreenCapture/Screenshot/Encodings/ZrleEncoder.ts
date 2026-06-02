import { Deflate, constants } from 'node:zlib';

export class ZrleEncoder {
  private stream: Deflate;
  private streamChunks: Buffer[] = [];
  private payloadBuffer: Uint8Array;

  constructor(maxWidth: number = 4096, maxHeight: number = 2160) {
    // Persistent Zlib stream (Level 6 is a good balance for ZRLE)
    this.stream = new Deflate({ level: 6 });
    
    // Attach listeners ONCE to prevent memory leaks
    this.stream.on('data', (chunk: Buffer) => {
      this.streamChunks.push(chunk);
    });
    this.stream.on('error', (err) => {
      console.error('[ZrleEncoder] Zlib stream error:', err);
    });

    // Pre-allocate buffer for uncompressed tile data
    const maxTilesX = Math.ceil(maxWidth / 64);
    const maxTilesY = Math.ceil(maxHeight / 64);
    const maxUncompressedSize = maxWidth * maxHeight * 3 + maxTilesX * maxTilesY;
    this.payloadBuffer = new Uint8Array(maxUncompressedSize);
  }

  async encode(rgbaPixels: Uint8Array, width: number, height: number): Promise<Uint8Array> {
    // 1. Generate uncompressed ZRLE payload (all tiles)
    const offset = this.generateZrlePayload(rgbaPixels, width, height);

    // Zero-copy view of the generated payload
    const dataToCompress = new Uint8Array(
      this.payloadBuffer.buffer, 
      this.payloadBuffer.byteOffset, 
      offset
    );

    // 2. Compress using persistent stream with Z_SYNC_FLUSH
    const compressed = await this.compressWithSyncFlush(dataToCompress);

    // 3. Format final RFB ZRLE rectangle payload: [4-byte length] [compressed data]
    const output = new Uint8Array(4 + compressed.length);
    const view = new DataView(output.buffer);
    view.setUint32(0, compressed.length, false); // Big-endian length
    output.set(compressed, 4);

    return output;
  }

  private generateZrlePayload(rgbaPixels: Uint8Array, width: number, height: number): number {
    // Dynamic resize if screen resolution exceeds initial allocation
    const maxTilesX = Math.ceil(width / 64);
    const maxTilesY = Math.ceil(height / 64);
    const requiredSize = width * height * 3 + maxTilesX * maxTilesY;
    
    if (this.payloadBuffer.length < requiredSize) {
      this.payloadBuffer = new Uint8Array(requiredSize);
    }

    let offset = 0;

    // Process 64x64 tiles
    for (let tileY = 0; tileY < height; tileY += 64) {
      for (let tileX = 0; tileX < width; tileX += 64) {
        const tw = Math.min(64, width - tileX);
        const th = Math.min(64, height - tileY);
        
        const uniqueColors = new Map<number, number>();
        const palette: number[] = [];
        let isSolid = true;
        let firstColorKey = -1;
        
        // Analyze tile pixels
        for (let y = 0; y < th; y++) {
          for (let x = 0; x < tw; x++) {
            const srcIdx = ((tileY + y) * width + (tileX + x)) * 4;
            const r = rgbaPixels[srcIdx];
            const g = rgbaPixels[srcIdx + 1];
            const b = rgbaPixels[srcIdx + 2];
            const key = (r << 16) | (g << 8) | b;
            
            if (firstColorKey === -1) firstColorKey = key;
            else if (key !== firstColorKey) isSolid = false;
            
            if (!uniqueColors.has(key)) {
              uniqueColors.set(key, uniqueColors.size);
              if (uniqueColors.size <= 16) {
                palette.push(r, g, b);
              }
            }
          }
        }
        
        // Choose Sub-encoding
        if (isSolid) {
          // Sub-encoding 1: Solid
          this.payloadBuffer[offset++] = 1;
          this.payloadBuffer[offset++] = (firstColorKey >> 16) & 0xFF; // R
          this.payloadBuffer[offset++] = (firstColorKey >> 8) & 0xFF;  // G
          this.payloadBuffer[offset++] = firstColorKey & 0xFF;         // B
        } 
        else if (uniqueColors.size <= 16) {
          // Sub-encoding 2-16: Packed Palette
          const numColors = uniqueColors.size;
          this.payloadBuffer[offset++] = numColors;
          
          // Write Palette (CPIXELs)
          for (let i = 0; i < numColors * 3; i++) {
            this.payloadBuffer[offset++] = palette[i];
          }
          
          // Write Packed Indices
          if (numColors === 2) this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 1);
          else if (numColors <= 4) this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 2);
          else this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 4);
          
          // Update offset based on packed bytes
          const bitsPerPixel = numColors === 2 ? 1 : (numColors <= 4 ? 2 : 4);
          const rowBytes = Math.ceil((tw * bitsPerPixel) / 8);
          offset += rowBytes * th;
        } 
        else {
          // Sub-encoding 0: Raw
          this.payloadBuffer[offset++] = 0;
          for (let y = 0; y < th; y++) {
            for (let x = 0; x < tw; x++) {
              const srcIdx = ((tileY + y) * width + (tileX + x)) * 4;
              this.payloadBuffer[offset++] = rgbaPixels[srcIdx];     // R
              this.payloadBuffer[offset++] = rgbaPixels[srcIdx + 1]; // G
              this.payloadBuffer[offset++] = rgbaPixels[srcIdx + 2]; // B
            }
          }
        }
      }
    }
    return offset;
  }

  private packBits(
    startOffset: number, tw: number, th: number, tileX: number, tileY: number, 
    width: number, rgbaPixels: Uint8Array, uniqueColors: Map<number, number>, bitsPerPixel: number
  ) {
    let offset = startOffset;
    for (let y = 0; y < th; y++) {
      let currentByte = 0;
      let bitsInByte = 0;
      for (let x = 0; x < tw; x++) {
        const srcIdx = ((tileY + y) * width + (tileX + x)) * 4;
        const key = (rgbaPixels[srcIdx] << 16) | (rgbaPixels[srcIdx + 1] << 8) | rgbaPixels[srcIdx + 2];
        const idx = uniqueColors.get(key)!;
        
        const shift = (8 - bitsPerPixel) - bitsInByte;
        currentByte |= ((idx & ((1 << bitsPerPixel) - 1)) << shift);
        bitsInByte += bitsPerPixel;
        
        if (bitsInByte === 8) {
          this.payloadBuffer[offset++] = currentByte;
          currentByte = 0;
          bitsInByte = 0;
        }
      }
      if (bitsInByte > 0) {
        this.payloadBuffer[offset++] = currentByte; // Padded with zeros
      }
    }
  }

  private compressWithSyncFlush(data: Uint8Array): Promise<Buffer> {
    return new Promise((resolve) => {
      this.streamChunks.length = 0;
      this.stream.write(data);
      // Z_SYNC_FLUSH pushes bytes without ending the stream or adding Adler-32 checksum
      this.stream.flush(constants.Z_SYNC_FLUSH, () => {
        resolve(Buffer.concat(this.streamChunks));
        this.streamChunks.length = 0;
      });
    });
  }
}