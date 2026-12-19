import { Deflate, constants, createDeflate } from 'node:zlib';

export class ZrleEncoder {
  private stream: Deflate;
  private streamChunks: Buffer[] = [];
  private payloadBuffer: Uint8Array;

  constructor(maxWidth: number = 4096, maxHeight: number = 2160) {
    this.stream = createDeflate({ level: 2 });

    this.stream.on('data', (chunk: Buffer) => {
      this.streamChunks.push(chunk);
    });
    this.stream.on('error', (err) => {
      console.error('[ZrleEncoder] Zlib stream error:', err);
    });

    const maxTilesX = Math.ceil(maxWidth / 64);
    const maxTilesY = Math.ceil(maxHeight / 64);
    const maxUncompressedSize = maxWidth * maxHeight * 3 + maxTilesX * maxTilesY;
    this.payloadBuffer = new Uint8Array(maxUncompressedSize);
  }

  private generateZrlePayload(rgbaPixels: Uint8Array, width: number, height: number): number {
    const maxTilesX = Math.ceil(width / 64);
    const maxTilesY = Math.ceil(height / 64);
    const requiredSize = width * height * 3 + maxTilesX * maxTilesY;

    if (this.payloadBuffer.length < requiredSize) {
      this.payloadBuffer = new Uint8Array(requiredSize);
    }

    let offset = 0;

    // Кусок кода полностью возвращен к вашему оригинальному рабочему варианту
    for (let tileY = 0; tileY < height; tileY += 64) {
      for (let tileX = 0; tileX < width; tileX += 64) {
        const tw = Math.min(64, width - tileX);
        const th = Math.min(64, height - tileY);

        const uniqueColors = new Map<number, number>();
        const palette: number[] = [];
        let isSolid = true;
        let firstColorKey = -1;

        for (let y = 0; y < th; y++) {
          for (let x = 0; x < tw; x++) {
            const srcIdx = ((tileY + y) * width + (tileX + x)) * 4;

            // ВЕРНУЛИ ВАШ ИСХОДНЫЙ ВАРИАНТ (Прямое чтение байт)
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

        if (isSolid) {
          this.payloadBuffer[offset++] = 1;
          this.payloadBuffer[offset++] = (firstColorKey >> 16) & 0xFF; // R
          this.payloadBuffer[offset++] = (firstColorKey >> 8) & 0xFF;  // G
          this.payloadBuffer[offset++] = firstColorKey & 0xFF;         // B
        }
        else if (uniqueColors.size <= 16) {
          const numColors = uniqueColors.size;
          this.payloadBuffer[offset++] = numColors;

          for (let i = 0; i < numColors * 3; i++) {
            this.payloadBuffer[offset++] = palette[i];
          }

          if (numColors === 2) this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 1);
          else if (numColors <= 4) this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 2);
          else this.packBits(offset, tw, th, tileX, tileY, width, rgbaPixels, uniqueColors, 4);

          const bitsPerPixel = numColors === 2 ? 1 : (numColors <= 4 ? 2 : 4);
          const rowBytes = Math.ceil((tw * bitsPerPixel) / 8);
          offset += rowBytes * th;
        }
        else {
          this.payloadBuffer[offset++] = 0;
          for (let y = 0; y < th; y++) {
            for (let x = 0; x < tw; x++) {
              const srcIdx = ((tileY + y) * width + (tileX + x)) * 4;
              // ВЕРНУЛИ ВАШ ИСХОДНЫЙ ВАРИАНТ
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
        const trueKey = (rgbaPixels[srcIdx] << 16) | (rgbaPixels[srcIdx + 1] << 8) | rgbaPixels[srcIdx + 2];
        const idx = uniqueColors.get(trueKey)!;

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
        this.payloadBuffer[offset++] = currentByte;
      }
    }
  }

  async encode(
    rgbaPixels: Uint8Array,
    width: number,
    height: number,
    x = 0,
    y = 0,
  ): Promise<Uint8Array> {
    const offset = this.generateZrlePayload(rgbaPixels, width, height);

    const dataToCompress = new Uint8Array(
      this.payloadBuffer.buffer,
      this.payloadBuffer.byteOffset,
      offset,
    );

    const compressed = await this.compressWithSyncFlush(dataToCompress);

    // 12 (rect header) + 4 (payload length) + zlib
    const output = new Uint8Array(16 + compressed.length);
    const view = new DataView(output.buffer);

    view.setUint16(0, x);
    view.setUint16(2, y);
    view.setUint16(4, width);
    view.setUint16(6, height);
    view.setInt32(8, 16);                          // encoding-type = ZRLE
    view.setUint32(12, compressed.length, false);  // big-endian длина payload

    output.set(compressed, 16);
    return output;
  }

  private compressWithSyncFlush(data: Uint8Array): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      this.streamChunks.length = 0;

      const onError = (err: Error) => {
        this.stream.off('error', onError);
        reject(err);
      };
      this.stream.once('error', onError);

      // Ждём, пока stream полностью примет и переварит все 6 МБ data
      this.stream.write(data, () => {
        // И только ПОСЛЕ полной записи вызываем Z_SYNC_FLUSH
        this.stream.flush(constants.Z_SYNC_FLUSH, () => {
          this.stream.off('error', onError);
          const result = Buffer.concat(this.streamChunks);
          this.streamChunks.length = 0;
          resolve(result);
        });
      });
    });
  }
}
