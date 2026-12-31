let currentActivationToken = '';

/**
 * Stores the server-signed device activation token strictly in JS memory
 * (never in localStorage) so third-party scripts or deviceId guesses cannot
 * impersonate an activated device.
 */
export function setPortalActivationToken(token: string | null | undefined) {
  currentActivationToken = typeof token === 'string' ? token.trim() : '';
}

export function getPortalActivationToken(): string {
  return currentActivationToken;
}

/**
 * Builds hardened headers for /api/portal/* and /api/ncert/* calls.
 */
export function buildPortalSecurityHeaders(
  deviceId: string,
  extraHeaders: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    'x-requested-with': 'RKX-Portal',
    ...extraHeaders,
  };
  if (deviceId) {
    headers['x-device-id'] = deviceId;
  }
  if (currentActivationToken) {
    headers['x-activation-token'] = currentActivationToken;
  }
  return headers;
}

/**
 * Appends the signed activation token as a query parameter strictly for
 * browser media/document GET requests (<img>, <iframe>, <a>) that cannot set custom headers.
 */
export function appendPortalTokenQuery(url: string): string {
  if (!currentActivationToken) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(currentActivationToken)}`;
}
