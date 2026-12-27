import { Transform } from 'class-transformer';

/**
 * "true"/"false" strings (query strings, multipart forms) -> booleans.
 * Anything else is left untouched so @IsBoolean() can reject it.
 */
export const ToBoolean = () =>
  Transform(({ value }) => {
    if (value === true || value === 'true' || value === '1') return true;
    if (value === false || value === 'false' || value === '0') return false;
    return value;
  });

/** Trims strings (leaves other types untouched). */
export const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** Trims and lowercases strings (emails). */
export const NormalizeEmail = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

/** Splits "a,b,c" into ["a","b","c"] (query arrays); arrays pass through. */
export const ToArray = () =>
  Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : value,
  );
