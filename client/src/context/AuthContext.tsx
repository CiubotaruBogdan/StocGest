import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, setStoredToken } from '../api/client';
import { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  setupCompleted: boolean;
  adminMustChangePassword: boolean;
  pendingUsersCount: number;
  settings: Record<string, string>;
  canManageStock: boolean;
  isAdmin: boolean;
  isVerifier: boolean;
  isAccountant: boolean;
  isCommander: boolean;
  canApproveCompliance: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshSetupStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  setupCompleted: true,
  adminMustChangePassword: false,
  pendingUsersCount: 0,
  settings: {},
  canManageStock: false,
  isAdmin: false,
  isVerifier: false,
  isAccountant: false,
  isCommander: false,
  canApproveCompliance: false,
  login: async () => {},
  logout: async () => {},
  refreshSession: async () => {},
  refreshSetupStatus: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupCompleted, setSetupCompleted] = useState(true);
  const [adminMustChangePassword, setAdminMustChangePassword] = useState(false);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);
  const [settings, setSettings] = useState<Record<string, string>>({});

  const refreshSetupStatus = useCallback(async () => {
    try {
      const st = await apiFetch<{
        setup_completed: boolean;
        admin_must_change_password?: boolean;
      }>('/api/setup/status');
      setSetupCompleted(st.setup_completed);
      setAdminMustChangePassword(Boolean(st.admin_must_change_password));
    } catch {
      setSetupCompleted(true);
      setAdminMustChangePassword(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      await refreshSetupStatus();
      const data = await apiFetch<{
        user: User;
        pendingUsersCount: number;
        settings: Record<string, string>;
      }>('/api/auth/me');
      setUser(data.user);
      setPendingUsersCount(data.pendingUsersCount || 0);
      setSettings(data.settings || {});
    } catch {
      setUser(null);
      setPendingUsersCount(0);
    } finally {
      setLoading(false);
    }
  }, [refreshSetupStatus]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (username: string, password: string) => {
    const data = await apiFetch<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(data.token);
    setUser(data.user);
    await refreshSession();
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setPendingUsersCount(0);
  };

  const isAdmin = user?.role === 'administrator';
  const canManageStock = user?.role === 'administrator' || user?.role === 'gestionar';
  const isVerifier = user?.role === 'verificator';
  const isAccountant = user?.role === 'contabil';
  const isCommander = user?.role === 'comandant';
  const canApproveCompliance = user?.role === 'administrator' || user?.role === 'comandant';

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        setupCompleted,
        adminMustChangePassword,
        pendingUsersCount,
        settings,
        canManageStock,
        isAdmin,
        isVerifier,
        isAccountant,
        isCommander,
        canApproveCompliance,
        login,
        logout,
        refreshSession,
        refreshSetupStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
