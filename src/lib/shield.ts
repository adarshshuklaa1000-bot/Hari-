let activeShieldToken = '';

export function setActiveShieldToken(token: string) {
  activeShieldToken = token.trim();
}

export function getActiveShieldToken(): string {
  return activeShieldToken;
}

export function clearActiveShieldToken() {
  activeShieldToken = '';
}

export function getShieldHeaders(): Record<string, string> {
  return activeShieldToken ? { 'X-Shield-Token': activeShieldToken } : {};
}
