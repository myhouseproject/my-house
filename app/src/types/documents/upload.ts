// What Documents stores for an uploaded file (ux-v2 S6c privacy): images go through the shared cleaner
// (sdk/image-clean.ts – camera location, XMP, IPTC, MPF and trailers removed); PDFs and other documents are stored as
// they are. Throws CannotClean for an image that cannot be cleaned – it is never stored as it came. Editor-only.
import { isImageFile, withoutLocation } from '../../sdk/image-clean';

export async function prepareForStaging(file: File): Promise<{ file: File; cleaned: boolean }> {
  if (!isImageFile(file)) return { file, cleaned: false };
  const r = await withoutLocation(file);
  return { file: r.file, cleaned: r.removed };
}
