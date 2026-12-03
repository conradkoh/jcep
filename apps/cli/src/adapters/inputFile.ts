import { readFile, stat } from 'node:fs/promises';

const MAX_INPUT_BYTES = 64 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * The only file-reading implementation for write commands. Reads a regular file only, bounded to
 * 64 KiB and decoded as strict UTF-8. Every throw carries a fixed message with no path: the module
 * layer maps all of them to one `INVALID_INPUT` line.
 */
// fallow-ignore-next-line complexity
export async function readInputFile(path: string): Promise<string> {
  const info = await stat(path).catch(() => null);
  if (info === null || !info.isFile()) throw new Error('input is not a readable regular file');
  if (info.size > MAX_INPUT_BYTES) throw new Error('input is too large');
  const buffer = await readFile(path);
  if (buffer.byteLength > MAX_INPUT_BYTES) throw new Error('input is too large');
  try {
    return utf8.decode(buffer);
  } catch {
    throw new Error('input is not valid UTF-8');
  }
}
