import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { login as apiLogin, me as apiMe, register as apiRegister } from '../api/auth';
import { getToken, setToken } from '../api/client';
import type { Role, User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<User>;
  register: (payload: { username: string; password: string; name: string; role: Role }) => Promise<User>;
  reload: () => Promise<User | null>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(!!getToken());
  const navigate = useNavigate();

  // 刷新页面后恢复会话
  useEffect(() => {
    if (!getToken()) return;
    apiMe()
      .then((r) => {
        if (r.user) setUser(r.user);
        else setToken(null);
      })
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await apiLogin(username, password);
    setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  const register = useCallback(async (payload: { username: string; password: string; name: string; role: Role }) => {
    const r = await apiRegister(payload);
    setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  /** 重新拉取当前用户（改姓名后顶栏即时刷新） */
  const reload = useCallback(async () => {
    const r = await apiMe();
    const u = r.user ?? null;
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    navigate('/login');
  }, [navigate]);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, reload, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
