// Unpacks Deflate64, a zip variant the IRS used for its largest months and that browsers and Workers cannot undo. It is
// Deflate with a 64 KB window, two more distance codes, and a last length code that carries sixteen bits.
const lengths = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 3], lengthBits = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 16];
const distances = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577, 32769, 49153];
const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
type Codes = { count: Uint16Array; symbol: Uint16Array };
function codes(sizes: number[]): Codes {
  const count = new Uint16Array(16), at = new Uint16Array(16), symbol = new Uint16Array(sizes.length);
  for (const s of sizes) count[s]!++;
  count[0] = 0;
  for (let i = 1; i < 15; i++) at[i + 1] = at[i]! + count[i]!;
  sizes.forEach((s, i) => { if (s) symbol[at[s]!++] = i; });
  return { count, symbol };
}
const fixed = [codes([...Array(288)].map((_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), codes(Array(32).fill(5))] as const;

export function inflate64(input: Uint8Array, most = 40_000_000): Uint8Array {
  let out = new Uint8Array(Math.min(most, Math.max(65536, input.length * 8))), n = 0, p = 0, held = 0, have = 0;
  const bits = (want: number) => {
    while (have < want) { if (p >= input.length) throw Error("The packed file ends early"); held += input[p++]! * 2 ** have; have += 8; }
    const v = held % 2 ** want; held = Math.floor(held / 2 ** want); have -= want;
    return v;
  };
  const next = ({ count, symbol }: Codes) => {
    for (let len = 1, code = 0, first = 0, index = 0; len < 16; len++) {
      code |= bits(1);
      if (code - count[len]! < first) return symbol[index + code - first]!;
      index += count[len]!; first = (first + count[len]!) << 1; code <<= 1;
    }
    throw Error("The packed file has a code that does not exist");
  };
  const room = (more: number) => { if (n + more > most) throw Error("The unpacked file is too long"); if (n + more > out.length) { const bigger = new Uint8Array(Math.min(most, Math.max(out.length * 2, n + more))); bigger.set(out); out = bigger; } };
  for (let last = 0; !last;) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bits(have % 8);
      const size = bits(16); bits(16); room(size);
      for (let i = 0; i < size; i++) out[n++] = bits(8);
      continue;
    }
    if (type === 3) throw Error("The packed file has a block that does not exist");
    let [literal, distance]: readonly [Codes, Codes] = fixed;
    if (type === 2) {
      const l = bits(5) + 257, d = bits(5) + 1, c = bits(4) + 4, sizes = Array<number>(19).fill(0);
      for (let i = 0; i < c; i++) sizes[order[i]!] = bits(3);
      const how = codes(sizes), all: number[] = [];
      while (all.length < l + d) {
        const s = next(how);
        if (s < 16) all.push(s);
        else { const value = s === 16 ? all.at(-1) ?? 0 : 0; for (let times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); times; times--) all.push(value); }
      }
      [literal, distance] = [codes(all.slice(0, l)), codes(all.slice(l, l + d))];
    }
    for (let s = next(literal); s !== 256; s = next(literal)) {
      if (s < 256) { room(1); out[n++] = s; continue; }
      const size = lengths[s - 257]! + bits(lengthBits[s - 257]!), d = next(distance), back = distances[d]! + bits(d < 4 ? 0 : (d >> 1) - 1);
      if (!(back <= n)) throw Error("The packed file points before its start");
      room(size);
      for (let i = 0; i < size; i++, n++) out[n] = out[n - back]!;
    }
  }
  return out.subarray(0, n);
}
const table = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
