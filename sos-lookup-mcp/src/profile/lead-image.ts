// A SMALL PICTURE BESIDE A LEAD: its website as it looked on a day, or a person's photo. Private to vetters and the steward.
export interface LeadImage { type: 'image/jpeg' | 'image/png' | 'image/webp'; /** Base64. */ data: string; /** Where it was taken, or empty when a vetter added it. */ source: string; at: string; /** How many people are in it, when it was counted. */ people?: number | null }
export const IMAGE_LIMIT = 400_000;
const START: Record<LeadImage['type'], RegExp> = { 'image/jpeg': /^\/9j\//, 'image/png': /^iVBORw0KGgo/, 'image/webp': /^UklGR.{6}XRUJQ|^UklGR/ };
/** The bytes must be the kind of picture they claim to be. */
export const validImage = (v: unknown): v is Pick<LeadImage, 'type' | 'data'> => {
  const i = v as LeadImage;
  return !!i && typeof i.data === 'string' && i.data.length >= 100 && i.data.length <= IMAGE_LIMIT && Object.hasOwn(START, i.type) && START[i.type].test(i.data) && /^[A-Za-z0-9+/]+={0,2}$/.test(i.data);
};
