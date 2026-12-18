function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function isIpv4InCidr(ip: string, octets: [number, number], maskSecondOctet?: [number, number]): boolean {
  const parts = ip.split('.');

  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) {
    return false;
  }

  const nums = parts.map(Number);

  if (nums.some((n) => n < 0 || n > 255)) {
    return false;
  }

  if (nums[0] !== octets[0]) {
    return false;
  }

  if (maskSecondOctet) {
    return nums[1] >= maskSecondOctet[0] && nums[1] <= maskSecondOctet[1];
  }

  return octets[1] < 0 || nums[1] === octets[1];
}

function normalizeMappedIpv4(hostname: string): string | null {
  const lower = hostname.toLowerCase();

  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice('::ffff:'.length);

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) {
      return tail;
    }

    // Hex form ::ffff:7f00:1 or ::ffff:a9fe:a9fe
    const hexParts = tail.split(':');

    if (hexParts.length === 2 && hexParts.every((p) => /^[0-9a-f]{1,4}$/.test(p))) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);

      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }

  return null;
}

function isMetadataOrUnspecifiedHost(rawHostname: string): boolean {
  const hostname = stripIpv6Brackets(rawHostname).toLowerCase();
  const mappedV4 = normalizeMappedIpv4(hostname);
  const effectiveV4 = mappedV4 || hostname;

  if (
    hostname === '0.0.0.0' ||
    hostname === '::' ||
    hostname === '0:0:0:0:0:0:0:0' ||
    hostname === 'metadata.google.internal' ||
    hostname.endsWith('.metadata.google.internal') ||
    hostname === 'metadata.goog' ||
    hostname === 'instance-data' ||
    effectiveV4 === '0.0.0.0' ||
    effectiveV4 === '100.100.100.200'
  ) {
    return true;
  }

  // Link-local IPv4 (169.254.0.0/16 — AWS/GCP/Azure metadata)
  if (isIpv4InCidr(effectiveV4, [169, 254])) {
    return true;
  }

  // Link-local IPv6 (fe80::/10)
  if (/^fe[89ab][0-9a-f]?:/i.test(hostname)) {
    return true;
  }

  return false;
}

function isLoopbackOrPrivateHost(rawHostname: string): boolean {
  const hostname = stripIpv6Brackets(rawHostname).toLowerCase();
  const mappedV4 = normalizeMappedIpv4(hostname);
  const effectiveV4 = mappedV4 || hostname;

  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '::1' ||
    hostname === '0:0:0:0:0:0:0:1' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return true;
  }

  if (
    isIpv4InCidr(effectiveV4, [127, -1]) ||
    isIpv4InCidr(effectiveV4, [10, -1]) ||
    isIpv4InCidr(effectiveV4, [172, 16], [16, 31]) ||
    isIpv4InCidr(effectiveV4, [192, 168])
  ) {
    return true;
  }

  // IPv6 Unique Local Addresses (fc00::/7)
  if (/^f[cd][0-9a-f]{2}:/i.test(hostname)) {
    return true;
  }

  return false;
}

export interface NormalizeProviderUrlOptions {
  allowLocal?: boolean;
  stripEndpointSuffixes?: boolean;
}

/**
 * Validates and normalizes an AI provider Base URL.
 * Always restricts schemes to http/https, rejects embedded credentials, and blocks
 * cloud metadata and link-local hosts. Local/private hosts are permitted only when
 * `allowLocal` is enabled (Ollama, LMStudio, and explicit local/custom OpenAI servers).
 */
export function normalizeProviderBaseUrl(rawUrl: string, options: NormalizeProviderUrlOptions = {}): string {
  const { allowLocal = false, stripEndpointSuffixes = false } = options;

  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Missing provider Base URL.');
  }

  let candidate = rawUrl.trim();

  if (allowLocal && /^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(candidate)) {
    candidate = `http://${candidate}`;
  }

  let parsed: URL;

  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid provider Base URL. Please enter a valid http:// or https:// URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Invalid provider Base URL scheme. Only http:// and https:// URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Invalid provider Base URL. Embedded credentials are not allowed.');
  }

  if (!parsed.hostname) {
    throw new Error('Invalid provider Base URL. A valid hostname is required.');
  }

  if (isMetadataOrUnspecifiedHost(parsed.hostname)) {
    throw new Error('Invalid provider Base URL. Unspecified, link-local, or cloud metadata hosts are not allowed.');
  }

  if (!allowLocal && isLoopbackOrPrivateHost(parsed.hostname)) {
    throw new Error(
      'Invalid provider Base URL. Private or loopback addresses are not allowed for this cloud provider.',
    );
  }

  let normalized = parsed.toString().replace(/\/+$/, '');

  if (stripEndpointSuffixes) {
    normalized = normalized.replace(/\/(?:chat\/completions|completions|responses|models)$/i, '').replace(/\/+$/, '');
  }

  return normalized;
}

export function validateProviderBaseUrl(
  rawUrl: string,
  options: NormalizeProviderUrlOptions = {},
): { valid: true; url: string } | { valid: false; error: string } {
  try {
    return { valid: true, url: normalizeProviderBaseUrl(rawUrl, options) };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Invalid provider Base URL.',
    };
  }
}
