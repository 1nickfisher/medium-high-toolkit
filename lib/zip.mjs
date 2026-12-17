// Bounded ZIP/gzip reader for untrusted Paprika exports. Uses Web DecompressionStream.
export const MAX_ARCHIVE_BYTES = 250 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 5000;
export const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
export const isZipBytes = (b) =>
  b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b &&
  ((b[2] === 3 && b[3] === 4) || (b[2] === 5 && b[3] === 6));
export const isGzipBytes = (b) =>
  b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b;
export async function decompressStream(
  bytes,
  format,
  maxBytes = MAX_ENTRY_BYTES,
) {
  const stream = new DecompressionStream(format),
    writer = stream.writable.getWriter();
  const writing = writer.write(bytes).then(() => writer.close()).catch(
    () => {},
  );
  const reader = stream.readable.getReader(), chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("Archive entry exceeds the maximum allowed size.");
      }
      chunks.push(value);
    }
  } finally {
    await writing;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
export async function readZipEntries(bytes) {
  if (bytes.length > MAX_ARCHIVE_BYTES) {
    throw new Error("File is too large to import.");
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (
    let i = bytes.length - 22;
    i >= Math.max(0, bytes.length - 22 - 65535);
    i--
  ) {
    if (
      v.getUint32(i, true) === 0x06054b50 &&
      i + 22 + v.getUint16(i + 20, true) === bytes.length
    ) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("Invalid ZIP archive.");
  const count = v.getUint16(end + 10, true),
    cdSize = v.getUint32(end + 12, true),
    cdOffset = v.getUint32(end + 16, true);
  if (count > MAX_ZIP_ENTRIES) throw new Error("Archive has too many files.");
  if (cdOffset + cdSize > end) {
    throw new Error("Archive directory is corrupted.");
  }
  const entries = [];
  let cursor = cdOffset, total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || v.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("Archive directory is corrupted.");
    }
    const flags = v.getUint16(cursor + 8, true),
      method = v.getUint16(cursor + 10, true),
      compressed = v.getUint32(cursor + 20, true),
      uncompressed = v.getUint32(cursor + 24, true);
    const nameLen = v.getUint16(cursor + 28, true),
      extra = v.getUint16(cursor + 30, true),
      comment = v.getUint16(cursor + 32, true),
      local = v.getUint32(cursor + 42, true);
    if (flags & 1) throw new Error("Encrypted ZIP entries are unsupported.");
    if (cursor + 46 + nameLen + extra + comment > cdOffset + cdSize) {
      throw new Error("Archive directory is truncated.");
    }
    const name = new TextDecoder().decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLen),
    );
    cursor += 46 + nameLen + extra + comment;
    if (
      name.endsWith("/") || name.startsWith("__MACOSX/") ||
      name.split("/").pop().startsWith("._")
    ) continue;
    if (
      uncompressed > MAX_ENTRY_BYTES ||
      total + uncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES
    ) throw new Error("Archive exceeds the maximum allowed size.");
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) {
      throw new Error("Archive entry is corrupted.");
    }
    const start = local + 30 + v.getUint16(local + 26, true) +
        v.getUint16(local + 28, true),
      finish = start + compressed;
    if (finish > cdOffset) throw new Error("Archive entry is truncated.");
    const data = method === 0
      ? bytes.slice(start, finish)
      : method === 8
      ? await decompressStream(
        bytes.subarray(start, finish),
        "deflate-raw",
        Math.min(MAX_ENTRY_BYTES, MAX_TOTAL_UNCOMPRESSED_BYTES - total),
      )
      : null;
    if (!data) {
      throw new Error(`Unsupported ZIP compression method (${method}).`);
    }
    if (data.length !== uncompressed) {
      throw new Error("Archive entry length does not match ZIP directory.");
    }
    total += data.length;
    entries.push({ name, data });
  }
  return entries;
}
