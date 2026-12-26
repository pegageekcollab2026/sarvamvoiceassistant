import { isWebUrl } from './utils';

export interface ResolvedImage {
  url: string;
  /** True when this component made the object URL and must revoke it. */
  created: boolean;
}

/** Addresses getSvcImageUrl may return that are safe as an image source. */
const isImageAddress = (value: string): boolean =>
  isWebUrl(value) || value.startsWith('blob:') || /^data:image\//i.test(value);

/**
 * Turns a hero image entry into an image address: an https URL is used as typed; a binary file key is
 * fetched through the asset loader, which returns a blob URL or a Blob. Resolves to null when nothing usable comes back.
 */
const resolveHeroImage = async (source: string): Promise<ResolvedImage | null> => {
  if (isWebUrl(source)) return { url: source, created: false };
  const result = await PCore.getAssetLoader().getSvcImageUrl(source);
  if (result instanceof Blob) return { url: URL.createObjectURL(result), created: true };
  return typeof result === 'string' && isImageAddress(result)
    ? { url: result, created: false }
    : null;
};

export default resolveHeroImage;
