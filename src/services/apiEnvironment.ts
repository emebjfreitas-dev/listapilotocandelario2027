/**
 * Centralized API Environment Detection & Rate Limit Protection
 *
 * Guarantees that when the application is hosted statically (e.g. GitHub Pages at *.github.io)
 * or when the Express backend is not running, the application NEVER fires requests to /api/*
 * endpoints. This completely eliminates 404 floods that trigger GitHub Pages rate limits
 * (HTTP 429 / 403 Rate Limit Exceeded) for all 100 concurrent school users.
 */

export const isStaticHostname = (hostname: string, protocol: string = 'https:'): boolean => {
  const host = String(hostname || '').toLowerCase();
  if (
    host.includes('github.io') ||
    host.endsWith('github.dev') ||
    host.includes('pages.dev') ||
    host.endsWith('.web.app') ||
    host.endsWith('.firebaseapp.com') ||
    protocol === 'file:'
  ) {
    return true;
  }
  return false;
};

/**
 * Checks if the current origin is a static host like GitHub Pages or Firebase Hosting
 */
export const isStaticHosting = (): boolean => {
  if (typeof window === 'undefined') return true;
  return isStaticHostname(window.location.hostname, window.location.protocol);
};

export const isBackendApiAvailable = (): boolean => {
  return false;
};

export const probeBackendAvailability = async (): Promise<boolean> => {
  return false;
};

/**
 * Converts a Google Drive file ID to a direct high-speed CDN thumbnail URL
 * that NEVER touches GitHub or local /api/ proxy endpoints.
 */
export const getDirectGoogleDriveThumbnailUrl = (
  fileId: string,
  width: number = 400
): string => {
  const cleanId = String(fileId || '').replace(/[^a-zA-Z0-9-_]/g, '');
  if (!cleanId) return '';
  return `https://lh3.googleusercontent.com/d/${cleanId}=w${width}`;
};
