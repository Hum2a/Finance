/**
 * Server-side pagination and cursor helpers for credit, activity, bills,
 * and dashboard contributions (PRJ-2135).
 */

export interface PageRequest {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}

export interface NormalisedPage {
  readonly limit: number;
  readonly offset: number;
}

export function normalisePageRequest(
  req: PageRequest,
  defaults: { readonly defaultLimit?: number | undefined; readonly maxLimit?: number | undefined } = {},
): NormalisedPage {
  const defaultLimit = defaults.defaultLimit ?? 50;
  const maxLimit = defaults.maxLimit ?? 200;
  const rawLimit = req.limit ?? defaultLimit;
  const limit = Math.max(1, Math.min(maxLimit, Math.floor(rawLimit)));
  const offset = Math.max(0, Math.floor(req.offset ?? 0));
  return { limit, offset };
}

export function paginateArray<T>(
  items: readonly T[],
  req: PageRequest,
): {
  readonly items: T[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly hasMore: boolean;
  readonly nextOffset: number | null;
} {
  const { limit, offset } = normalisePageRequest(req);
  const slice = items.slice(offset, offset + limit);
  const hasMore = offset + slice.length < items.length;
  return {
    items: slice,
    total: items.length,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + slice.length : null,
  };
}
