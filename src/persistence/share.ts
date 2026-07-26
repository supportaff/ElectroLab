import { parseSchematicFile, serialiseSchematic } from './format';
import type { Schematic } from '@/schematic/types';

/**
 * Sharing a circuit as a link.
 *
 * The whole circuit travels inside the URL fragment, which never reaches a
 * server. That keeps ElectroLab deployable as static files with no backend and
 * no account, and means a teacher can paste a circuit into a message and have
 * it open exactly as they left it.
 */

const SHARE_PREFIX = '#/lab?c=';

/** Compresses and encodes a schematic for a URL fragment. */
export async function encodeShareLink(schematic: Schematic, baseUrl?: string): Promise<string> {
  const json = serialiseSchematic(schematic);
  const compressed = await compress(json);
  const base = baseUrl ?? `${location.origin}${location.pathname}`;
  return `${base}${SHARE_PREFIX}${compressed}`;
}

/** Reads a schematic out of a URL fragment, or returns null when absent. */
export async function decodeShareLink(hash: string): Promise<Schematic | null> {
  const marker = hash.indexOf('c=');
  if (marker < 0) return null;

  const payload = hash.slice(marker + 2);
  if (!payload) return null;

  try {
    const json = await decompress(payload);
    const parsed = parseSchematicFile(json);
    return parsed.ok ? parsed.schematic : null;
  } catch {
    return null;
  }
}

/**
 * Deflates a string to base64url.
 *
 * `CompressionStream` typically cuts a schematic to a quarter of its size,
 * which is the difference between a link that pastes cleanly and one that gets
 * truncated by a chat client. Where it is unavailable the text is encoded
 * uncompressed, marked with a prefix so decoding stays unambiguous.
 */
async function compress(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);

  if (typeof CompressionStream === 'undefined') {
    return `u${toBase64Url(bytes)}`;
  }

  const compressed = new Uint8Array(
    await new Response(
      streamOf(bytes).pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer(),
  );
  return `d${toBase64Url(compressed)}`;
}

async function decompress(payload: string): Promise<string> {
  const marker = payload[0];
  const bytes = fromBase64Url(payload.slice(1));

  if (marker === 'u') return new TextDecoder().decode(bytes);
  if (marker !== 'd') throw new Error('Unrecognised share link format.');

  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot read compressed share links.');
  }

  return new Response(streamOf(bytes).pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

/**
 * Wraps bytes in a one-chunk stream.
 *
 * The obvious `new Blob([bytes]).stream()` is not available everywhere — jsdom
 * implements `Blob` without it — and this avoids the round trip through a Blob
 * entirely.
 */
function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> {
  // The DOM types pin the chunk type to `Uint8Array<ArrayBuffer>`; a plain
  // `Uint8Array` is `Uint8Array<ArrayBufferLike>`, which is not assignable even
  // though the runtime value is identical.
  const chunk = bytes as Uint8Array<ArrayBuffer>;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(chunk);
      controller.close();
    },
  });
}

/** Base64url: URL-safe alphabet, no padding. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  // Chunked so a large circuit cannot overflow the argument list.
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
