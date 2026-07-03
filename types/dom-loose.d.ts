// Small DOM loosening for this prototype's direct DOM scripting style.
// It keeps `// @ts-check` useful for app data types without forcing every
// `getElementById()` call to be manually narrowed in a small extension UI.
interface Window {
  dragModeActive: boolean;
}

interface EventTarget extends Node {
  value: any;
  checked: any;
  files: FileList | null;
  dataset: DOMStringMap;
  tagName: string;
  type: string;
  closest(selectors: string): Element | null;
  result: any;
}

interface Element {
  offsetWidth: number;
  offsetHeight: number;
  style: CSSStyleDeclaration;
  value: any;
  checked: any;
  files: FileList | null;
  src: string;
  dataset: DOMStringMap;
  setPointerCapture(pointerId: number): void;
  releasePointerCapture(pointerId: number): void;
}

interface HTMLElement {
  value: any;
  checked: any;
  files: FileList | null;
  src: string;
}
