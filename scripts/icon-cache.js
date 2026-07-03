// @ts-check
/**
 * Persistent shortcut icon cache.
 *
 * The new tab page can display favicons while online by pointing <img> tags at
 * Google's favicon service. Browser HTTP cache is not reliable for a new-tab
 * extension, so this module saves successful icon responses into IndexedDB as
 * data URLs. On the next render, the cached data URL is used first and then
 * refreshed in the background when the network is available.
 */
const cacheDatabaseName = 'newtab-icon-cache-db';
const cacheDatabaseVersion = 1;
const cacheStoreName = 'icons';
const defaultStaleAfterMilliseconds = 1000 * 60 * 60 * 24 * 30; // 30 days
const defaultMaxIconBytes = 512 * 1024; // 512 KiB per icon
let cacheDatabase = null;
let opening = null;
function normalizeErrorMessage(error) {
    return String(error?.message || error || '').toLowerCase();
}
function isConnectionError(error) {
    const name = error?.name || '';
    const message = normalizeErrorMessage(error);
    return name === 'InvalidStateError' || message.includes('closing') || message.includes('closed');
}
function isHttpUrl(value) {
    try {
        const parsed = new URL(String(value || '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    catch {
        return false;
    }
}
function now() {
    return Date.now();
}
function createFallbackIcon(glyph = '') {
    const fallback = document.createElement('span');
    fallback.className = 'nf-icon';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = glyph;
    return fallback;
}

function normalizeIconRecord(record) {
    if (!record || typeof record !== 'object')
        return null;
    const dataUrl = record.dataUrl || '';
    if (!record.key || !dataUrl)
        return null;
    return {
        key: record.key,
        sourceUrl: record.sourceUrl || '',
        dataUrl,
        mimeType: record.mimeType || '',
        sizeBytes: record.sizeBytes ?? 0,
        updatedAt: record.updatedAt ?? 0,
        lastUsedAt: record.lastUsedAt ?? 0
    };
}
function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Could not read icon blob.'));
        reader.readAsDataURL(blob);
    });
}
async function openDatabase() {
    if (cacheDatabase)
        return cacheDatabase;
    if (opening)
        return opening;
    opening = new Promise((resolve, reject) => {
        const request = indexedDB.open(cacheDatabaseName, cacheDatabaseVersion);
        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(cacheStoreName)) {
                database.createObjectStore(cacheStoreName, { keyPath: 'key' });
            }
        };
        request.onsuccess = (event) => {
            const database = event.target.result;
            cacheDatabase = database;
            database.onversionchange = () => {
                try {
                    database.close();
                }
                catch (ignoredValue) { }
                if (cacheDatabase === database)
                    cacheDatabase = null;
            };
            database.onclose = () => { if (cacheDatabase === database)
                cacheDatabase = null; };
            resolve(database);
        };
        request.onerror = () => reject(request.error || new Error('Could not open icon cache.'));
        request.onblocked = () => console.warn('[New Tab] Icon cache upgrade is blocked by another tab.');
    }).finally(() => {
        opening = null;
    });
    return opening;
}
function resetDatabaseConnection() {
    try {
        cacheDatabase?.close();
    }
    catch (ignoredValue) { }
    cacheDatabase = null;
    opening = null;
}
async function withStore(mode, callback) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const database = await openDatabase();
            return await new Promise((resolve, reject) => {
                let transaction;
                try {
                    transaction = database.transaction(cacheStoreName, mode);
                }
                catch (error) {
                    reject(error);
                    return;
                }
                const store = transaction.objectStore(cacheStoreName);
                let callbackResult;
                try {
                    callbackResult = callback(store, resolve, reject);
                }
                catch (error) {
                    reject(error);
                    return;
                }
                if (callbackResult !== undefined)
                    resolve(callbackResult);
                transaction.onabort = () => reject(transaction.error || new Error('Icon cache transaction aborted.'));
                transaction.onerror = () => reject(transaction.error || new Error('Icon cache transaction failed.'));
            });
        }
        catch (error) {
            if (attempt === 0 && isConnectionError(error)) {
                resetDatabaseConnection();
                continue;
            }
            throw error;
        }
    }
    return undefined;
}
export async function getCachedIcon(cacheKey) {
    if (!cacheKey)
        return null;
    try {
        return await withStore('readonly', (store, resolve, reject) => {
            const request = store.get(cacheKey);
            request.onsuccess = () => resolve(normalizeIconRecord(request.result));
            request.onerror = () => reject(request.error || new Error('Icon cache read failed.'));
        });
    }
    catch (error) {
        console.warn('[New Tab] Could not read icon cache:', error);
        return null;
    }
}
export async function putCachedIcon(record) {
    const normalizedRecord = normalizeIconRecord(record);
    if (!normalizedRecord)
        return false;
    try {
        await withStore('readwrite', (store, resolve, reject) => {
            const request = store.put(normalizedRecord);
            request.onsuccess = () => resolve(true);
            request.onerror = () => reject(request.error || new Error('Icon cache write failed.'));
        });
        return true;
    }
    catch (error) {
        console.warn('[New Tab] Could not write icon cache:', error);
        return false;
    }
}
export async function cacheRemoteIcon(sourceUrl, cacheKey, options = {}) {
    if (!cacheKey || !isHttpUrl(sourceUrl))
        return null;
    const maxBytes = options.maxBytes || defaultMaxIconBytes;
    const response = await fetch(sourceUrl, {
        cache: 'no-cache',
        credentials: 'omit'
    });
    if (!response.ok) {
        throw new Error(`Icon request failed with HTTP ${response.status}.`);
    }
    const blob = await response.blob();
    const mimeType = blob.type || response.headers.get('content-type') || 'application/octet-stream';
    if (!String(mimeType).toLowerCase().startsWith('image/')) {
        throw new Error(`Icon response is not an image (${mimeType}).`);
    }
    if (blob.size > maxBytes) {
        throw new Error(`Icon is too large to cache (${blob.size} bytes).`);
    }
    const dataUrl = await blobToDataUrl(blob);
    const record = {
        key: cacheKey,
        sourceUrl,
        dataUrl,
        mimeType,
        sizeBytes: blob.size,
        updatedAt: now(),
        lastUsedAt: now()
    };
    await putCachedIcon(record);
    return record;
}
export async function touchCachedIcon(cacheKey) {
    const record = await getCachedIcon(cacheKey);
    if (!record)
        return false;
    record.lastUsedAt = now();
    return putCachedIcon(record);
}
/**
 * Render an <img> that prefers IndexedDB cache and refreshes itself online.
 * The caller owns the container; this function only replaces its contents.
 */
export function mountCachedImageIcon(container, config) {
    const { sourceUrl, cacheKey, alt = '', fallbackGlyph = '', staleAfterMs = defaultStaleAfterMilliseconds, maxBytes = defaultMaxIconBytes } = config || {};
    let disposed = false;
    let hasCache = false;
    let fallbackVisible = false;
    const startedAt = now();
    const image = document.createElement('img');
    image.alt = alt;
    image.loading = 'lazy';
    image.decoding = 'async';
    function showFallback() {
        if (disposed || fallbackVisible)
            return;
        fallbackVisible = true;
        container.replaceChildren(createFallbackIcon(fallbackGlyph));
    }
    image.addEventListener('error', async () => {
        if (disposed)
            return;
        // If the live network URL failed, try the cached copy one more time before
        // falling back to the link glyph.
        if (!hasCache && cacheKey) {
            const cached = await getCachedIcon(cacheKey);
            if (!disposed && cached?.dataUrl) {
                hasCache = true;
                image.src = cached.dataUrl;
                return;
            }
        }
        showFallback();
    });
    container.replaceChildren(image);
    (async () => {
        const cached = await getCachedIcon(cacheKey);
        if (disposed)
            return;
        if (cached?.dataUrl) {
            hasCache = true;
            image.src = cached.dataUrl;
            touchCachedIcon(cacheKey);
        }
        else if (isHttpUrl(sourceUrl) && navigator.onLine !== false) {
            // Show the live icon immediately; the cache write happens below.
            image.src = sourceUrl;
        }
        else if (sourceUrl && !isHttpUrl(sourceUrl)) {
            // Uploaded icons are data URLs. Extension-local image URLs are also safe
            // to use directly and do not need a remote cache entry.
            image.src = sourceUrl;
            return;
        }
        else {
            showFallback();
            return;
        }
        const stale = !cached?.updatedAt || (now() - cached.updatedAt > staleAfterMs);
        const refreshAllowed = isHttpUrl(sourceUrl) && navigator.onLine !== false && (!cached || stale);
        if (!refreshAllowed)
            return;
        try {
            const refreshed = await cacheRemoteIcon(sourceUrl, cacheKey, { maxBytes });
            if (!disposed && refreshed?.dataUrl) {
                hasCache = true;
                image.src = refreshed.dataUrl;
            }
        }
        catch (error) {
            // Keep the cached/live image if it already rendered. Only fall back when
            // nothing appeared after a reasonable amount of time.
            console.debug('[New Tab] Could not refresh icon cache:', sourceUrl, error);
            setTimeout(() => {
                if (!disposed && !hasCache && !image.complete && now() - startedAt > 1500)
                    showFallback();
            }, 1600);
        }
    })();
    return {
        element: image,
        dispose() { disposed = true; }
    };
}
export async function pruneIconCache(maxEntries = 256) {
    try {
        const records = await withStore('readonly', (store, resolve, reject) => {
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error || new Error('Icon cache prune read failed.'));
        });
        if (!Array.isArray(records) || records.length <= maxEntries)
            return 0;
        const recordsToDelete = records
            .sort((olderRecord, newerRecord) => (olderRecord.lastUsedAt || olderRecord.updatedAt || 0) - (newerRecord.lastUsedAt || newerRecord.updatedAt || 0))
            .slice(0, records.length - maxEntries);
        await withStore('readwrite', (store, resolve, reject) => {
            let pending = recordsToDelete.length;
            if (!pending) {
                resolve(0);
                return;
            }
            recordsToDelete.forEach((record) => {
                const request = store.delete(record.key);
                request.onsuccess = () => {
                    pending -= 1;
                    if (pending === 0)
                        resolve(recordsToDelete.length);
                };
                request.onerror = () => reject(request.error || new Error('Icon cache delete failed.'));
            });
        });
        return recordsToDelete.length;
    }
    catch (error) {
        console.warn('[New Tab] Could not prune icon cache:', error);
        return 0;
    }
}

