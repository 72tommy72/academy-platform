import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { FeatureFlagsService } from './feature-flags.service';
import { FeatureKey } from './features';

export const FEATURE_KEY = 'requiredFeature';

/** The route (or controller) exists only while the feature is on for the caller. */
export const RequireFeature = (key: FeatureKey) =>
  SetMetadata(FEATURE_KEY, key);

/** Registered globally after authentication: answers 404 for disabled features. */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly flags: FeatureFlagsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<FeatureKey | undefined>(
      FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!key || context.getType() !== 'http') return true;
    const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user;
    await this.flags.assertEnabled(key, user);
    return true;
  }
}
