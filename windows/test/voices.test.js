import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchModel, prepare, wav } from "../voices.mjs";

// A tar.bz2 with pack/a.txt and pack/lib/b.txt, holding "a" and "b".
const packed = Buffer.from("QlpoOTFBWSZTWeapx08AAJF7gMmAAAJAAf2AEQB4LF5ACAggAHISpGmhiANNA9TagkiU/VBtTTNTTyjJg41LgdAFavCSEYYfyhcFC8mdw8MJA4DKc83bEgFAwItaQjzOKDGNYJOW7EmDj6hMa33YRCzx7igopQUxLhjA/F3JFOFCQ5qnHTw=", "base64");

test("a voice is unpacked only when its checksum is right", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "trevoci-voices-"));
  await prepare(folder);
  const server = createServer((_, response) => response.end(packed));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;

  await assert.rejects(fetchModel({ name: "test", sum: "wrong" }, url, () => {}), /unexpected contents/);
  assert.ok(!existsSync(join(folder, "test")));

  let done = 0;
  await fetchModel({ name: "test", sum: createHash("sha256").update(packed).digest("hex") }, url, (n) => (done = n));
  assert.equal(done, packed.length);
  assert.equal(readFileSync(join(folder, "test", "a.txt"), "utf8"), "a");
  assert.equal(readFileSync(join(folder, "test", "lib", "b.txt"), "utf8"), "b");
  assert.deepEqual(readdirSync(folder), ["test"]);
});

test("a WAV file holds the samples it was given", () => {
  const file = wav(Float32Array.of(0, 1, -2), 24000);
  assert.equal(file.length, 50);
  assert.equal(file.readUInt32LE(24), 24000);
  assert.deepEqual([44, 46, 48].map((at) => file.readInt16LE(at)), [0, 32767, -32767]);
});
