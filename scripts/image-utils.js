// @ts-check
/** Image helpers used by the shortcut icon editor. */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function optimizeImageFile(file, maxSize = 256, quality = 0.84) {
  if (!file || !file.type?.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }

  // SVGs and GIFs are safest to keep as-is so animation/vector data is not lost.
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return readFileAsDataUrl(file);
  }

  const sourceDataUrl = await readFileAsDataUrl(file);

  return new Promise((resolve) => {
    const image = new Image();

    image.onload = () => {
      const sourceWidth = image.naturalWidth || image.width || maxSize;
      const sourceHeight = image.naturalHeight || image.height || maxSize;
      const scale = Math.min(1, maxSize / Math.max(sourceWidth, sourceHeight));
      const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
      const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const context = canvas.getContext('2d');
      if (!context) {
        resolve(sourceDataUrl);
        return;
      }

      context.drawImage(image, 0, 0, targetWidth, targetHeight);
      resolve(canvas.toDataURL('image/webp', quality));
    };

    image.onerror = () => resolve(sourceDataUrl);
    image.src = sourceDataUrl;
  });
}
