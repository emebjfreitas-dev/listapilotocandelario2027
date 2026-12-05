const SESSION_SECRETS = new Map<string, string>();

export function setSessionSecret(scope: string, secret: string): void {
  const normalizedScope = scope.trim() || 'default';
  if (!secret) {
    SESSION_SECRETS.delete(normalizedScope);
    return;
  }
  SESSION_SECRETS.set(normalizedScope, secret);
}

export function getSessionSecret(scope: string): string {
  const normalizedScope = scope.trim() || 'default';
  return SESSION_SECRETS.get(normalizedScope) || '';
}

export function clearSessionSecret(scope?: string): void {
  if (!scope) {
    SESSION_SECRETS.clear();
    return;
  }
  SESSION_SECRETS.delete(scope.trim() || 'default');
}
