import { ValueTransformer } from 'typeorm';

/**
 * Postgres returns NUMERIC columns as strings (to avoid precision loss).
 * Money/ratings here fit comfortably in a JS number, so convert on read.
 */
export const numericTransformer: ValueTransformer = {
  to: (value?: number | null) => value,
  from: (value?: string | null) =>
    value === null || value === undefined ? value : Number(value),
};
