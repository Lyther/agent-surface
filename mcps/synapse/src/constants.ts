// synapse — runtime limits, byte helper, and domain errors. Pure Node only (no zod),
// so hot-path hook processes load zero third-party schema code at startup.

export const LIMITS = {
  CONTENT_BYTES_MAX: 64 * 1024,
  TAG_MAX: 64,
  TAGS_MAX: 16,
  GLOB_MAX: 512,
  QUERY_MAX: 1024,
  REASON_MAX: 512,
  IDS_MAX: 100,
  PAGE_LIMIT_DEFAULT: 20,
  PAGE_LIMIT_MAX: 200,
  MAXBYTES_DEFAULT: 8 * 1024, // compact recall budget
  MAXBYTES_MAX: 64 * 1024,
  GET_MAXBYTES: 64 * 1024, // aggregate content ceiling for one memory_get (fail-loud, not silent)
  SNIPPET_CHARS: 240,
  RESERVE_TTL_MS_DEFAULT: 30 * 60 * 1000,
  RESERVE_TTL_MS_MAX: 24 * 60 * 60 * 1000,
} as const;

export const utf8Bytes = (s: string): number => Buffer.byteLength(s, "utf8");

/** Slice at most `maxUnits` UTF-16 code units without splitting a surrogate pair. */
export function sliceUtf16(text: string, maxUnits: number): string {
  if (maxUnits <= 0) return "";
  if (text.length <= maxUnits) return text;
  const last = text.charCodeAt(maxUnits - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? maxUnits - 1 : maxUnits;
  return text.slice(0, end);
}

export class SynapseInputError extends Error { }
/** Requested read would return more than the caller's context should absorb (→ PAYLOAD_TOO_LARGE). */
export class SynapsePayloadError extends Error { }
