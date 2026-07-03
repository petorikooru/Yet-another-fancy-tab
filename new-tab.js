// @ts-check
import { createDefaultAppState, createDefaultClockState, createDefaultLayoutState, createDefaultNotesState } from './scripts/defaults.js';
import { pruneIconCache } from './scripts/icon-cache.js';
import { escapeHtml, renderMarkdownToHtml, splitMarkdownTableRow, buildMarkdownTableRow } from './scripts/markdown.js';
import { indexedDbStore, localJsonStore } from './scripts/storage.js';
import { getAutoIconCacheKey, getFavicon, getRemoteIconCacheKey, mountRemoteIcon } from './scripts/shortcut-icons.js';
import { isInternalBrowserUrl, normalizeShortcutUrl, openShortcutUrl } from './scripts/url-utils.js';
import { optimizeImageFile } from './scripts/image-utils.js';
import { clamp, isMobileViewport, isTouchViewport, mobileViewportQuery, setResponsiveClasses, touchViewportQuery } from './scripts/viewport.js';
/**
 * @typedef {import('./scripts/types.js').AppState} AppState
 * @typedef {import('./scripts/types.js').Shortcut} Shortcut
 * @typedef {import('./scripts/types.js').BackupPayload} BackupPayload
 * @typedef {import('./scripts/types.js').ShortcutIconType} ShortcutIconType
 * @typedef {import('./scripts/types.js').BackgroundMode} BackgroundMode
 * @typedef {import('./scripts/types.js').TextAlignment} TextAlignment
 * @typedef {import('./scripts/types.js').CategoryOrientation} CategoryOrientation
 */
const backgroundElement = document.getElementById('bg');
const rootElement = document.documentElement;
/** @type {AppState} */
let appState = /** @type {AppState} */ (localJsonStore.get('ntStartup') || createDefaultAppState());
/** @type {Shortcut[]} */
let shortcuts = [];
/** @type {number | null} */
let editIndex = null;
/** @type {number | null} */
let saveTimer = null;
let presetCategoryForModal = '';
setResponsiveClasses();
// -----------------------------------------------------------------------------
// Startup state and persistence coordination
// -----------------------------------------------------------------------------
function createStartupCache() {
    return {
        mode: appState.mode,
        color: appState.color,
        imageUrl: appState.mode === 'url' ? appState.imageUrl : '',
        imageData: null,
        blur: appState.blur,
        bright: appState.bright,
        contrast: appState.contrast,
        clock: appState.clock,
        notes: {
            enabled: appState.notes?.enabled || false,
            content: '',
            fontSize: appState.notes?.fontSize ?? 0.92,
            opacity: appState.notes?.opacity ?? 0.9,
            accentColor: appState.notes?.accentColor || '#bae6fd',
            color: appState.notes?.color || '#f1f5f9'
        },
        categories: appState.categories || [],
        categoryStyles: appState.categoryStyles || {},
        categoryAlignments: appState.categoryAlignments || {},
        categoryOrientations: appState.categoryOrientations || {},
        layout: appState.layout || createDefaultLayoutState()
    };
}
function saveStartupCache() {
    // Lightweight fallback for fast startup and for moments when IndexedDB is
    // temporarily unavailable. Keep each write separate so a quota error in one
    // value does not prevent the others from being stored.
    try {
        localStorage.setItem('ntStartup', JSON.stringify(createStartupCache()));
    }
    catch (ignoredValue) { }
    try {
        localStorage.setItem('ntShortcutsCache', JSON.stringify(shortcuts));
    }
    catch (ignoredValue) { }
}
function normalizeDataShape({ persist = true } = {}) {
    let changed = false;
    const defaultState = createDefaultAppState();

    if (!appState || typeof appState !== 'object') {
        appState = defaultState;
        changed = true;
    }

    if (!appState.clock) {
        appState.clock = createDefaultClockState();
        changed = true;
    }
    if (!appState.notes) {
        appState.notes = createDefaultNotesState();
        changed = true;
    }
    if (!Array.isArray(appState.categories)) {
        appState.categories = [];
        changed = true;
    }
    if (!appState.categoryStyles) {
        appState.categoryStyles = {};
        changed = true;
    }
    if (!appState.categoryAlignments) {
        appState.categoryAlignments = {};
        changed = true;
    }
    if (!appState.categoryOrientations) {
        appState.categoryOrientations = {};
        changed = true;
    }
    if (!appState.layout) {
        appState.layout = createDefaultLayoutState();
        changed = true;
    }
    if (!appState.layout.clock) {
        appState.layout.clock = createDefaultLayoutState().clock;
        changed = true;
    }
    if (!appState.layout.notes) {
        appState.layout.notes = createDefaultLayoutState().notes;
        changed = true;
    }

    shortcuts = shortcuts.map(shortcut => {
        const normalizedShortcut = {
            name: shortcut.name || '',
            url: normalizeShortcutUrl(shortcut.url || ''),
            category: shortcut.category || null,
            iconType: shortcut.iconType || 'auto',
            iconValue: shortcut.iconValue || null
        };

        if (normalizedShortcut !== shortcut) {
            changed = true;
        }

        return normalizedShortcut;
    });

    if (changed && persist) {
        saveAll(true);
    }
}
/**
 * Persist app state and shortcuts.
 *
 * Passing `immediate = true` returns the save promise so callers can wait for
 * important writes before doing follow-up work, such as reloading the page.
 *
 * @param {boolean} [immediate=false]
 * @returns {Promise<void> | void}
 */
function saveAll(immediate = false) {
    const doSave = async () => {
        try {
            // First keep a non-destructive local fallback. Do not delete legacy
            // localStorage data until both IndexedDB writes complete successfully.
            saveStartupCache();
            const [stateSaved, shortcutsSaved] = await Promise.all([
                indexedDbStore.set('ntState', appState),
                indexedDbStore.set('ntShortcuts', shortcuts)
            ]);
            if (!stateSaved || !shortcutsSaved) {
                throw new Error('One or more IndexedDB writes failed. Local fallback was kept.');
            }
            saveStartupCache();
        }
        catch (error) {
            console.error('[New Tab] Failed to save data to IndexedDB:', error);
        }
    };
    if (immediate) {
        clearTimeout(saveTimer);
        return doSave();
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 100);
}
// -----------------------------------------------------------------------------
// Background rendering and controls
// -----------------------------------------------------------------------------
function applyBackground() {
    const effectsSection = document.getElementById('fx-section');
    const empty = document.getElementById('effects-empty');
    if (appState.mode === 'color') {
        backgroundElement.style.backgroundImage = 'none';
        backgroundElement.style.backgroundColor = appState.color;
        if (effectsSection) {
            Array.from(effectsSection.children).forEach(childElement => { if (childElement.id !== 'effects-empty' && !childElement.classList.contains('panel-title'))
                childElement.style.display = 'none'; });
        }
        if (empty)
            empty.style.display = 'block';
    }
    else {
        const backgroundSource = appState.mode === 'file' ? appState.imageData : appState.imageUrl;
        if (backgroundSource) {
            backgroundElement.style.backgroundImage = `url(${backgroundSource})`;
            backgroundElement.style.backgroundColor = '#000';
        }
        if (effectsSection) {
            Array.from(effectsSection.children).forEach(childElement => { if (childElement.id !== 'effects-empty')
                childElement.style.display = 'flex';
            else
                childElement.style.display = 'none'; });
        }
    }
    rootElement.style.setProperty('--blur', appState.blur + 'px');
    rootElement.style.setProperty('--brightness', String(appState.bright / 100));
    rootElement.style.setProperty('--contrast', String(appState.contrast / 100));
}
// -----------------------------------------------------------------------------
// Clock widget
// -----------------------------------------------------------------------------
function applyClock() {
    const clockElement = document.getElementById('clock');
    const dateElement = document.getElementById('date');
    const wrap = document.getElementById('clock-wrap');
    const main = document.getElementById('main');
    if (!clockElement || !wrap || !main)
        return;
    if (appState.clock.enabled === false) {
        wrap.classList.add('clock-disabled');
        return;
    }
    wrap.classList.remove('clock-disabled');
    const mobile = isMobileViewport();
    const maxClockRem = mobile ? Math.max(3.6, Math.min(6.4, window.innerWidth / 58)) : 15;
    const effectiveClockSize = mobile ? Math.min(appState.clock.size, maxClockRem) : appState.clock.size;
    const effectiveDateSize = mobile ? Math.min(appState.clock.dateSize, 1.1) : appState.clock.dateSize;
    clockElement.style.fontSize = `${effectiveClockSize}rem`;
    dateElement.style.fontSize = `${effectiveDateSize}rem`;
    clockElement.style.color = appState.clock.color;
    clockElement.style.fontWeight = String(appState.clock.weight);
    dateElement.style.color = appState.clock.dateColor;
    dateElement.style.fontWeight = String(appState.clock.dateWeight);
    wrap.style.textAlign = appState.clock.align;
    const intensity = appState.clock.shadowIntensity;
    let shadow = `0 2px ${Math.round(10 * intensity + 6)}px rgba(0,0,0,${0.45 + intensity * 0.25})`;
    if (appState.clock.glow) {
        shadow += `, 0 0 ${Math.round(18 * intensity + 12)}px rgba(186,230,253,0.35), 0 0 ${Math.round(32 * intensity + 20)}px rgba(186,230,253,0.15)`;
    }
    clockElement.style.textShadow = shadow;
    dateElement.style.textShadow = `0 1px 6px rgba(0,0,0,${0.35 + intensity * 0.2})`;
    if (!appState.layout.clock || !appState.layout.clock.absolute) {
        main.style.position = 'relative';
        wrap.style.position = 'static';
        wrap.style.top = '';
        wrap.style.left = '';
        wrap.style.transform = '';
        wrap.style.margin = '';
        main.style.justifyContent = 'center';
        main.style.alignItems = 'center';
        main.style.paddingTop = '20px';
        main.style.paddingBottom = '20px';
    }
}
function initClockControls() {
    const enabledElement = document.getElementById('clock-enabled');
    const clockSection = document.getElementById('clock-section');
    const updateClockEnabledUi = () => {
        const isEnabled = appState.clock.enabled !== false;
        if (enabledElement)
            enabledElement.checked = isEnabled;
        if (clockSection)
            clockSection.classList.toggle('clock-controls-disabled', !isEnabled);
        applyClock();
    };
    if (enabledElement && !enabledElement.dataset.wired) {
        enabledElement.addEventListener('change', () => {
            appState.clock.enabled = enabledElement.checked;
            updateClockEnabledUi();
            saveAll(true);
        });
        enabledElement.dataset.wired = 'true';
    }
    updateClockEnabledUi();
    const sizeElement = document.getElementById('clock-size');
    const sizeValueElementElement = document.getElementById('clock-size-val');
    if (sizeElement && sizeValueElementElement) {
        sizeElement.value = appState.clock.size;
        sizeValueElementElement.textContent = appState.clock.size.toFixed(1) + 'rem';
        sizeElement.addEventListener('input', () => {
            appState.clock.size = parseFloat(sizeElement.value);
            sizeValueElementElement.textContent = appState.clock.size.toFixed(1) + 'rem';
            saveAll();
            applyClock();
        });
    }
    const dateSizeElement = document.getElementById('date-size');
    const dateSizeValueElement = document.getElementById('date-size-val');
    if (dateSizeElement && dateSizeValueElement) {
        dateSizeElement.value = appState.clock.dateSize;
        dateSizeValueElement.textContent = appState.clock.dateSize.toFixed(2) + 'rem';
        dateSizeElement.addEventListener('input', () => {
            appState.clock.dateSize = parseFloat(dateSizeElement.value);
            dateSizeValueElement.textContent = appState.clock.dateSize.toFixed(2) + 'rem';
            saveAll();
            applyClock();
        });
    }
    const alignElement = document.getElementById('clock-align');
    if (alignElement) {
        alignElement.value = appState.clock.align;
        alignElement.addEventListener('change', () => {
            appState.clock.align = alignElement.value;
            saveAll();
            applyClock();
        });
    }
    const colorElement = document.getElementById('clock-color');
    if (colorElement) {
        colorElement.value = appState.clock.color;
        colorElement.addEventListener('input', () => { appState.clock.color = colorElement.value; saveAll(); applyClock(); });
    }
    const weightElement = document.getElementById('clock-weight');
    if (weightElement) {
        weightElement.value = appState.clock.weight;
        weightElement.addEventListener('change', () => { appState.clock.weight = parseInt(weightElement.value); saveAll(); applyClock(); });
    }
    const dateColorElement = document.getElementById('date-color');
    if (dateColorElement) {
        dateColorElement.value = appState.clock.dateColor;
        dateColorElement.addEventListener('input', () => { appState.clock.dateColor = dateColorElement.value; saveAll(); applyClock(); });
    }
    const dateWeightElement = document.getElementById('date-weight');
    if (dateWeightElement) {
        dateWeightElement.value = appState.clock.dateWeight;
        dateWeightElement.addEventListener('change', () => { appState.clock.dateWeight = parseInt(dateWeightElement.value); saveAll(); applyClock(); });
    }
    const shadowElement = document.getElementById('clock-shadow');
    const shadowValueElement = document.getElementById('clock-shadow-val');
    if (shadowElement && shadowValueElement) {
        shadowElement.value = appState.clock.shadowIntensity;
        shadowValueElement.textContent = Math.round(appState.clock.shadowIntensity * 100) + '%';
        shadowElement.addEventListener('input', () => { appState.clock.shadowIntensity = parseFloat(shadowElement.value); shadowValueElement.textContent = Math.round(appState.clock.shadowIntensity * 100) + '%'; saveAll(); applyClock(); });
    }
    const glowElement = document.getElementById('clock-glow');
    if (glowElement) {
        glowElement.checked = appState.clock.glow;
        glowElement.addEventListener('change', () => { appState.clock.glow = glowElement.checked; saveAll(); applyClock(); });
    }
    const resetButton = document.getElementById('reset-clock');
    if (resetButton) {
        resetButton.addEventListener('click', () => {
            appState.clock = createDefaultClockState();
            saveAll(true);
            if (sizeElement) {
                sizeElement.value = 5.5;
                sizeValueElementElement.textContent = '5.5rem';
            }
            if (dateSizeElement) {
                dateSizeElement.value = 1.05;
                dateSizeValueElement.textContent = '1.05rem';
            }
            if (alignElement) {
                alignElement.value = 'center';
            }
            if (colorElement)
                colorElement.value = '#ffffff';
            if (weightElement)
                weightElement.value = 200;
            if (dateColorElement)
                dateColorElement.value = '#ffffff';
            if (dateWeightElement)
                dateWeightElement.value = 300;
            if (shadowElement) {
                shadowElement.value = 0.6;
                shadowValueElement.textContent = '60%';
            }
            if (glowElement)
                glowElement.checked = false;
            updateClockEnabledUi();
        });
    }
}
// -----------------------------------------------------------------------------
// Notes widget
// -----------------------------------------------------------------------------
function initNotes() {
    const widget = document.getElementById('notes-widget');
    const textarea = document.getElementById('notes-area');
    const preview = document.getElementById('notes-preview');
    if (!widget || !textarea || !preview)
        return;
    widget.style.display = appState.notes.enabled ? 'flex' : 'none';
    textarea.value = appState.notes.content || '';
    updateNotesFromState();
    preview.innerHTML = renderMarkdownToHtml(appState.notes.content);
    preview.addEventListener('click', (event) => {
        if (event.target.tagName === 'INPUT' && event.target.type === 'checkbox')
            return;
        if (event.target.tagName === 'A')
            return;
        preview.style.display = 'none';
        textarea.style.display = 'block';
        textarea.focus();
    });
    textarea.addEventListener('blur', () => {
        textarea.style.display = 'none';
        preview.style.display = 'block';
        preview.innerHTML = renderMarkdownToHtml(textarea.value);
        appState.notes.content = textarea.value;
        saveAll();
    });
    preview.addEventListener('change', (event) => {
        if (event.target.type === 'checkbox') {
            const lineIndex = parseInt(event.target.dataset.line, 10);
            if (Number.isNaN(lineIndex))
                return;
            const lines = appState.notes.content.split('\n');
            const checkedMarker = event.target.checked ? '- [x]' : '- [ ]';
            if (event.target.dataset.tableCell !== undefined) {
                const cellIndex = parseInt(event.target.dataset.tableCell, 10);
                const cells = splitMarkdownTableRow(lines[lineIndex] || '');
                if (!Number.isNaN(cellIndex) && cells[cellIndex] !== undefined) {
                    cells[cellIndex] = cells[cellIndex].replace(/- \[(x| )\]/i, checkedMarker);
                    lines[lineIndex] = buildMarkdownTableRow(cells);
                }
            }
            else if (event.target.checked) {
                lines[lineIndex] = lines[lineIndex].replace(/^(\s*)- \[(x| )\]/i, '$1- [x]');
            }
            else {
                lines[lineIndex] = lines[lineIndex].replace(/^(\s*)- \[(x| )\]/i, '$1- [ ]');
            }
            appState.notes.content = lines.join('\n');
            textarea.value = appState.notes.content;
            saveAll();
            setTimeout(() => { preview.innerHTML = renderMarkdownToHtml(appState.notes.content); }, 50);
        }
    });
}
function updateNotesFromState() {
    const widget = document.getElementById('notes-widget');
    const textarea = document.getElementById('notes-area');
    const preview = document.getElementById('notes-preview');
    if (!widget || !textarea || !preview)
        return;
    widget.style.display = appState.notes.enabled ? 'flex' : 'none';
    widget.style.opacity = String(appState.notes.opacity);
    textarea.style.fontSize = appState.notes.fontSize + 'rem';
    preview.style.fontSize = appState.notes.fontSize + 'rem';
    widget.style.setProperty('--notes-accent', appState.notes.accentColor);
    widget.style.setProperty('--notes-color', appState.notes.color);
}
function initNotesControls() {
    const enabledElement = document.getElementById('notes-enabled');
    const fontElement = document.getElementById('notes-font');
    const fontValueElement = document.getElementById('notes-font-val');
    const opacityElement = document.getElementById('notes-opacity');
    const opacityValueElement = document.getElementById('notes-opacity-val');
    const accentElement = document.getElementById('notes-accent');
    const colorElement = document.getElementById('notes-color');
    if (enabledElement) {
        enabledElement.checked = appState.notes.enabled;
        enabledElement.addEventListener('change', () => { appState.notes.enabled = enabledElement.checked; saveAll(); updateNotesFromState(); });
    }
    if (fontElement && fontValueElement) {
        fontElement.value = appState.notes.fontSize;
        fontValueElement.textContent = appState.notes.fontSize.toFixed(2) + 'rem';
        fontElement.addEventListener('input', () => { appState.notes.fontSize = parseFloat(fontElement.value); fontValueElement.textContent = appState.notes.fontSize.toFixed(2) + 'rem'; saveAll(); updateNotesFromState(); });
    }
    if (opacityElement && opacityValueElement) {
        opacityElement.value = appState.notes.opacity;
        opacityValueElement.textContent = Math.round(appState.notes.opacity * 100) + '%';
        opacityElement.addEventListener('input', () => { appState.notes.opacity = parseFloat(opacityElement.value); opacityValueElement.textContent = Math.round(appState.notes.opacity * 100) + '%'; saveAll(); updateNotesFromState(); });
    }
    if (accentElement) {
        accentElement.value = appState.notes.accentColor;
        accentElement.addEventListener('input', () => { appState.notes.accentColor = accentElement.value; saveAll(); updateNotesFromState(); });
    }
    if (colorElement) {
        colorElement.value = appState.notes.color;
        colorElement.addEventListener('input', () => { appState.notes.color = colorElement.value; saveAll(); updateNotesFromState(); });
    }
    const resetButton = document.getElementById('reset-notes');
    if (resetButton) {
        resetButton.addEventListener('click', () => {
            appState.notes = createDefaultNotesState();
            saveAll(true);
            if (enabledElement)
                enabledElement.checked = false;
            if (fontElement) {
                fontElement.value = 0.92;
                fontValueElement.textContent = '0.92rem';
            }
            if (opacityElement) {
                opacityElement.value = 0.9;
                opacityValueElement.textContent = '90%';
            }
            if (accentElement)
                accentElement.value = '#bae6fd';
            if (colorElement)
                colorElement.value = '#f1f5f9';
            updateNotesFromState();
            const textarea = document.getElementById('notes-area');
            const preview = document.getElementById('notes-preview');
            if (textarea)
                textarea.value = '';
            if (preview)
                preview.innerHTML = renderMarkdownToHtml('');
        });
    }
}
// -----------------------------------------------------------------------------
// Widget layout and positioning
// -----------------------------------------------------------------------------
function applyLayoutToWidget(element) {
    const key = element.dataset.layoutKey;
    if (!key || !appState.layout[key])
        return;
    const savedLayout = appState.layout[key];
    const mobile = isMobileViewport();
    // Desktop custom positions can be too wide/off-screen on phones. In normal
    // mobile view, keep widgets in the natural document flow so the page scrolls.
    if (mobile && savedLayout.absolute && !window.dragModeActive) {
        element.style.position = 'static';
        element.style.left = '';
        element.style.top = '';
        element.style.transform = '';
        element.style.margin = '';
        element.style.zIndex = '';
        element.style.maxWidth = '100%';
        if (savedLayout.width && savedLayout.width > 80)
            element.style.width = `min(${savedLayout.width}px, 100%)`;
        if (savedLayout.height && savedLayout.height > 80 && key !== 'clock') {
            element.style.height = Math.min(savedLayout.height, Math.floor(window.innerHeight * 0.58)) + 'px';
        }
        return;
    }
    if (savedLayout.absolute) {
        element.style.position = 'absolute';
        const margin = mobile ? 8 : 0;
        const elementWidth = savedLayout.width || element.offsetWidth || 80;
        const elementHeight = savedLayout.height || element.offsetHeight || 80;
        let positionX = Math.max(margin, savedLayout.positionX || 0);
        let positionY = Math.max(margin, savedLayout.positionY || 0);
        positionX = Math.min(positionX, Math.max(margin, window.innerWidth - elementWidth - margin));
        positionY = Math.min(positionY, Math.max(margin, window.innerHeight - elementHeight - margin));
        element.style.left = `${positionX}px`;
        element.style.top = `${positionY}px`;
        element.style.zIndex = '10';
    }
    if (savedLayout.width && savedLayout.width > 80)
        element.style.width = mobile ? `min(${savedLayout.width}px, 100%)` : savedLayout.width + 'px';
    if (savedLayout.height && savedLayout.height > 80 && key !== 'clock')
        element.style.height = savedLayout.height + 'px';
}
// -----------------------------------------------------------------------------
// Shortcut rendering and editing
// -----------------------------------------------------------------------------
function renderShortcuts() {
    const main = document.getElementById('main');
    document.querySelectorAll('.cat-widget').forEach(element => element.remove());
    const groups = {};
    const uncategorized = [];
    appState.categories.forEach(categoryName => groups[categoryName] = []);
    shortcuts.forEach((shortcut, originalIndex) => {
        const categoryName = shortcut.category || null;
        if (!categoryName) {
            uncategorized.push({ ...shortcut, shortcutIndex: originalIndex });
        }
        else {
            if (!groups[categoryName])
                groups[categoryName] = [];
            groups[categoryName].push({ ...shortcut, shortcutIndex: originalIndex });
        }
    });
    const createCategoryWidget = (categoryName, items) => {
        const categoryKey = categoryName || 'Uncategorized';
        const layoutKey = 'cat_' + categoryKey;
        const currentAlign = appState.categoryAlignments[categoryKey] || 'center';
        const currentOrient = appState.categoryOrientations[categoryKey] || 'row';
        const style = appState.categoryStyles[categoryKey] || { size: 56, color: '#ffffff' };
        const wrapper = document.createElement('div');
        wrapper.className = 'cat-widget draggable-widget';
        wrapper.dataset.layoutKey = layoutKey;
        wrapper.style.setProperty('--sc-size', style.size + 'px');
        wrapper.style.setProperty('--sc-img-size', (style.size * 0.55) + 'px');
        wrapper.style.setProperty('--sc-color', style.color);
        const header = document.createElement('div');
        header.className = 'cat-header';
        header.innerHTML = `
      <span>${categoryKey}</span>
      <span class="cat-count">${items.length}</span>
      <span class="cat-align" style="margin-left:auto; display:flex; gap:4px; font-size:0.9rem; opacity:0.7;">
        <span data-align="left" style="cursor:pointer; padding:0 3px; ${currentAlign === 'left' ? 'color:#bae6fd; font-weight:700;' : ''}">L</span>
        <span data-align="center" style="cursor:pointer; padding:0 3px; ${currentAlign === 'center' ? 'color:#bae6fd; font-weight:700;' : ''}">C</span>
        <span data-align="right" style="cursor:pointer; padding:0 3px; ${currentAlign === 'right' ? 'color:#bae6fd; font-weight:700;' : ''}">R</span>
      </span>
      <span class="cat-orient" style="margin-left:8px; display:flex; gap:2px; font-size:0.85rem; opacity:0.6;">
        <span data-orient="row" style="cursor:pointer; padding:1px 4px; ${currentOrient === 'row' ? 'color:#bae6fd;' : ''}"><span class="nf-icon">󰕰</span></span>
        <span data-orient="column" style="cursor:pointer; padding:1px 4px; ${currentOrient === 'column' ? 'color:#bae6fd;' : ''}"><span class="nf-icon">󰕮</span></span>
      </span>
    `;
        header.querySelectorAll('.cat-align span').forEach(span => {
            span.addEventListener('click', (event) => {
                event.stopPropagation();
                appState.categoryAlignments[categoryKey] = /** @type {TextAlignment} */ (span.dataset.align || 'center');
                saveAll(true);
                renderShortcuts();
            });
        });
        header.querySelectorAll('.cat-orient [data-orient]').forEach(orientationButton => {
            orientationButton.addEventListener('click', (event) => {
                event.stopPropagation();
                const nextOrientation = orientationButton.dataset.orient;
                if (!nextOrientation)
                    return;
                appState.categoryOrientations[categoryKey] = /** @type {CategoryOrientation} */ (nextOrientation);
                saveAll(true);
                renderShortcuts();
            });
        });
        header.addEventListener('dragover', (event) => { event.preventDefault(); header.style.background = 'rgba(186,230,253,0.15)'; });
        header.addEventListener('dragleave', () => { header.style.background = ''; });
        header.addEventListener('drop', (event) => {
            event.preventDefault();
            header.style.background = '';
            const fromIndex = parseInt(event.dataTransfer.getData('text/plain'));
            if (isNaN(fromIndex))
                return;
            const moved = shortcuts[fromIndex];
            if (moved)
                moved.category = categoryName || null;
            saveAll(true);
            renderShortcuts();
        });
        const catContainer = document.createElement('div');
        catContainer.style.display = 'flex';
        catContainer.style.gap = '14px';
        catContainer.style.justifyContent = currentAlign === 'left' ? 'flex-start' : currentAlign === 'right' ? 'flex-end' : 'center';
        if (currentOrient === 'column') {
            catContainer.style.flexDirection = 'column';
            catContainer.style.alignItems = currentAlign === 'left' ? 'flex-start' : currentAlign === 'right' ? 'flex-end' : 'center';
            catContainer.style.flexWrap = 'nowrap';
        }
        else {
            catContainer.style.flexWrap = 'wrap';
            catContainer.style.flexDirection = 'row';
        }
        catContainer.style.maxWidth = '780px';
        catContainer.style.width = '100%';
        items.forEach(item => { catContainer.appendChild(createShortcutElement(item, item.shortcutIndex)); });
        const addButton = document.createElement('div');
        addButton.className = 'shortcut add-btn';
        addButton.dataset.categoryName = categoryName || '';
        addButton.innerHTML = `<div class="icon"><span class="nf-icon">󰐕</span></div><span class="label">Add</span>`;
        addButton.addEventListener('click', (event) => {
            presetCategoryForModal = event.currentTarget.dataset.categoryName;
            openAddModal();
        });
        catContainer.appendChild(addButton);
        wrapper.appendChild(header);
        wrapper.appendChild(catContainer);
        const handle = document.createElement('div');
        handle.className = 'resize-handle';
        wrapper.appendChild(handle);
        applyLayoutToWidget(wrapper);
        if (window.dragModeActive)
            wrapper.style.boxShadow = '0 0 0 2px rgba(186,230,253,0.6)';
        return wrapper;
    };
    if (uncategorized.length > 0 || appState.categories.length === 0) {
        main.appendChild(createCategoryWidget(null, uncategorized));
    }
    Object.keys(groups).sort().forEach(categoryName => {
        main.appendChild(createCategoryWidget(categoryName, groups[categoryName]));
    });
    syncDragModeVisuals();
}
function isSingleNerdFontGlyph(value) {
    const text = String(value || '').trim();
    const codepoints = Array.from(text);
    if (codepoints.length !== 1)
        return false;
    const codepoint = codepoints[0].codePointAt(0);
    return ((codepoint >= 0xe000 && codepoint <= 0xf8ff) ||
        (codepoint >= 0xf0000 && codepoint <= 0x10ffff));
}
function renderShortcutTextIcon(value) {
    const safeValue = escapeHtml(String(value || '').trim() || '?');
    const nerdClass = isSingleNerdFontGlyph(value) ? ' nerd-glyph-icon' : '';
    return `<span class="shortcut-text-icon${nerdClass}" aria-hidden="true">${safeValue}</span>`;
}
function setIconPreview(mode, value = '') {
    const preview = document.getElementById('icon-preview');
    const previewImageElement = document.getElementById('icon-preview-img');
    const previewTextElement = document.getElementById('icon-preview-text');
    if (!preview)
        return;
    preview.classList.remove('text-preview');
    preview.style.display = 'none';
    if (previewImageElement)
        previewImageElement.removeAttribute('src');
    if (previewTextElement) {
        previewTextElement.textContent = '';
        previewTextElement.classList.remove('nerd-glyph-icon');
    }
    if (mode === 'text' && String(value || '').trim()) {
        preview.style.display = 'flex';
        preview.classList.add('text-preview');
        if (previewTextElement) {
            previewTextElement.textContent = String(value || '').trim();
            previewTextElement.classList.toggle('nerd-glyph-icon', isSingleNerdFontGlyph(value));
        }
        return;
    }
    if ((mode === 'url' || mode === 'custom') && String(value || '').trim()) {
        preview.style.display = 'flex';
        if (previewImageElement)
            previewImageElement.src = String(value || '').trim();
    }
}
function createShortcutElement(shortcut, shortcutIndex) {
    const shortcutElement = document.createElement('a');
    shortcutElement.className = 'shortcut';
    shortcutElement.href = normalizeShortcutUrl(shortcut.url || '');
    shortcutElement.draggable = !isTouchViewport();
    shortcutElement.dataset.shortcutIndex = shortcutIndex;
    shortcutElement.setAttribute('aria-label', `Open ${shortcut.name}`);
    const iconHostClass = shortcut.iconType === 'text' && shortcut.iconValue ? 'icon text-icon-host' : 'icon';
    shortcutElement.innerHTML = `
    <div class="shortcut-inner">
      <div class="${iconHostClass}" data-role="shortcut-icon"></div>
      <span class="remove-btn" data-i="${shortcutIndex}"><span class="nf-icon">󰅖</span></span>
      <span class="edit-btn" data-i="${shortcutIndex}"><span class="nf-icon">󰏫</span></span>
    </div>
    <span class="label">${escapeHtml(shortcut.name)}</span>
  `;
    const iconHost = shortcutElement.querySelector('[data-role="shortcut-icon"]');
    if (iconHost) {
        if (shortcut.iconType === 'text' && shortcut.iconValue) {
            iconHost.innerHTML = renderShortcutTextIcon(shortcut.iconValue);
        }
        else if (shortcut.iconType === 'custom' && shortcut.iconValue) {
            // Uploaded icons are already stored as local data URLs and work offline.
            mountRemoteIcon(iconHost, shortcut.iconValue, '', shortcut.name || '');
        }
        else if (shortcut.iconType === 'url' && shortcut.iconValue) {
            mountRemoteIcon(iconHost, shortcut.iconValue, getRemoteIconCacheKey(shortcut.iconValue), shortcut.name || '');
        }
        else {
            const faviconUrl = getFavicon(shortcut.url);
            mountRemoteIcon(iconHost, faviconUrl, getAutoIconCacheKey(shortcut.url), shortcut.name || '');
        }
    }
    shortcutElement.addEventListener('click', (event) => {
        if (window.dragModeActive) {
            event.preventDefault();
            return;
        }
        const targetUrl = normalizeShortcutUrl(shortcut.url || '');
        if (isInternalBrowserUrl(targetUrl)) {
            event.preventDefault();
            openShortcutUrl(targetUrl);
        }
    });
    shortcutElement.addEventListener('dragstart', (event) => {
        event.dataTransfer.setData('text/plain', shortcutIndex.toString());
        event.dataTransfer.effectAllowed = 'move';
        shortcutElement.style.opacity = '0.4';
        event.stopImmediatePropagation();
    });
    shortcutElement.addEventListener('dragend', () => { shortcutElement.style.opacity = '1'; });
    shortcutElement.addEventListener('dragover', (event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        shortcutElement.style.outline = '1px dashed #bae6fd';
        shortcutElement.style.outlineOffset = '-2px';
    });
    shortcutElement.addEventListener('dragleave', () => { shortcutElement.style.outline = ''; });
    shortcutElement.addEventListener('drop', (event) => {
        event.preventDefault();
        shortcutElement.style.outline = '';
        const fromIndex = parseInt(event.dataTransfer.getData('text/plain'));
        const toIndex = shortcutIndex;
        if (fromIndex === toIndex || isNaN(fromIndex))
            return;
        const [moved] = shortcuts.splice(fromIndex, 1);
        shortcuts.splice(toIndex, 0, moved);
        saveAll(true);
        renderShortcuts();
    });
    shortcutElement.querySelector('.remove-btn').addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (confirm(`Remove "${shortcut.name}"?`)) {
            shortcuts.splice(shortcutIndex, 1);
            saveAll(true);
            renderShortcuts();
        }
    });
    shortcutElement.querySelector('.edit-btn').addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openEditModal(shortcutIndex);
    });
    return shortcutElement;
}
function resetIconUi(type = 'auto', value = null) {
    const autoButton = document.getElementById('icon-auto');
    const textButton = document.getElementById('icon-text-btn');
    const urlButton = document.getElementById('icon-url-btn');
    const uploadButton = document.getElementById('icon-upload-btn');
    const textInput = document.getElementById('sc-icon-text');
    const urlInput = document.getElementById('sc-icon-url');
    const uploadRow = document.getElementById('icon-upload-row');
    const uploadTrigger = document.getElementById('icon-upload-trigger');
    const modalBox = document.getElementById('modal-box');
    [autoButton, textButton, urlButton, uploadButton].forEach(button => button && button.classList.remove('active'));
    if (textInput)
        textInput.classList.add('hidden');
    if (urlInput)
        urlInput.classList.add('hidden');
    if (uploadRow)
        uploadRow.style.display = 'none';
    const currentType = type || 'auto';
    const currentValue = value || '';
    if (currentType === 'auto') {
        autoButton && autoButton.classList.add('active');
        setIconPreview('auto');
    }
    else if (currentType === 'text') {
        textButton && textButton.classList.add('active');
        if (textInput) {
            textInput.classList.remove('hidden');
            textInput.value = currentValue;
            setTimeout(() => textInput.focus(), 0);
        }
        setIconPreview('text', currentValue);
    }
    else if (currentType === 'url') {
        urlButton && urlButton.classList.add('active');
        if (urlInput) {
            urlInput.classList.remove('hidden');
            urlInput.value = currentValue;
        }
        setIconPreview('url', currentValue);
    }
    else if (currentType === 'custom') {
        uploadButton && uploadButton.classList.add('active');
        if (uploadRow)
            uploadRow.style.display = 'block';
        setIconPreview('custom', currentValue);
    }
    if (modalBox) {
        modalBox.dataset.iconType = currentType;
        modalBox.dataset.iconValue = currentValue;
    }
    if (autoButton && !autoButton.dataset.wired) {
        autoButton.addEventListener('click', () => {
            resetIconUi('auto');
            if (modalBox) {
                modalBox.dataset.iconType = 'auto';
                modalBox.dataset.iconValue = '';
            }
        });
        autoButton.dataset.wired = 'true';
    }
    if (textButton && !textButton.dataset.wired) {
        textButton.addEventListener('click', () => {
            const nextValue = textInput ? textInput.value.trim() : '';
            resetIconUi('text', nextValue);
            if (modalBox) {
                modalBox.dataset.iconType = 'text';
                modalBox.dataset.iconValue = nextValue;
            }
        });
        textButton.dataset.wired = 'true';
    }
    if (urlButton && !urlButton.dataset.wired) {
        urlButton.addEventListener('click', () => {
            const nextValue = urlInput ? urlInput.value.trim() : '';
            resetIconUi('url', nextValue);
            if (modalBox) {
                modalBox.dataset.iconType = 'url';
                modalBox.dataset.iconValue = nextValue;
            }
        });
        urlButton.dataset.wired = 'true';
    }
    if (uploadButton && !uploadButton.dataset.wired) {
        uploadButton.addEventListener('click', () => {
            resetIconUi('custom', modalBox ? modalBox.dataset.iconValue : '');
            const fileInput = document.getElementById('sc-icon-file');
            if (fileInput)
                fileInput.click();
        });
        uploadButton.dataset.wired = 'true';
    }
    if (uploadTrigger && !uploadTrigger.dataset.wired) {
        uploadTrigger.addEventListener('click', () => {
            const fileInput = document.getElementById('sc-icon-file');
            if (fileInput)
                fileInput.click();
        });
        uploadTrigger.dataset.wired = 'true';
    }
    if (textInput && !textInput.dataset.wired) {
        textInput.addEventListener('input', () => {
            const nextValue = textInput.value.trim();
            if (modalBox) {
                modalBox.dataset.iconType = 'text';
                modalBox.dataset.iconValue = nextValue;
            }
            setIconPreview('text', nextValue);
        });
        textInput.dataset.wired = 'true';
    }
    if (urlInput && !urlInput.dataset.wired) {
        urlInput.addEventListener('input', () => {
            const nextValue = urlInput.value.trim();
            if (modalBox) {
                modalBox.dataset.iconType = 'url';
                modalBox.dataset.iconValue = nextValue;
            }
            setIconPreview('url', nextValue);
        });
        urlInput.dataset.wired = 'true';
    }
    const fileInput = document.getElementById('sc-icon-file');
    if (fileInput && !fileInput.dataset.wired) {
        fileInput.addEventListener('change', async (event) => {
            const file = event.target.files[0];
            if (!file)
                return;
            try {
                const dataUrl = await optimizeImageFile(file, 256, 0.84);
                if (modalBox) {
                    modalBox.dataset.iconType = 'custom';
                    modalBox.dataset.iconValue = dataUrl;
                }
                if (uploadRow)
                    uploadRow.style.display = 'block';
                if (uploadButton)
                    uploadButton.classList.add('active');
                setIconPreview('custom', dataUrl);
            }
            catch (error) {
                console.error('[New Tab] Failed to read icon file', error);
                alert('Could not read that icon file. Try a smaller image.');
            }
        });
        fileInput.dataset.wired = 'true';
    }
}
function populateCategorySelect(currentCategory) {
    const select = document.getElementById('sc-category');
    if (!select)
        return;
    select.innerHTML = '';
    const noneOption = document.createElement('option');
    noneOption.value = '';
    noneOption.textContent = 'Uncategorized';
    if (!currentCategory)
        noneOption.selected = true;
    select.appendChild(noneOption);
    appState.categories.forEach(categoryName => {
        const option = document.createElement('option');
        option.value = categoryName;
        option.textContent = categoryName;
        if (categoryName === currentCategory)
            option.selected = true;
        select.appendChild(option);
    });
}
// -----------------------------------------------------------------------------
// Category settings
// -----------------------------------------------------------------------------
function initCategoryControls() {
    const newCategoryButton = document.getElementById('new-category-btn');
    if (newCategoryButton) {
        newCategoryButton.addEventListener('click', () => {
            const name = prompt('New category name:');
            if (!name || !name.trim())
                return;
            const trimmed = name.trim();
            if (appState.categories.includes(trimmed)) {
                alert('Category already exists');
                return;
            }
            appState.categories.push(trimmed);
            saveAll(true);
            renderCategoryList();
            renderShortcuts();
        });
    }
    renderCategoryList();
}
function renderCategoryList() {
    const container = document.getElementById('category-list');
    if (!container)
        return;
    container.innerHTML = '';
    const allCategories = ['Uncategorized', ...appState.categories];
    allCategories.forEach((categoryName, unusedIndex) => {
        const isUncategorized = categoryName === 'Uncategorized';
        const style = appState.categoryStyles[categoryName] || { size: 56, color: '#ffffff' };
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; flex-direction:column; gap:6px; padding:10px; background:rgba(255,255,255,0.06); border-radius:14px; margin-bottom:6px; transition:background 0.2s;';
        const topRow = document.createElement('div');
        topRow.style.cssText = 'display:flex; align-items:center; gap:6px; font-size:0.82rem;';
        topRow.innerHTML = `
      <span style="flex:1; overflow:hidden; text-overflow:ellipsis; font-weight:600;">${categoryName}</span>
      <button class="cat-style-btn" style="font-size:14px; padding:5px 8px; border-radius:9px; background:rgba(255,255,255,0.12); border:none; color:#fff; cursor:pointer; transition:background 0.15s;" title="Customize style"><span class="nf-icon">󰏘</span></button>
      ${!isUncategorized ? `
      <button class="cat-rename" style="font-size:14px; padding:5px 8px; border-radius:9px; background:rgba(255,255,255,0.12); border:none; color:#fff; cursor:pointer; transition:background 0.15s;" title="Rename"><span class="nf-icon">󰏫</span></button>
      <button class="cat-del" style="font-size:14px; padding:5px 8px; border-radius:9px; background:rgba(239,68,68,0.2); border:none; color:#fca5a5; cursor:pointer; transition:background 0.15s;" title="Delete"><span class="nf-icon">󰅖</span></button>` : ''}
    `;
        const stylePanel = document.createElement('div');
        stylePanel.style.cssText = 'display:none; flex-direction:column; gap:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.08); margin-top:4px;';
        stylePanel.innerHTML = `
      <div class="slider-row">
        <div class="slider-label" style="font-size:0.75rem;"><span>Icon Size</span><span class="size-value">${style.size}px</span></div>
        <input type="range" class="size-slider" min="32" max="120" step="2" value="${style.size}">
      </div>
      <div style="display:flex; flex-direction:column; gap:6px;">
        <span class="slider-label">Text Color</span>
        <input type="color" class="color-picker" value="${style.color}">
      </div>
    `;
        row.appendChild(topRow);
        row.appendChild(stylePanel);
        topRow.querySelector('.cat-style-btn').addEventListener('click', () => {
            stylePanel.style.display = stylePanel.style.display === 'none' ? 'flex' : 'none';
            row.style.background = stylePanel.style.display === 'flex' ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.06)';
        });
        const sizeSlider = stylePanel.querySelector('.size-slider');
        const sizeValueElement = stylePanel.querySelector('.size-value');
        sizeSlider.addEventListener('input', () => {
            sizeValueElement.textContent = sizeSlider.value + 'px';
            if (!appState.categoryStyles[categoryName])
                appState.categoryStyles[categoryName] = { size: 56, color: '#ffffff' };
            appState.categoryStyles[categoryName].size = parseInt(sizeSlider.value);
            saveAll();
            renderShortcuts();
        });
        const colorPicker = stylePanel.querySelector('.color-picker');
        colorPicker.addEventListener('input', () => {
            if (!appState.categoryStyles[categoryName])
                appState.categoryStyles[categoryName] = { size: 56, color: '#ffffff' };
            appState.categoryStyles[categoryName].color = colorPicker.value;
            saveAll();
            renderShortcuts();
        });
        if (!isUncategorized) {
            topRow.querySelector('.cat-rename').addEventListener('click', () => {
                const newName = prompt('Rename category to:', categoryName);
                if (!newName || !newName.trim() || newName.trim() === categoryName)
                    return;
                const trimmed = newName.trim();
                if (appState.categories.includes(trimmed)) {
                    alert('Name already used');
                    return;
                }
                shortcuts.forEach(shortcut => { if (shortcut.category === categoryName)
                    shortcut.category = trimmed; });
                appState.categories[appState.categories.indexOf(categoryName)] = trimmed;
                if (appState.categoryStyles[categoryName]) {
                    appState.categoryStyles[trimmed] = appState.categoryStyles[categoryName];
                    delete appState.categoryStyles[categoryName];
                }
                if (appState.categoryAlignments[categoryName]) {
                    appState.categoryAlignments[trimmed] = appState.categoryAlignments[categoryName];
                    delete appState.categoryAlignments[categoryName];
                }
                if (appState.categoryOrientations[categoryName]) {
                    appState.categoryOrientations[trimmed] = appState.categoryOrientations[categoryName];
                    delete appState.categoryOrientations[categoryName];
                }
                saveAll(true);
                renderCategoryList();
                renderShortcuts();
            });
            topRow.querySelector('.cat-del').addEventListener('click', () => {
                if (!confirm(`Delete category "${categoryName}"? Shortcuts will move to Uncategorized.`))
                    return;
                shortcuts.forEach(shortcut => { if (shortcut.category === categoryName)
                    shortcut.category = null; });
                appState.categories.splice(appState.categories.indexOf(categoryName), 1);
                delete appState.categoryStyles[categoryName];
                delete appState.categoryAlignments[categoryName];
                delete appState.categoryOrientations[categoryName];
                saveAll(true);
                renderCategoryList();
                renderShortcuts();
            });
        }
        container.appendChild(row);
    });
}
function openAddModal() {
    editIndex = null;
    const modal = document.getElementById('modal');
    modal.querySelector('h3').textContent = 'Add shortcut';
    document.getElementById('modal-save').textContent = 'Add';
    document.getElementById('sc-name').value = '';
    document.getElementById('sc-url').value = '';
    resetIconUi();
    populateCategorySelect(presetCategoryForModal);
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    if (!isTouchViewport())
        document.getElementById('sc-name').focus();
    presetCategoryForModal = '';
}
function openEditModal(index) {
    editIndex = index;
    const shortcut = shortcuts[index];
    const modal = document.getElementById('modal');
    modal.querySelector('h3').textContent = 'Edit shortcut';
    document.getElementById('modal-save').textContent = 'Save Changes';
    document.getElementById('sc-name').value = shortcut.name || '';
    document.getElementById('sc-url').value = shortcut.url || '';
    resetIconUi(shortcut.iconType || 'auto', shortcut.iconValue);
    populateCategorySelect(shortcut.category || '');
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    if (!isTouchViewport())
        document.getElementById('sc-name').focus();
}
// -----------------------------------------------------------------------------
// Shortcut modal
// -----------------------------------------------------------------------------
function initModal() {
    const modal = document.getElementById('modal');
    const closeShortcutModal = () => {
        modal.classList.add('hidden');
        document.body.classList.remove('modal-open');
        editIndex = null;
    };
    document.getElementById('modal-cancel').addEventListener('click', closeShortcutModal);
    modal.addEventListener('click', (event) => { if (/** @type {unknown} */ (event.target) === modal)
        closeShortcutModal(); });
    document.getElementById('modal-save').addEventListener('click', () => {
        const name = document.getElementById('sc-name').value.trim();
        let url = document.getElementById('sc-url').value.trim();
        if (!name || !url) {
            alert('Name and URL required');
            return;
        }
        url = normalizeShortcutUrl(url);
        const modalBox = document.getElementById('modal-box');
        let iconType = modalBox ? (modalBox.dataset.iconType || 'auto') : 'auto';
        let iconValue = modalBox ? (modalBox.dataset.iconValue || '') : '';
        if ((iconType === 'text' || iconType === 'url' || iconType === 'custom') && !iconValue.trim()) {
            iconType = 'auto';
            iconValue = null;
        }
        const categorySelect = document.getElementById('sc-category');
        const category = categorySelect ? (categorySelect.value || null) : null;
        /** @type {Shortcut} */
        const newShortcut = {
            name,
            url,
            category,
            iconType: /** @type {ShortcutIconType} */ (iconType),
            iconValue
        };
        if (editIndex !== null)
            shortcuts[editIndex] = newShortcut;
        else
            shortcuts.push(newShortcut);
        saveAll(true);
        renderShortcuts();
        closeShortcutModal();
    });
    document.getElementById('sc-url').addEventListener('keydown', (event) => { if (event.key === 'Enter')
        document.getElementById('modal-save').click(); });
}
function setBackupStatus(message, isError = false) {
    const status = document.getElementById('backup-status');
    if (!status)
        return;
    status.textContent = message;
    status.style.color = isError ? '#fca5a5' : '#94a3b8';
}
function getImportedStateFromBackup(backupData) {
    if (!backupData || typeof backupData !== 'object')
        return null;
    return backupData.appState || null;
}
function getImportedShortcutsFromBackup(backupData) {
    if (!backupData || typeof backupData !== 'object')
        return [];
    const importedShortcuts = backupData.shortcuts || [];
    return Array.isArray(importedShortcuts) ? importedShortcuts : [];
}
function downloadTextFile(filename, content, mimeType = 'application/json') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportBackupFile() {
    try {
        clearTimeout(saveTimer);
        const [stateSaved, shortcutsSaved] = await Promise.all([
            indexedDbStore.set('ntState', appState),
            indexedDbStore.set('ntShortcuts', shortcuts)
        ]);
        if (!stateSaved || !shortcutsSaved) {
            console.warn('[New Tab] Export continuing with in-memory data because IndexedDB save failed.');
        }
        const backupPayload = {
            backupType: 'responsive-new-tab-extension',
            backupVersion: 2,
            exportedAt: new Date().toISOString(),
            appState: appState,
            shortcuts
        };
        const dateStamp = new Date().toISOString().slice(0, 10);
        downloadTextFile(`new-tab-backup-${dateStamp}.json`, JSON.stringify(backupPayload, null, 2));
        setBackupStatus('Backup exported.');
    }
    catch (error) {
        console.error('[New Tab] Export failed:', error);
        setBackupStatus('Export failed. Check the console for details.', true);
    }
}
async function importBackupFile(file) {
    if (!file)
        return;
    try {
        const text = await file.text();
        const backupData = JSON.parse(text);
        const importedState = getImportedStateFromBackup(backupData);
        const importedShortcuts = getImportedShortcutsFromBackup(backupData);
        if (!importedState || typeof importedState !== 'object') {
            throw new Error('Backup file does not contain appState/settings data.');
        }
        appState = importedState;
        shortcuts = importedShortcuts.map(shortcut => ({
            ...shortcut,
            url: normalizeShortcutUrl(shortcut.url || '')
        }));
        normalizeDataShape({ persist: false });
        clearTimeout(saveTimer);
        saveStartupCache();
        const [stateSaved, shortcutsSaved] = await Promise.all([
            indexedDbStore.set('ntState', appState),
            indexedDbStore.set('ntShortcuts', shortcuts)
        ]);
        if (!stateSaved || !shortcutsSaved) {
            throw new Error('Imported data could not be saved to IndexedDB.');
        }
        saveStartupCache();
        setBackupStatus('Backup imported. Reloading…');
        setTimeout(() => location.reload(), 250);
    }
    catch (error) {
        console.error('[New Tab] Import failed:', error);
        setBackupStatus('Import failed. Use a valid JSON backup file.', true);
    }
}
// -----------------------------------------------------------------------------
// Backup import/export
// -----------------------------------------------------------------------------
function initBackupControls() {
    const exportButton = document.getElementById('backup-export-btn');
    const importButton = document.getElementById('backup-import-btn');
    const importFileInput = document.getElementById('backup-import-file');
    if (exportButton && !exportButton.dataset.wired) {
        exportButton.addEventListener('click', (event) => {
            event.preventDefault();
            exportBackupFile();
        });
        exportButton.dataset.wired = 'true';
    }
    if (importButton && importFileInput && !importButton.dataset.wired) {
        importButton.addEventListener('click', (event) => {
            event.preventDefault();
            importFileInput.value = '';
            importFileInput.click();
        });
        importButton.dataset.wired = 'true';
    }
    if (importFileInput && !importFileInput.dataset.wired) {
        importFileInput.addEventListener('change', (event) => {
            const file = event.target.files && event.target.files[0];
            importBackupFile(file);
        });
        importFileInput.dataset.wired = 'true';
    }
}
// -----------------------------------------------------------------------------
// Settings panel and tabs
// -----------------------------------------------------------------------------
function initPanel() {
    document.querySelectorAll('.bg-option[data-mode]').forEach(button => {
        if (button.dataset.mode === appState.mode)
            button.classList.add('active');
        button.addEventListener('click', () => {
            document.querySelectorAll('.bg-option[data-mode]').forEach(button => button.classList.remove('active'));
            button.classList.add('active');
            appState.mode = /** @type {BackgroundMode} */ (button.dataset.mode || 'color');
            document.getElementById('color-row')?.classList.toggle('hidden', appState.mode !== 'color');
            document.getElementById('urlInput')?.classList.toggle('hidden', appState.mode !== 'url');
            const fileButton = document.getElementById('filePickerBtn');
            if (fileButton)
                fileButton.style.display = appState.mode === 'file' ? '' : 'none';
            if (appState.mode === 'file' && !appState.imageData)
                document.getElementById('fileInput')?.click();
            saveAll();
            applyBackground();
        });
    });
    const solidColorInput = document.getElementById('solidColor');
    if (solidColorInput) {
        solidColorInput.value = appState.color;
        solidColorInput.addEventListener('input', () => { appState.color = solidColorInput.value; saveAll(); applyBackground(); });
    }
    const urlInput = document.getElementById('urlInput');
    if (urlInput) {
        urlInput.value = appState.imageUrl || '';
        urlInput.addEventListener('change', () => { appState.imageUrl = urlInput.value.trim(); saveAll(); applyBackground(); });
    }
    document.getElementById('filePickerBtn')?.addEventListener('click', () => document.getElementById('fileInput')?.click());
    document.getElementById('fileInput')?.addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (!file)
            return;
        const reader = new FileReader();
        reader.onload = (loadEvent) => { appState.imageData = String(loadEvent.target.result || ''); saveAll(); applyBackground(); };
        reader.readAsDataURL(file);
    });
    const sliders = [
        { id: 'blur', valueId: 'blur-val', key: 'blur', fmt: sliderValue => sliderValue + 'px' },
        { id: 'bright', valueId: 'bright-val', key: 'bright', fmt: sliderValue => sliderValue + '%' },
        { id: 'contrast', valueId: 'contrast-val', key: 'contrast', fmt: sliderValue => sliderValue + '%' },
        { id: 'vignette', valueId: 'vignette-val', key: 'vignette', fmt: sliderValue => Math.round(sliderValue * 100) + '%' }
    ];
    sliders.forEach(({ id, valueId, key, fmt }) => {
        const element = document.getElementById(id);
        const labelElement = document.getElementById(valueId);
        if (!element || !labelElement)
            return;
        element.value = appState[key];
        labelElement.textContent = fmt(appState[key]);
        element.addEventListener('input', () => { appState[key] = parseFloat(element.value); labelElement.textContent = fmt(appState[key]); applyBackground(); });
        element.addEventListener('change', () => saveAll());
    });
    initClockControls();
    initNotesControls();
    initCategoryControls();
    initBackupControls();
}
function initTabs() {
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');
    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            tabButtons.forEach(button => button.classList.remove('active'));
            tabPanes.forEach(pane => pane.classList.remove('active'));
            button.classList.add('active');
            document.querySelector(`.tab-pane[data-tab="${button.dataset.tab}"]`)?.classList.add('active');
        });
    });
}
// ==================== GLOBAL WIDGET DRAG / RESIZE LOGIC ====================
window.dragModeActive = false;
let snapEnabled = true;
function syncDragModeVisuals() {
    document.body.classList.toggle('layout-editing', window.dragModeActive);
    document.querySelectorAll('.draggable-widget').forEach(element => {
        const handle = element.querySelector('.resize-handle');
        if (window.dragModeActive) {
            element.style.boxShadow = '0 0 0 2px rgba(186,230,253,0.6)';
            element.style.cursor = 'grab';
            if (handle)
                handle.style.display = 'block';
        }
        else {
            element.style.boxShadow = '';
            element.style.cursor = '';
            if (handle)
                handle.style.display = 'none';
            applyLayoutToWidget(element);
        }
    });
}
// -----------------------------------------------------------------------------
// Drag and drop layout editor
// -----------------------------------------------------------------------------
function initWidgetDragging() {
    const main = document.getElementById('main');
    if (!main)
        return;
    main.style.position = 'relative';
    ['clock', 'notes'].forEach(id => {
        const element = document.querySelector(`.draggable-widget[data-layout-key="${id}"]`);
        if (element) {
            applyLayoutToWidget(element);
            if (!element.querySelector('.resize-handle')) {
                const handle = document.createElement('div');
                handle.className = 'resize-handle';
                element.appendChild(handle);
            }
        }
    });
    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'edit-layout-btn';
    editButton.innerHTML = '<span class="nf-icon">󰏫</span><span>Edit Layout</span>';
    editButton.setAttribute('aria-pressed', 'false');
    document.body.appendChild(editButton);
    editButton.addEventListener('click', () => {
        window.dragModeActive = !window.dragModeActive;
        editButton.innerHTML = window.dragModeActive ? '<span class="nf-icon">󰄬</span><span>Done Editing</span>' : '<span class="nf-icon">󰏫</span><span>Edit Layout</span>';
        editButton.classList.toggle('active', window.dragModeActive);
        editButton.setAttribute('aria-pressed', String(window.dragModeActive));
        syncDragModeVisuals();
    });
    const snapButton = document.createElement('button');
    snapButton.type = 'button';
    snapButton.className = 'snap-btn';
    snapButton.textContent = snapEnabled ? 'Snap: ON' : 'Snap: OFF';
    document.body.appendChild(snapButton);
    snapButton.addEventListener('click', () => {
        snapEnabled = !snapEnabled;
        snapButton.textContent = snapEnabled ? 'Snap: ON' : 'Snap: OFF';
        snapButton.classList.toggle('active', snapEnabled);
    });
    let activeResize = null, activeDrag = null;
    let pointerStartX, pointerStartY, resizeStartWidth, resizeStartHeight, dragStartLeft, dragStartTop, startClockSize, startDateSize;
    document.addEventListener('pointerdown', (event) => {
        if (!window.dragModeActive)
            return;
        const handle = event.target.closest('.resize-handle');
        if (handle) {
            activeResize = handle.closest('.draggable-widget');
            if (activeResize) {
                pointerStartX = event.clientX;
                pointerStartY = event.clientY;
                resizeStartWidth = activeResize.offsetWidth;
                resizeStartHeight = activeResize.offsetHeight;
                if (activeResize.dataset.layoutKey === 'clock') {
                    startClockSize = appState.clock.size;
                    startDateSize = appState.clock.dateSize;
                }
                handle.setPointerCapture(event.pointerId);
                event.preventDefault();
            }
            return;
        }
        const widget = event.target.closest('.draggable-widget');
        const ignoredTarget = event.target.closest('input, textarea, button, select, label, a.shortcut, .shortcut, .cat-align, .cat-orient, [data-align], [data-orient]');
        if (widget && !ignoredTarget) {
            activeDrag = widget;
            activeDrag.style.transition = 'none';
            if (activeDrag.style.position !== 'absolute') {
                const rect = activeDrag.getBoundingClientRect();
                const mainRect = main.getBoundingClientRect();
                activeDrag.style.position = 'absolute';
                activeDrag.style.left = `${rect.left - mainRect.left}px`;
                activeDrag.style.top = `${rect.top - mainRect.top}px`;
                activeDrag.style.margin = '0';
            }
            pointerStartX = event.clientX;
            pointerStartY = event.clientY;
            dragStartLeft = parseInt(activeDrag.style.left) || 0;
            dragStartTop = parseInt(activeDrag.style.top) || 0;
            activeDrag.style.zIndex = '50';
            activeDrag.setPointerCapture(event.pointerId);
            event.preventDefault();
        }
    });
    document.addEventListener('pointermove', (event) => {
        if (activeResize) {
            const key = activeResize.dataset.layoutKey;
            if (key === 'clock') {
                const pointerDeltaX = event.clientX - pointerStartX;
                let newSize = startClockSize + (pointerDeltaX * 0.025);
                newSize = Math.max(3, Math.min(newSize, 15));
                let newDateSize = startDateSize + (pointerDeltaX * 0.005);
                newDateSize = Math.max(0.5, Math.min(newDateSize, 3));
                appState.clock.size = newSize;
                appState.clock.dateSize = newDateSize;
                applyClock();
                const sizeSlider = document.getElementById('clock-size');
                const sizeValueElement = document.getElementById('clock-size-val');
                if (sizeSlider)
                    sizeSlider.value = newSize;
                if (sizeValueElement)
                    sizeValueElement.textContent = newSize.toFixed(1) + 'rem';
                const dateSizeSlider = document.getElementById('date-size');
                const dateSizeValueElement = document.getElementById('date-size-val');
                if (dateSizeSlider)
                    dateSizeSlider.value = newDateSize;
                if (dateSizeValueElement)
                    dateSizeValueElement.textContent = newDateSize.toFixed(2) + 'rem';
            }
            else {
                let newWidth = Math.max(180, resizeStartWidth + (event.clientX - pointerStartX));
                let newHeight = Math.max(100, resizeStartHeight + (event.clientY - pointerStartY));
                if (snapEnabled) {
                    newWidth = Math.round(newWidth / 20) * 20;
                    newHeight = Math.round(newHeight / 20) * 20;
                }
                activeResize.style.width = `${newWidth}px`;
                activeResize.style.height = `${newHeight}px`;
            }
        }
        else if (activeDrag) {
            let newPositionX = dragStartLeft + (event.clientX - pointerStartX);
            let newPositionY = dragStartTop + (event.clientY - pointerStartY);
            if (snapEnabled) {
                newPositionX = Math.round(newPositionX / 20) * 20;
                newPositionY = Math.round(newPositionY / 20) * 20;
            }
            const maxPositionX = Math.max(0, main.clientWidth - activeDrag.offsetWidth);
            const maxPositionY = Math.max(0, main.scrollHeight - activeDrag.offsetHeight);
            newPositionX = clamp(newPositionX, 0, maxPositionX);
            newPositionY = clamp(newPositionY, 0, maxPositionY);
            activeDrag.style.left = `${newPositionX}px`;
            activeDrag.style.top = `${newPositionY}px`;
        }
    });
    document.addEventListener('pointerup', (event) => {
        const element = activeResize || activeDrag;
        if (!element)
            return;
        if (element.releasePointerCapture) {
            try {
                element.releasePointerCapture(event.pointerId);
            }
            catch { }
        }
        if (activeDrag && activeDrag.id === 'clock-wrap') {
            activeDrag.style.transition = 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)';
        }
        else if (activeDrag) {
            activeDrag.style.transition = '';
        }
        element.style.zIndex = '10';
        const key = element.dataset.layoutKey;
        if (!appState.layout[key])
            appState.layout[key] = {};
        appState.layout[key].positionX = parseInt(element.style.left) || 0;
        appState.layout[key].positionY = parseInt(element.style.top) || 0;
        appState.layout[key].width = parseInt(element.style.width) || undefined;
        appState.layout[key].height = parseInt(element.style.height) || undefined;
        appState.layout[key].absolute = (element.style.position === 'absolute');
        saveAll(true);
        activeResize = null;
        activeDrag = null;
    });
    const resetLayoutBtn = document.createElement('button');
    resetLayoutBtn.textContent = 'Reset Widget Positions';
    resetLayoutBtn.style.cssText = 'margin-top:16px; width:100%; font-size:0.75rem; padding:10px; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); color:#fca5a5; border-radius:12px; cursor:pointer; font-weight:600;';
    const catSection = document.getElementById('category-list')?.parentElement;
    if (catSection)
        catSection.appendChild(resetLayoutBtn);
    resetLayoutBtn.addEventListener('click', async () => {
        if (!confirm('Reset all widget positions?'))
            return;

        resetLayoutBtn.disabled = true;
        resetLayoutBtn.textContent = 'Resetting…';

        appState.layout = createDefaultLayoutState();
        await saveAll(true);
        location.reload();
    });
}
// -----------------------------------------------------------------------------
// Global listeners and boot
// -----------------------------------------------------------------------------
function initGlobalListeners() {
    const settingsButton = document.getElementById('settings-btn');
    const panel = document.getElementById('panel');
    if (settingsButton && panel) {
        const setPanelOpen = (open) => {
            panel.classList.toggle('open', open);
            settingsButton.setAttribute('aria-expanded', String(open));
            document.body.classList.toggle('panel-open', open);
        };
        settingsButton.addEventListener('click', (event) => {
            event.stopPropagation();
            setPanelOpen(!panel.classList.contains('open'));
        });
        document.addEventListener('click', (event) => {
            if (panel.classList.contains('open') && !panel.contains(event.target) && !settingsButton.contains(event.target)) {
                setPanelOpen(false);
            }
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                setPanelOpen(false);
                document.getElementById('modal')?.classList.add('hidden');
                document.body.classList.remove('modal-open');
            }
        });
    }
    const onResize = () => {
        setResponsiveClasses();
        applyClock();
        document.querySelectorAll('.draggable-widget').forEach(element => applyLayoutToWidget(element));
    };
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(onResize, 80);
    });
    mobileViewportQuery.addEventListener?.('change', onResize);
    touchViewportQuery.addEventListener?.('change', () => { setResponsiveClasses(); renderShortcuts(); });
}
function tick() {
    const clockElement = document.getElementById('clock');
    const dateElement = document.getElementById('date');
    if (!clockElement || !dateElement)
        return;
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    clockElement.textContent = `${hours}:${minutes}`;
    dateElement.textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const millisecondsUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
    setTimeout(tick, millisecondsUntilNextMinute);
}
async function boot() {
    setResponsiveClasses();
    let indexedDbReady = false;
    let savedState;
    let savedShortcuts;
    const cachedShortcuts = localJsonStore.get('ntShortcutsCache');

    try {
        await indexedDbStore.init();
        indexedDbReady = true;
        [savedState, savedShortcuts] = await Promise.all([
            indexedDbStore.get('ntState'),
            indexedDbStore.get('ntShortcuts')
        ]);
    }
    catch (error) {
        console.warn('[New Tab] IndexedDB unavailable during startup; using local fallback:', error);
    }

    if (savedState && typeof savedState === 'object') {
        appState = savedState;
    }

    if (Array.isArray(savedShortcuts)) {
        shortcuts = savedShortcuts;
    }
    else if (Array.isArray(cachedShortcuts)) {
        shortcuts = cachedShortcuts;
    }

    normalizeDataShape({ persist: indexedDbReady });
    applyBackground();
    applyClock();
    initPanel();
    initModal();
    initGlobalListeners();
    initTabs();
    initNotes();
    renderShortcuts();
    initWidgetDragging();
    tick();
    pruneIconCache();
    saveStartupCache();
}
boot();

