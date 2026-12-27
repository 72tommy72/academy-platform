import { AuthUser } from '../common/decorators/auth.decorators';

declare global {
  namespace Express {
    // Populated by JwtStrategy.validate()
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface User extends AuthUser {}
  }
}

export {};
