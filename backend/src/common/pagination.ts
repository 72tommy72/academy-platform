export { PaginationQueryDto } from './dto/pagination-query.dto';

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface PaginationQuery {
  page: number;
  limit: number;
}

export const toSkipTake = ({
  page = 1,
  limit = 20,
}: Partial<PaginationQuery>) => ({
  skip: (page - 1) * limit,
  take: limit,
});

/** Escape % and _ so user input is matched literally inside LIKE / ILIKE. */
export const escapeLike = (value: string) =>
  value.replace(/[\\%_]/g, (c) => `\\${c}`);

export const paginate = <T>(
  data: T[],
  total: number,
  { page = 1, limit = 20 }: Partial<PaginationQuery>,
): Paginated<T> => ({
  data,
  meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
});
