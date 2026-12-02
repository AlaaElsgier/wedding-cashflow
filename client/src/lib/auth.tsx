import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ApiError, type User } from './api';
import { clearUserData } from './offline';

const USER_KEY = 'wct-user';
const saveUser = (u: User | null) => { try { if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY); } catch { /* ignore */ } };
const cachedUser = (): User | null => { try { const u = JSON.parse(localStorage.getItem(USER_KEY) || 'null'); return u && typeof u.id === 'number' ? u : null; } catch { return null; } };

type Ctx = {
  user: User | null;
  loading: boolean;
  login: (phone: string, password: string) => Promise<void>;
  signup: (name: string, phone: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User | null) => void;
};
const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ user: User }>('GET', '/me')
      .then((r) => { setUser(r.user); saveUser(r.user); })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) saveUser(null);
        else if (e instanceof ApiError && e.status === 0) setUser(cachedUser()); // no connection: open from this device's copy
        else console.warn(e);
      })
      .finally(() => setLoading(false));
  }, []);

  const setUserPublic = useCallback((u: User | null) => { setUser((prev) => { if (!u && prev) clearUserData(prev.id); return u; }); saveUser(u); }, []);

  const login = useCallback(async (phone: string, password: string) => { const u = (await api<{ user: User }>('POST', '/auth/login', { phone, password })).user; saveUser(u); setUser(u); }, []);
  const signup = useCallback(async (name: string, phone: string, password: string) => { const u = (await api<{ user: User }>('POST', '/auth/signup', { name, phone, password })).user; saveUser(u); setUser(u); }, []);
  const logout = useCallback(async () => {
    await api('POST', '/auth/logout', {}).catch(() => {});
    // nothing of the plan stays on a device the person has signed out of
    setUserPublic(null);
  }, [setUserPublic]);

  const value = useMemo(() => ({ user, loading, login, signup, logout, setUser: setUserPublic }), [user, loading, login, signup, logout, setUserPublic]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
