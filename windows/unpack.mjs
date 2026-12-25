// Unpacks a .tar.bz2 archive, leaving out its outermost folder. Runs as a worker.

import { closeSync, mkdirSync, openSync, readSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, isAbsolute } from "node:path";
import { workerData } from "node:worker_threads";

const require = createRequire(import.meta.url);
const bzip2 = require("unbzip2-stream/lib/bzip2.js");
const bitIterator = require("unbzip2-stream/lib/bit_iterator.js");

/** Yields the decompressed contents, block by block. */
function* decompress(path) {
  const file = openSync(path, "r");
  let ended = false;
  const bits = bitIterator(() => {
    const part = Buffer.allocUnsafe(1 << 20);
    const size = readSync(file, part);
    if (size === 0) {
      if (ended) throw new Error("the archive ends too early");
      ended = true;
    }
    return part.subarray(0, size);
  });
  try {
    const blockSize = 100_000 * bzip2.header(bits);
    const work = new Int32Array(blockSize);
    // A block can grow again when its runs are written out.
    let out = Buffer.allocUnsafe(blockSize * 2);
    for (let crc = 0; ; ) {
      let size = 0;
      crc = bzip2.decompress(bits, (byte) => {
        if (size === out.length) out = Buffer.concat([out, Buffer.allocUnsafe(out.length)]);
        out[size++] = byte;
      }, work, blockSize, crc);
      if (crc === null) return;
      yield Buffer.from(out.subarray(0, size));
    }
  } finally {
    closeSync(file);
  }
}

const text = (header, from, length) => header.toString("utf8", from, from + length).replace(/\0.*$/s, "");

function unpack(archive, to) {
  const blocks = decompress(archive);
  let rest = Buffer.alloc(0);
  /** Hands the next `size` bytes to `use`, in pieces. */
  const take = (size, use) => {
    while (size > 0) {
      if (!rest.length) {
        const { value, done } = blocks.next();
        if (done) throw new Error("the archive ends too early");
        rest = value;
      }
      const part = rest.subarray(0, size);
      rest = rest.subarray(part.length);
      size -= part.length;
      use(part);
    }
  };
  const read = (size) => {
    const parts = [];
    take(size, (part) => parts.push(part));
    return Buffer.concat(parts);
  };

  let longName = null;
  for (;;) {
    const header = read(512);
    if (header.every((byte) => byte === 0)) return;
    const size = parseInt(text(header, 124, 12).trim() || "0", 8);
    const padding = (512 - (size % 512)) % 512;
    const type = String.fromCharCode(header[156]);
    const prefix = text(header, 257, 5) === "ustar" && header[263] === 0x30 ? text(header, 345, 155) : "";
    const name = longName ?? (prefix ? `${prefix}/` : "") + text(header, 0, 100);
    longName = null;
    if (type === "L") {
      longName = text(read(size), 0, size);
    } else if (type === "0" || type === "\0") {
      const inner = name.replace(/^\.\//, "").split("/").slice(1).join("/");
      const path = join(to, inner);
      const inside = relative(to, path);
      if (!inside || inside.startsWith("..") || isAbsolute(inside)) throw new Error(`unsafe path ${name}`);
      mkdirSync(dirname(path), { recursive: true });
      const file = openSync(path, "w");
      try {
        take(size, (part) => {
          for (let at = 0; at < part.length; ) at += writeSync(file, part, at);
        });
      } finally {
        closeSync(file);
      }
    } else {
      take(size, () => {});
    }
    take(padding, () => {});
  }
}

unpack(workerData.archive, workerData.to);
