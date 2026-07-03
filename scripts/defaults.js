// @ts-check
/** Default settings and small factory helpers for user-editable state. */
/** @returns {import('./types.js').ClockState} */
export function createDefaultClockState() {
  return {
    enabled: true,
    size: 5.5,
    dateSize: 1.05,
    align: 'center',
    color: '#ffffff',
    weight: 200,
    dateColor: '#ffffff',
    dateWeight: 300,
    shadowIntensity: 0.6,
    glow: false
  };
}

/** @returns {import('./types.js').NotesState} */
export function createDefaultNotesState() {
  return {
    enabled: false,
    content: '',
    fontSize: 0.92,
    opacity: 0.9,
    accentColor: '#bae6fd',
    color: '#f1f5f9'
  };
}

/** @returns {Record<string, import('./types.js').WidgetLayout>} */
export function createDefaultLayoutState() {
  return {
    clock: { positionX: 0, positionY: 0, absolute: false },
    notes: { positionX: 0, positionY: 0, absolute: false }
  };
}

/** @returns {import('./types.js').AppState} */
export function createDefaultAppState() {
  return {
    mode: 'color',
    color: '#1a1a2e',
    imageData: null,
    imageUrl: '',
    blur: 0,
    bright: 100,
    contrast: 100,
    clock: createDefaultClockState(),
    notes: createDefaultNotesState(),
    categories: [],
    categoryStyles: {},
    categoryAlignments: {},
    categoryOrientations: {},
    layout: createDefaultLayoutState()
  };
}
