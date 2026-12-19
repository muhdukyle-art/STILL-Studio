/* Still GIF89a encoder.
   Per-frame adaptive 256-colour palettes, weighted median cut,
   Floyd–Steinberg error diffusion and bounded 9-bit LZW compression.
   No external libraries or network requests. */
'use strict';

function stillPalette(rgba) {
    // Build a compact histogram with exact colour sums to preserve skin tones.
    const counts = new Uint32Array(32768);
    const rs = new Uint32Array(32768);
    const gs = new Uint32Array(32768);
    const bs = new Uint32Array(32768);

    for (let i = 0; i < rgba.length; i += 4) {
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        const key = (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
        counts[key]++;
        rs[key] += r; gs[key] += g; bs[key] += b;
    }

    const bins = [];
    for (let i = 0; i < counts.length; i++) {
        const n = counts[i];
        if (n) bins.push({ n, rgb: [rs[i] / n, gs[i] / n, bs[i] / n] });
    }

    function box(items) {
        const low = [255, 255, 255], high = [0, 0, 0];
        let weight = 0;
        for (const item of items) {
            weight += item.n;
            for (let c = 0; c < 3; c++) {
                low[c] = Math.min(low[c], item.rgb[c]);
                high[c] = Math.max(high[c], item.rgb[c]);
            }
        }
        const ranges = high.map((v, c) => v - low[c]);
        const axis = ranges.indexOf(Math.max(...ranges));
        return {
            items, weight, axis,
            priority: items.length > 1 ? ranges[axis] * Math.sqrt(weight) : -1
        };
    }

    const boxes = [box(bins)];
    while (boxes.length < 256) {
        let best = 0;
        for (let i = 1; i < boxes.length; i++) {
            if (boxes[i].priority > boxes[best].priority) best = i;
        }
        const chosen = boxes[best];
        if (chosen.priority < 0) break;
        const items = chosen.items;
        items.sort((a, b) => a.rgb[chosen.axis] - b.rgb[chosen.axis]);
        let accumulated = 0, midpoint = 1;
        for (let i = 0; i < items.length - 1; i++) {
            accumulated += items[i].n;
            midpoint = i + 1;
            if (accumulated >= chosen.weight / 2) break;
        }
        boxes.splice(best, 1, box(items.slice(0, midpoint)), box(items.slice(midpoint)));
    }

    const palette = [];
    for (const group of boxes) {
        const sum = [0, 0, 0];
        for (const item of group.items) {
            for (let c = 0; c < 3; c++) sum[c] += item.rgb[c] * item.n;
        }
        palette.push(sum.map(v => Math.round(v / group.weight)));
    }
    return palette;
}

function ditherStillPhoto(rgba, width, height, palette) {
    const result = new Uint8Array(width * height);
    const lookup = new Int16Array(262144);
    lookup.fill(-1);

    // Cache nearest palette colours on a 6-bit/channel grid.
    function nearest(r, g, b) {
        const ri = r >> 2, gi = g >> 2, bi = b >> 2;
        const key = ri << 12 | gi << 6 | bi;
        if (lookup[key] !== -1) return lookup[key];

        const rr = ri * 4 + 1.5, gg = gi * 4 + 1.5, bb = bi * 4 + 1.5;
        let best = 0, minimum = Infinity;
        for (let j = 0; j < palette.length; j++) {
            const colour = palette[j];
            const dr = rr - colour[0], dg = gg - colour[1], db = bb - colour[2];
            const error = dr * dr * .30 + dg * dg * .59 + db * db * .11;
            if (error < minimum) { minimum = error; best = j; }
        }
        lookup[key] = best;
        return best;
    }

    let current = new Float32Array((width + 2) * 3);
    let next = new Float32Array((width + 2) * 3);
    const clamp = n => Math.max(0, Math.min(255, Math.round(n)));

    for (let y = 0; y < height; y++) {
        // Serpentine scanning avoids visible diagonal patterns.
        const direction = y % 2 ? -1 : 1;
        for (let n = 0; n < width; n++) {
            const x = direction === 1 ? n : width - n - 1;
            const offset = (y * width + x) * 4;
            const e = (x + 1) * 3;
            const r = clamp(rgba[offset] + current[e]);
            const g = clamp(rgba[offset + 1] + current[e + 1]);
            const b = clamp(rgba[offset + 2] + current[e + 2]);
            const index = nearest(r, g, b);
            result[y * width + x] = index;
            const colour = palette[index];

            // Spread error into neighbouring pixels to smooth colour gradients.
            const errors = [r - colour[0], g - colour[1], b - colour[2]];
            for (let c = 0; c < 3; c++) {
                const v = errors[c] * .85;
                current[e + direction * 3 + c] += v * 7 / 16;
                next[e - direction * 3 + c] += v * 3 / 16;
                next[e + c] += v * 5 / 16;
                next[e + direction * 3 + c] += v / 16;
            }
        }
        [current, next] = [next, current];
        next.fill(0);
    }
    return result;
}

function compressStillIndices(indices) {
    // 9-bit dictionary LZW. Early clear codes keep code width bounded
    // and avoid the encoder/decoder width-change edge case.
    const output = [];
    let bits = 0, buffer = 0, nextCode = 258;
    let dictionary = new Map();
    function emit(code) {
        buffer |= code << bits;
        bits += 9;
        while (bits >= 8) {
            output.push(buffer & 255);
            buffer >>>= 8;
            bits -= 8;
        }
    }
    emit(256);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
        const symbol = indices[i];
        const key = prefix * 256 + symbol;
        const match = dictionary.get(key);
        if (match !== undefined) {
            prefix = match;
            continue;
        }
        emit(prefix);
        if (nextCode < 511) {
            dictionary.set(key, nextCode++);
        } else {
            emit(256);
            dictionary = new Map();
            nextCode = 258;
        }
        prefix = symbol;
    }
    emit(prefix);
    emit(257);
    if (bits) output.push(buffer & 255);
    return Uint8Array.from(output);
}

async function encodeStillGif(frames, delay = 75, onProgress = () => {}) {
    if (!frames.length) throw new Error('No frames');
    const { width, height } = frames[0];
    if (width < 1 || height < 1 || width > 65535 || height > 65535) {
        throw new Error('Invalid GIF size');
    }

    const parts = [];
    let bytes = [];
    const put = (...values) => bytes.push(...values);
    const word = v => put(v & 255, v >> 8 & 255);
    const string = text => { for (const char of text) put(char.charCodeAt(0)); };
    const flush = () => { if (bytes.length) { parts.push(Uint8Array.from(bytes)); bytes = []; } };

    string('GIF89a');
    word(width); word(height);
    put(0x70, 0, 0); // No global palette: every frame has its own.
    put(0x21, 0xff, 11);
    string('NETSCAPE2.0');
    put(3, 1, 0, 0, 0); // Loop forever.

    for (let n = 0; n < frames.length; n++) {
        const frame = frames[n];
        if (frame.width !== width || frame.height !== height || frame.pixels.length !== width * height * 4) {
            throw new Error('Inconsistent frame size');
        }
        onProgress(n + 1, frames.length);
        await new Promise(resolve => setTimeout(resolve, 0));

        const palette = stillPalette(frame.pixels);
        const indices = ditherStillPhoto(frame.pixels, width, height, palette);
        const compressed = compressStillIndices(indices);

        put(0x21, 0xf9, 4, 4);
        word(Math.max(1, Math.min(65535, delay)));
        put(0, 0);
        put(0x2c); word(0); word(0); word(width); word(height);
        put(0x87); // 256-entry local palette
        for (let j = 0; j < 256; j++) put(...(palette[j] || [0, 0, 0]));
        put(8);
        flush();

        for (let j = 0; j < compressed.length; j += 255) {
            const chunk = compressed.subarray(j, j + 255);
            parts.push(Uint8Array.of(chunk.length), chunk);
        }
        parts.push(Uint8Array.of(0));
    }

    put(0x3b);
    flush();
    return new Blob(parts, { type: 'image/gif' });
}
