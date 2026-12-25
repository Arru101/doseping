import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../api';
import { connectSocket, disconnectSocket } from '../socket';
import { AuthUser, LiveConfig } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  socketConnected: boolean;
  config: LiveConfig;
  setConfig: React.Dispatch<React.SetStateAction<LiveConfig>>;
  login: (email: string, password: string, totpCode?: string) => Promise<{ mfaRequired?: boolean; message?: string }>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    role: 'USER' | 'PHARMACIST';
  }) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const DEFAULT_CONFIG: LiveConfig = {
  searchRadiusKm: 3,
  requestTtlSeconds: 180,
  maxUploadMb: 5,
  captchaEnabled: true,
  maintenanceMode: false,
  rxStrictMode: true,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [socketConnected, setSocketConnected] = useState(false);
  const [config, setConfig] = useState<LiveConfig>(DEFAULT_CONFIG);

  const wireSocket = () => {
    const s = connectSocket();
    if (!s) return;
    s.off('connect');
    s.off('disconnect');
    s.off('system:settings_updated');
    s.on('connect', () => setSocketConnected(true));
    s.on('disconnect', () => setSocketConnected(false));
    s.on('system:settings_updated', (live: LiveConfig) => setConfig(live));
    if (s.connected) setSocketConnected(true);
  };

  const refreshUser = async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/me');
      setUser(data.user);
      wireSocket();
    } catch {
      setStoredToken(null);
      setUser(null);
      disconnectSocket();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    apiRequest<LiveConfig>('/user/config')
      .then(setConfig)
      .catch(() => {});
    void refreshUser();
    return () => {
      disconnectSocket();
    };
  }, []);

  const login = async (email: string, password: string, totpCode?: string) => {
    const data = await apiRequest<{
      token?: string;
      user?: AuthUser;
      mfaRequired?: boolean;
      message?: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, totpCode }),
    });

    if (data.mfaRequired) {
      return { mfaRequired: true, message: data.message };
    }
    if (data.token && data.user) {
      setStoredToken(data.token);
      setUser(data.user);
      disconnectSocket();
      wireSocket();
    }
    return {};
  };

  const register = async (payload: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    role: 'USER' | 'PHARMACIST';
  }) => {
    const data = await apiRequest<{ token: string; user: AuthUser }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(data.token);
    setUser(data.user);
    disconnectSocket();
    wireSocket();
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setSocketConnected(false);
    disconnectSocket();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        socketConnected,
        config,
        setConfig,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
