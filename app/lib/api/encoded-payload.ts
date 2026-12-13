const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export interface MaskedPayloadEnvelope {
  maskedPayload: string;
}

export interface LegacyEncodedPayloadEnvelope {
  encodedPayload: string;
}

export type EncodedPayloadEnvelope = MaskedPayloadEnvelope | LegacyEncodedPayloadEnvelope;

function maskByte(byte: number, index: number): number {
  return byte ^ ((index * 31 + 0x5a) & 0xff);
}

/**
 * Encodes any JSON-serializable object into a byte-masked Base64 envelope so
 * code snippets, HTML tags (`<script>`, `<!doctype>`), or URLs inside chat
 * messages and project files do not trigger reverse-proxy WAF Base64 decoders
 * or XSS filters.
 */
export function encodeJsonEnvelope(payload: unknown): MaskedPayloadEnvelope {
  const json = JSON.stringify(payload);
  const rawBytes = textEncoder.encode(json);
  const maskedBytes = new Uint8Array(rawBytes.length);

  for (let i = 0; i < rawBytes.length; i++) {
    maskedBytes[i] = maskByte(rawBytes[i], i);
  }

  // Convert in chunks to avoid call-stack limits on large payloads.
  const chunkSize = 0x8000;

  let binary = '';

  for (let i = 0; i < maskedBytes.length; i += chunkSize) {
    const chunk = maskedBytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return {
    maskedPayload: btoa(binary),
  };
}

export function isEncodedPayloadEnvelope(value: unknown): value is EncodedPayloadEnvelope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const keys = Object.keys(value);

  if (keys.length !== 1) {
    return false;
  }

  return (
    (keys[0] === 'maskedPayload' && typeof (value as MaskedPayloadEnvelope).maskedPayload === 'string') ||
    (keys[0] === 'encodedPayload' && typeof (value as LegacyEncodedPayloadEnvelope).encodedPayload === 'string')
  );
}

export function decodeEncodedPayload(envelope: EncodedPayloadEnvelope): unknown {
  const isMasked = 'maskedPayload' in envelope;
  const base64 = isMasked ? envelope.maskedPayload : envelope.encodedPayload;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    const code = binary.charCodeAt(i);
    bytes[i] = isMasked ? maskByte(code, i) : code;
  }

  const json = textDecoder.decode(bytes);

  return JSON.parse(json);
}
