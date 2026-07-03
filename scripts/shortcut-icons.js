// @ts-check
/** Shortcut icon URL generation and mounting helpers. */
import { mountCachedImageIcon } from './icon-cache.js';
import { normalizeShortcutUrl } from './url-utils.js';

export function getFavicon(url) {
  try {
    const domain = new URL(normalizeShortcutUrl(url)).hostname;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
  } catch {
    return '';
  }
}

export function getAutoIconCacheKey(url) {
  try {
    const domain = new URL(normalizeShortcutUrl(url)).hostname.toLowerCase();
    return domain ? `favicon:${domain}` : '';
  } catch {
    return '';
  }
}

export function getRemoteIconCacheKey(sourceUrl) {
  try {
    const parsed = new URL(String(sourceUrl || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return `remote-icon:${parsed.href}`;
  } catch {
    return '';
  }
}

export function mountRemoteIcon(container, sourceUrl, cacheKey, alt = '') {
  mountCachedImageIcon(container, {
    sourceUrl: sourceUrl,
    cacheKey: cacheKey,
    alt,
    fallbackGlyph: ''
  });
}
