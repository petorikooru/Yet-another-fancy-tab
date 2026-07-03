// @ts-check
/** URL normalization and navigation helpers for shortcuts. */
const internalBrowserUrlPattern = /^(chrome|edge|brave|vivaldi|opera|about|moz-extension|chrome-extension|file):/i;

function hasUrlScheme(value) {
  return /^[a-z][a-z0-9+.-]*:/i.test(String(value || '').trim());
}

function undoCorruptedInternalUrl(value) {
  const trimmedValue = String(value || '').trim();
  const corruptedInternalMatch = trimmedValue.match(/^https?:\/\/((?:chrome|edge|brave|vivaldi|opera):\/\/.+)$/i);
  if (corruptedInternalMatch) return corruptedInternalMatch[1];

  const corruptedAboutMatch = trimmedValue.match(/^https?:\/\/(about:.+)$/i);
  if (corruptedAboutMatch) return corruptedAboutMatch[1];

  return trimmedValue;
}

export function isInternalBrowserUrl(value) {
  return internalBrowserUrlPattern.test(undoCorruptedInternalUrl(value));
}

export function normalizeShortcutUrl(value) {
  const repairedValue = undoCorruptedInternalUrl(value).trim();
  if (!repairedValue) return '';
  if (isInternalBrowserUrl(repairedValue)) return repairedValue;
  if (hasUrlScheme(repairedValue)) return repairedValue;
  return `https://${repairedValue}`;
}

function getExtensionApi() {
  return globalThis.browser || globalThis.chrome || null;
}

export function openShortcutUrl(rawUrl) {
  const shortcutUrl = normalizeShortcutUrl(rawUrl);
  if (!shortcutUrl) return;

  if (isInternalBrowserUrl(shortcutUrl)) {
    const extensionApi = getExtensionApi();

    try {
      if (extensionApi?.tabs && typeof extensionApi.tabs.update === 'function') {
        const result = extensionApi.tabs.update({ url: shortcutUrl });
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            window.location.href = shortcutUrl;
          });
        }
        return;
      }
    } catch (error) {
      console.warn('[New Tab] Falling back to direct internal URL navigation:', error);
    }
  }

  window.location.href = shortcutUrl;
}
