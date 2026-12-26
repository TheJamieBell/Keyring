/**
 * Each kind of QR code has its own address, heading and title, so the tab you're on can be shared
 * or bookmarked. Fixed values only: nothing typed ever goes in the address.
 */
import type { Kind } from './core';

export const KIND_PAGE: Record<Kind, { path: string; h1: string; title: string }> = {
  link: { path: '/qr', h1: 'Make a QR code that never expires', title: 'Free QR Code Generator: Never Expires, No Sign-Up · Keyring' },
  wifi: { path: '/qr/wifi', h1: 'Make a Wi-Fi QR code', title: 'Free Wi-Fi QR Code Generator, Password Stays Private · Keyring' },
  text: { path: '/qr?type=text', h1: 'Make a text QR code', title: 'Free Text QR Code Generator, No Sign-Up · Keyring' },
};

/** Which kind an address opens on, or null for the default. */
export function kindFromAddress(pathname: string, search: string): Kind | null {
  if (/^\/qr\/wifi\/?$/.test(pathname)) return 'wifi';
  const type = new URLSearchParams(search).get('type');
  if (type === 'text' || type === 'wifi' || type === 'link') return type;
  return null;
}
