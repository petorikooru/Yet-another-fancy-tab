// @ts-check

/**
 * @typedef {'color' | 'url' | 'file'} BackgroundMode
 * @typedef {'left' | 'center' | 'right'} TextAlignment
 * @typedef {'row' | 'column'} CategoryOrientation
 * @typedef {'auto' | 'text' | 'url' | 'custom'} ShortcutIconType
 *
 * @typedef {object} ClockState
 * @property {boolean} enabled
 * @property {number} size
 * @property {number} dateSize
 * @property {TextAlignment} align
 * @property {string} color
 * @property {number} weight
 * @property {string} dateColor
 * @property {number} dateWeight
 * @property {number} shadowIntensity
 * @property {boolean} glow
 *
 * @typedef {object} NotesState
 * @property {boolean} enabled
 * @property {string} content
 * @property {number} fontSize
 * @property {number} opacity
 * @property {string} accentColor
 * @property {string} color
 *
 * @typedef {object} WidgetLayout
 * @property {number=} positionX
 * @property {number=} positionY
 * @property {boolean=} absolute
 * @property {number=} width
 * @property {number=} height
 *
 * @typedef {object} CategoryStyle
 * @property {number} size
 * @property {string} color
 *
 * @typedef {object} AppState
 * @property {BackgroundMode} mode
 * @property {string} color
 * @property {string | null} imageData
 * @property {string} imageUrl
 * @property {number} blur
 * @property {number} bright
 * @property {number} contrast
 * @property {number=} vignette
 * @property {ClockState} clock
 * @property {NotesState} notes
 * @property {string[]} categories
 * @property {Record<string, CategoryStyle>} categoryStyles
 * @property {Record<string, TextAlignment>} categoryAlignments
 * @property {Record<string, CategoryOrientation>} categoryOrientations
 * @property {Record<string, WidgetLayout>} layout
 *
 * @typedef {object} Shortcut
 * @property {string} name
 * @property {string} url
 * @property {string | null} category
 * @property {ShortcutIconType} iconType
 * @property {string | null} iconValue
 *
 * @typedef {object} IconCacheRecord
 * @property {string} key
 * @property {string} sourceUrl
 * @property {string} dataUrl
 * @property {string} mimeType
 * @property {number} sizeBytes
 * @property {number} updatedAt
 * @property {number} lastUsedAt
 *
 * @typedef {object} BackupPayload
 * @property {'responsive-new-tab-extension'} backupType
 * @property {number} backupVersion
 * @property {string} exportedAt
 * @property {AppState} appState
 * @property {Shortcut[]} shortcuts
 */

export {};
