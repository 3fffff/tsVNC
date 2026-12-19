export class HextileEncoder {
  #tileSize = 16;
  #outputBuffer: Uint8Array | null = null;

  // RFB 3.8 Hextile Subencoding Flags
  static readonly RAW = 0x01;
  static readonly BACKGROUND_SPECIFIED = 0x02;
  static readonly FOREGROUND_SPECIFIED = 0x04;
  static readonly ANY_SUBRECTS = 0x08;
  static readonly SUBRECTS_COLOURED = 0x10;

  /**
   * Writes a 32-bit color in Little-Endian format matching your #bufferFormat:
   * [B, G, R, 0x00]
   */
  #writeColor32(out: Uint8Array, offset: number, r: number, g: number, b: number): number {
    out[offset] = b;
    out[offset + 1] = g;
    out[offset + 2] = r;
    out[offset + 3] = 0x00;
    return offset + 4;
  }

  encode(pixels: Uint8Array, width: number, height: number, bytesPerPixel: number = 4): Uint8Array {
    const tileSize = this.#tileSize;
    const tilesX = Math.ceil(width / tileSize);
    const tilesY = Math.ceil(height / tileSize);

    const headerSize = 12;
    const maxBytesPerTile = 1 + (tileSize * tileSize * 4);
    const estimatedSize = headerSize + (tilesX * tilesY * maxBytesPerTile);

    if (!this.#outputBuffer || this.#outputBuffer.length < estimatedSize) {
      this.#outputBuffer = new Uint8Array(estimatedSize);
    }

    const out = this.#outputBuffer;
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

    // Пишем 12-байтный заголовок в позиции 0..11
    view.setUint16(0, 0);      // x = 0
    view.setUint16(2, 0);      // y = 0
    view.setUint16(4, width);  // width
    view.setUint16(6, height); // height
    view.setInt32(8, 5);       // encoding = 5 (Hextile)

    // Начинаем писать тайлы ПОСЛЕ заголовка (с 12-го байта)
    let offset = headerSize;

    for (let ty = 0; ty < tilesY; ty++) {
      for (let tx = 0; tx < tilesX; tx++) {
        const tileX = tx * tileSize;
        const tileY = ty * tileSize;
        const tileW = Math.min(tileSize, width - tileX);
        const tileH = Math.min(tileSize, height - tileY);

        offset = this.#encodeTile(out, offset, pixels, width, bytesPerPixel, tileX, tileY, tileW, tileH);
      }
    }

    // Возвращаем буфер целиком: 12 байт заголовка + все тайлы (и копируем через slice для безопасности воркера)
    return out.slice(0, offset);
  }

  #encodeTile(
    out: Uint8Array,
    offset: number,
    pixels: Uint8Array,
    fbWidth: number,
    bpp: number,
    tileX: number,
    tileY: number,
    tileW: number,
    tileH: number
  ): number {
    // Collect pixel colors and positions
    const colorMap = new Map<number, { r: number; g: number; b: number; count: number; positions: { x: number; y: number }[] }>();

    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        const px = tileX + x;
        const py = tileY + y;
        const idx = (py * fbWidth + px) * bpp;
        const r = pixels[idx], g = pixels[idx + 1], b = pixels[idx + 2];
        const key = (r << 16) | (g << 8) | b;

        if (!colorMap.has(key)) {
          colorMap.set(key, { r, g, b, count: 0, positions: [] });
        }
        const entry = colorMap.get(key)!;
        entry.count++;
        entry.positions.push({ x, y });
      }
    }

    const colors = Array.from(colorMap.entries());

    // CASE 1: Solid Color
    if (colors.length === 1) {
      const [[, data]] = colors;
      out[offset++] = HextileEncoder.BACKGROUND_SPECIFIED;
      return this.#writeColor32(out, offset, data.r, data.g, data.b);
    }

    // CASE 2: Two Colors → Try Subrects
    if (colors.length === 2) {
      const [first, second] = colors;
      const bg = first[1].count >= second[1].count ? first : second;
      const fg = first[1].count >= second[1].count ? second : first;

      const result = this.#encodeSubrects(
        out, offset, tileW, tileH,
        bg[1].r, bg[1].g, bg[1].b,
        fg[1].r, fg[1].g, fg[1].b,
        fg[1].positions
      );
      if (result !== null) return result;
    }

    // CASE 3: Fallback to RAW (Must be flag 0x01 only)
    out[offset++] = HextileEncoder.RAW;
    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        const px = tileX + x;
        const py = tileY + y;
        const idx = (py * fbWidth + px) * bpp;
        offset = this.#writeColor32(out, offset, pixels[idx], pixels[idx + 1], pixels[idx + 2]);
      }
    }
    return offset;
  }

  #encodeSubrects(
    out: Uint8Array,
    offset: number,
    tileW: number,
    tileH: number,
    bgR: number, bgG: number, bgB: number,
    fgR: number, fgG: number, fgB: number,
    fgPositions: Array<{ x: number; y: number }>
  ): number | null {
    // Build foreground mask
    const isFg = Array.from({ length: tileH }, () => Array(tileW).fill(false));
    for (const { x, y } of fgPositions) {
      if (x >= 0 && x < tileW && y >= 0 && y < tileH) isFg[y][x] = true;
    }

    // Greedy rectangle packing
    const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
    const done = Array.from({ length: tileH }, () => Array(tileW).fill(false));

    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        if (!isFg[y][x] || done[y][x]) continue;

        let w = 1;
        while (x + w < tileW && isFg[y][x + w] && !done[y][x + w]) w++;

        let h = 1;
        while (y + h < tileH) {
          let ok = true;
          for (let wx = 0; wx < w; wx++) {
            if (!isFg[y + h][x + wx] || done[y + h][x + wx]) { ok = false; break; }
          }
          if (!ok) break;
          h++;
        }

        rects.push({ x, y, w, h });
        for (let ry = y; ry < y + h; ry++) {
          for (let rx = x; rx < x + w; rx++) done[ry][rx] = true;
        }
      }
    }

    // VNC limits subrects to 255. Fallback to RAW if exceeded.
    if (rects.length > 255) return null;

    // Write subrect header: BG | FG | ANY_SUBRECTS (0x0E)
    out[offset++] = HextileEncoder.BACKGROUND_SPECIFIED | HextileEncoder.FOREGROUND_SPECIFIED | HextileEncoder.ANY_SUBRECTS;
    offset = this.#writeColor32(out, offset, bgR, bgG, bgB);
    offset = this.#writeColor32(out, offset, fgR, fgG, fgB);
    out[offset++] = rects.length;

    // Write each subrect (2 bytes per rect when SUBRECTS_COLOURED is false)
    for (const r of rects) {
      out[offset++] = ((r.x & 0x0F) << 4) | (r.y & 0x0F);           // xy
      out[offset++] = (((r.w - 1) & 0x0F) << 4) | ((r.h - 1) & 0x0F); // wh
    }

    return offset;
  }

  clear() {
    this.#outputBuffer = null;
  }
}