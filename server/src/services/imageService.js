// Image processing with sharp. Kept apart from storage so the API layer never
// imports sharp and thumbnails can be tested on their own.
import sharp from 'sharp';

// 320 px inside the box, webp, EXIF rotation applied first so phone photos
// are not sideways.
export async function makeThumbnail(srcPath, destPath, size = 320) {
  await sharp(srcPath)
    .rotate()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(destPath);

  return destPath;
}
