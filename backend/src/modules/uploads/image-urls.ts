/** Responsive, optimised variants of an uploaded image. */
export interface ImageVariants {
  /** 320×180 — cards, lists */
  small: string;
  /** 640×360 — course page on mobile */
  medium: string;
  /** 1280×720 — course page hero */
  large: string;
}

const SIZES: Record<keyof ImageVariants, [number, number]> = {
  small: [320, 180],
  medium: [640, 360],
  large: [1280, 720],
};

const CLOUDINARY_IMAGE =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/**
 * Cloudinary delivery URLs resized and cropped to 16:9, in the best format
 * the browser supports (WebP/AVIF) at an automatic quality — typically a
 * fraction of the original's weight. Other URLs have no variants (null).
 */
export function imageVariants(
  url: string | null | undefined,
): ImageVariants | null {
  const match = url ? CLOUDINARY_IMAGE.exec(url) : null;
  if (!match) return null;
  const [, base, rest] = match;
  const variant = ([w, h]: [number, number]) =>
    `${base}f_auto,q_auto,c_fill,g_auto,w_${w},h_${h}/${rest}`;
  return {
    small: variant(SIZES.small),
    medium: variant(SIZES.medium),
    large: variant(SIZES.large),
  };
}

/** Square versions of a profile picture. */
export interface AvatarVariants {
  /** 64×64 — lists, comments */
  small: string;
  /** 160×160 — cards, headers */
  medium: string;
  /** 400×400 — profile pages */
  large: string;
}

/**
 * Cloudinary delivery URLs cropped square around the face, in the best
 * format and an automatic quality. Other URLs (S3) have no variants (null).
 */
export function avatarVariants(
  url: string | null | undefined,
): AvatarVariants | null {
  const match = url ? CLOUDINARY_IMAGE.exec(url) : null;
  if (!match) return null;
  const [, base, rest] = match;
  const variant = (size: number) =>
    `${base}f_auto,q_auto,c_fill,g_face,w_${size},h_${size}/${rest}`;
  return { small: variant(64), medium: variant(160), large: variant(400) };
}

/** How another user is shown (author, instructor, student...). */
export const userSummary = (user: {
  id: string;
  userName: string;
  avatar?: string | null;
}) => ({
  id: user.id,
  userName: user.userName,
  avatar: user.avatar ?? null,
  avatarVariants: avatarVariants(user.avatar),
});
