export async function validateImageFile(file: File, maxMb = 5): Promise<string | null> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Please choose a JPEG, PNG or WebP image.';
  if (file.size > maxMb * 1024 * 1024) return `Images must be smaller than ${maxMb} MB.`;
  return null;
}

/** Downscale a user-supplied cover image so we never store a 12 MB photo. */
export async function normaliseCoverImage(file: Blob, maxWidth = 900): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process image'))), 'image/jpeg', 0.88),
  );
}
