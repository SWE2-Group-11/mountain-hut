import React, { useEffect, useRef, useState } from 'react';
import { apiClient, ApiError } from '../../api/client';
import { AuthContext, type User } from './AuthContext';

// What the backend sends for an account: the flag may be called must_change_password or mustChangePassword
type SessionResponse = Omit<User, 'mustChangePassword'> & {
  must_change_password?: boolean | number;
  mustChangePassword?: boolean;
};

function toUser(data: SessionResponse): User {
  const { must_change_password, mustChangePassword, ...rest } = data;
  return { ...rest, mustChangePassword: Boolean(mustChangePassword ?? must_change_password) };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  // Set by login, logout and password change: a startup check answered later is out of date
  // (e.g. a 401 sent before the login) and must not replace the user they set.
  const sessionChanged = useRef(false);

  // Load session on startup
  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      try {
        const data: SessionResponse = await apiClient.get('/session/current');
        if (!cancelled && !sessionChanged.current) setUser(toUser(data));
      } catch (err) {
        // 401 simply means "not logged in"; anything else is a real problem
        if (!(err instanceof ApiError && err.status === 401)) {
          console.error('Could not load the session', err);
        }
        if (!cancelled && !sessionChanged.current) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadSession();
    return () => {
      cancelled = true;
    };
  }, []);

  // Throws on failure (e.g. ApiError 401) so the login form can show the message
  const login = async (email: string, password: string) => {
    const data: SessionResponse = await apiClient.post('/session', { email, password });
    sessionChanged.current = true;
    setUser(toUser(data));
  };

  const logout = async () => {
    try {
      await apiClient.delete('/session/current');
    } finally {
      sessionChanged.current = true;
      setUser(null);
    }
  };

  // PUT /accounts/current/password. Throws on failure so the form can say why:
  // 400 = weak/too short password, 401 = wrong current password (or session expired).
  const changePassword = async (currentPassword: string, newPassword: string) => {
    const data: SessionResponse = await apiClient.put('/accounts/current/password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    sessionChanged.current = true;
    setUser(toUser(data));
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, changePassword }}>
      {children}
    </AuthContext.Provider>
  );
};