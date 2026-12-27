import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, auth as authApi, tokens, type Locale, type Role, type TwoFactorChallenge, type User } from './api';

interface AuthContextValue {
  user: User | null;
  ready: boolean;
  signIn: (email: string, password: string) => Promise<User | TwoFactorChallenge>;
  /** Second login step: the challenge from signIn plus a code or a recovery code */
  completeTwoFactor: (challengeToken: string, code: string) => Promise<User>;
  register: (body: { email: string; userName: string; password: string; role: Role; locale: Locale }) => Promise<{ id: string; email: string }>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const reload = useCallback(async () => {
    if (!tokens.access && !tokens.refresh) {
      setUser(null);
      setReady(true);
      return;
    }
    try {
      setUser(await authApi.me());
    } catch {
      tokens.clear();
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await authApi.login(email, password);
    // The account has two-factor on: no session yet, just the challenge.
    if ('challengeToken' in result) return result;
    tokens.set(result.accessToken, result.refreshToken);
    const me = await authApi.me();
    setUser(me);
    return me;
  }, []);

  const completeTwoFactor = useCallback(async (challengeToken: string, code: string) => {
    const digits = code.trim();
    const result = await authApi.twoFactorVerify(
      /^\d{6}$/.test(digits) ? { challengeToken, code: digits } : { challengeToken, recoveryCode: digits },
    );
    tokens.set(result.accessToken, result.refreshToken);
    const me = await authApi.me();
    setUser(me);
    return me;
  }, []);

  const register = useCallback(
    (body: { email: string; userName: string; password: string; role: Role; locale: Locale }) => authApi.register(body),
    [],
  );

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* the session may already be gone */
    }
    tokens.clear();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, ready, signIn, completeTwoFactor, register, signOut, reload }),
    [user, ready, signIn, completeTwoFactor, register, signOut, reload],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Sends visitors to the login page, and remembers where they were going. */
export function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-brand/20 border-t-brand" />
    </div>
  );
}

/** Keeps the local user in sync after a mutation that changes it. */
export async function refreshMe(): Promise<User> {
  return api.get<User>('/users/me');
}
