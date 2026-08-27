import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { login as apiLogin, loginByCode as apiLoginByCode, me as apiMe, register as apiRegister } from '../api/auth';
import { getToken, setToken } from '../api/client';
import type { Role, User } from '../types';

interface RegisterPayload {
  username: string;
  password: string;
  name: string;
  role: Role;
  phone: string;
  email?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (account: string, password: string, remember?: boolean) => Promise<import('../types').AuthUser>;
  loginByCode: (account: string, code: string, remember?: boolean) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User | null>;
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

  const login = useCallback(async (account: string, password: string, remember = false) => {
    const r = await apiLogin(account, password);
    setToken(r.token, remember);
    setUser(r.user);
    return r.user;
  }, []);

  const loginByCode = useCallback(async (account: string, code: string, remember = false) => {
    const r = await apiLoginByCode(account, code);
    setToken(r.token, remember);
    setUser(r.user);
    return r.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const r = await apiRegister(payload);
    // 管理员注册进入待审核:无 token,返回 null 由调用方提示
    if (!('token' in r)) return null;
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
    <AuthContext.Provider value={{ user, loading, login, loginByCode, register, reload, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
