// @ts-check
/**
 * Persistence helpers for the new tab page.
 *
 * localJsonStore is the fast startup fallback. IndexedDB is the primary store
 * for larger user data such as backgrounds, notes, and shortcut lists.
 */
export const localJsonStore = {
    get(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        }
        catch {
            return null;
        }
    },
    set(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }
};
function isIndexedDbConnectionError(error) {
    const name = error?.name || '';
    const message = String(error?.message || error || '').toLowerCase();
    return name === 'InvalidStateError' || message.includes('closing') || message.includes('closed');
}
export const indexedDbStore = {
    database: null,
    opening: null,
    async init() {
        if (this.database)
            return true;
        if (this.opening)
            return this.opening;
        this.opening = new Promise((resolve, reject) => {
            const openRequest = indexedDB.open('newtab-db', 2);
            openRequest.onupgradeneeded = (event) => {
                const database = event.target.result;
                if (!database.objectStoreNames.contains('kv')) {
                    database.createObjectStore('kv', { keyPath: 'key' });
                }
            };
            openRequest.onsuccess = (event) => {
                const database = event.target.result;
                this.database = database;
                database.onversionchange = () => {
                    try {
                        database.close();
                    }
                    catch (ignoredValue) { }
                    if (this.database === database)
                        this.database = null;
                };
                database.onclose = () => {
                    if (this.database === database)
                        this.database = null;
                };
                resolve(true);
            };
            openRequest.onerror = () => reject(openRequest.error || new Error('Failed to open IndexedDB.'));
            openRequest.onblocked = () => console.warn('[New Tab] IndexedDB open is blocked by another tab.');
        }).finally(() => {
            this.opening = null;
        });
        return this.opening;
    },
    reset() {
        try {
            this.database?.close();
        }
        catch (ignoredValue) { }
        this.database = null;
        this.opening = null;
    },
    async get(key) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                await this.init();
                if (!this.database)
                    return undefined;
                return await new Promise((resolve, reject) => {
                    let transaction;
                    try {
                        transaction = this.database.transaction('kv', 'readonly');
                    }
                    catch (error) {
                        reject(error);
                        return;
                    }
                    const store = transaction.objectStore('kv');
                    const request = store.get(key);
                    request.onsuccess = () => resolve(request.result ? request.result.value : null);
                    request.onerror = () => reject(request.error || transaction.error || new Error('IndexedDB read failed.'));
                    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB read aborted.'));
                });
            }
            catch (error) {
                if (attempt === 0 && isIndexedDbConnectionError(error)) {
                    this.reset();
                    continue;
                }
                console.warn('[New Tab] Failed to read from IndexedDB:', error);
                return undefined;
            }
        }
        return undefined;
    },
    async set(key, value) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                await this.init();
                if (!this.database)
                    return false;
                return await new Promise((resolve, reject) => {
                    let transaction;
                    try {
                        transaction = this.database.transaction('kv', 'readwrite');
                    }
                    catch (error) {
                        reject(error);
                        return;
                    }
                    const store = transaction.objectStore('kv');
                    const request = store.put({ key, value });
                    request.onerror = () => reject(request.error || transaction.error || new Error('IndexedDB write failed.'));
                    transaction.oncomplete = () => resolve(true);
                    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
                    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted.'));
                });
            }
            catch (error) {
                if (attempt === 0 && isIndexedDbConnectionError(error)) {
                    this.reset();
                    continue;
                }
                console.warn('[New Tab] Failed to write to IndexedDB:', error);
                return false;
            }
        }
        return false;
    }
};

