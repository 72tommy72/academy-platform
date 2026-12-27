import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { requestLocale } from './locale';

/** Language of the current request (see requestLocale). */
export const RequestLocale = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) =>
    requestLocale(ctx.switchToHttp().getRequest()),
);
