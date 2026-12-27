import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';

/**
 * Query parameters every endpoint accepts, handled outside the DTOs:
 * `lang` picks the response language (see requestLocale).
 */
const GLOBAL_QUERY_PARAMS = ['lang'];

/**
 * The global ValidationPipe (unknown properties are rejected), except that a
 * query DTO doesn't have to declare the global query parameters: without
 * this, `?lang=ar` was refused with 400 on every endpoint with query DTOs.
 */
export class AppValidationPipe extends ValidationPipe {
  transform(value: unknown, metadata: ArgumentMetadata) {
    if (
      metadata.type === 'query' &&
      !metadata.data &&
      value &&
      typeof value === 'object'
    ) {
      const query = { ...(value as Record<string, unknown>) };
      for (const key of GLOBAL_QUERY_PARAMS) delete query[key];
      return super.transform(query, metadata);
    }
    return super.transform(value, metadata);
  }
}
