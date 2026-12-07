// Site photos for a reading (E26-F01-S03): stored without camera location. Delegates to the shared cleaner
// (sdk/image-clean.ts, ux-v2 S6c): decoded, downscaled to 2560 px and re-encoded through a canvas, which drops EXIF,
// XMP, MPF and trailers. A photo that cannot be decoded is refused – it is never stored with its metadata.
import { withoutLocation as clean } from '../../../sdk/image-clean';
const MAX = 2560;

export async function withoutLocation(file: File): Promise<File> {
  return (await clean(file, { maxSide: MAX })).file;
}
