import { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

const AuthContext = createContext(undefined);

const USERS_KEY = 'app_users';
const SESSION_KEY = 'app_session';
const LEGACY_USER_KEYS = ['student_accounts', 'students', 'registered_students'];

const normalizeEmail = (email) => (email || '').trim().toLowerCase();
const normalizeUsername = (username) => (username || '').trim().toLowerCase();

const normalizeUser = (user, fallbackEmail) => {
  const email = normalizeEmail(user?.email || fallbackEmail);
  if (!email || !user?.password) return null;

  return {
    id: user.id || crypto.randomUUID(),
    email,
    username: normalizeUsername(user.username || user.user_name || ''),
    password: user.password,
    fullName: user.fullName || user.full_name || user.name || 'Student',
    role: user.role || 'student',
    registerNumber: user.registerNumber || user.register_number || null,
    employeeNumber: user.employeeNumber || user.employee_number || null,
    section: user.section || null,
    subjectIds: Array.isArray(user.subjectIds)
      ? user.subjectIds
      : Array.isArray(user.subject_ids)
      ? user.subject_ids
      : [],
  };
};

const readUserStore = (key) => {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed) return {};

    if (Array.isArray(parsed)) {
      return parsed.reduce((acc, user) => {
        const normalized = normalizeUser(user);
        if (normalized) acc[normalized.email] = normalized;
        return acc;
      }, {});
    }

    return Object.entries(parsed).reduce((acc, [storedEmail, user]) => {
      const normalized = normalizeUser(user, storedEmail);
      if (normalized) acc[normalized.email] = normalized;
      return acc;
    }, {});
  } catch {
    return {};
  }
};

const loadUsers = () => readUserStore(USERS_KEY);

const loadAllKnownUsers = () => {
  const users = loadUsers();
  const migrated = { ...users };

  LEGACY_USER_KEYS.forEach((key) => {
    Object.assign(migrated, readUserStore(key));
  });

  if (Object.keys(migrated).length !== Object.keys(users).length) {
    saveUsers(migrated);
  }

  return migrated;
};

const saveUsers = (users) => {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  localStorage.setItem('student_accounts', JSON.stringify(Object.values(users).filter((u) => u.role === 'student')));
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [loading] = useState(false);

  // Restore session on mount
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        setUser(s.user);
        setProfile(s.profile);
        setUserRole(s.role);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const persistSession = (sessionUser, sessionProfile, role) => {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ user: sessionUser, profile: sessionProfile, role })
    );
  };

  const createMockProfile = (id, email, fullName, role, extras = {}) => ({
    id,
    user_id: id,
    email,
    full_name: fullName,
    role,
    ...extras,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const signUp = async (email, password, fullName, role) => {
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName, role }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Signup failed');
      
      const userWithMappedKeys = {
        ...data.user,
        full_name: data.user.fullName,
        register_number: data.user.registerNumber,
        employee_number: data.user.employeeNumber,
      };
      setUser(userWithMappedKeys);
      setProfile(userWithMappedKeys);
      setUserRole(userWithMappedKeys.role);
      persistSession(userWithMappedKeys, userWithMappedKeys, userWithMappedKeys.role);
      if (data.token) {
        sessionStorage.setItem('app_token', data.token);
      }
      return { error: null };
    } catch (error) {
      return { error };
    }
  };

  const signIn = async (identifier, password) => {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Login failed');

      const userWithMappedKeys = {
        ...data.user,
        full_name: data.user.fullName,
        register_number: data.user.registerNumber,
        employee_number: data.user.employeeNumber,
      };
      setUser(userWithMappedKeys);
      setProfile(userWithMappedKeys);
      setUserRole(userWithMappedKeys.role);
      persistSession(userWithMappedKeys, userWithMappedKeys, userWithMappedKeys.role);
      if (data.token) {
        sessionStorage.setItem('app_token', data.token);
      }
      return { error: null };
    } catch (error) {
      return { error };
    }
  };

  const signOut = async () => {
    setUser(null);
    setProfile(null);
    setUserRole(null);
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem('app_token');
  };

  const adminCreateStudent = async ({ fullName, email, password, registerNumber, username }) => {
    try {
      const response = await apiFetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password, registerNumber, username, role: 'student' }),
      });
      
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || data.message || 'Failed to create student');
        return { error: null };
      } else {
        const text = await response.text();
        if (!response.ok) throw new Error(text || 'Failed to create student');
        return { error: null };
      }
    } catch (error) {
      console.error('Signup Error:', error);
      return { error };
    }
  };

  const adminCreateFaculty = async ({ fullName, email, password, employeeNumber, section, subjectIds, username }) => {
    try {
      const response = await apiFetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password, employeeNumber, section, subjectIds, username, role: 'teacher' }),
      });
      
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || data.message || 'Failed to create faculty');
        return { error: null };
      } else {
        const text = await response.text();
        if (!response.ok) throw new Error(text || 'Failed to create faculty');
        return { error: null };
      }
    } catch (error) {
      console.error('Faculty Signup Error:', error);
      return { error };
    }
  };

  const getAllUsers = async () => {
    try {
      const response = await apiFetch('/api/auth/users');
      if (!response.ok) return [];
      return await response.json();
    } catch {
      return [];
    }
  };

  const resetPassword = async (email) => {
    return { error: null };
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session: null,
        profile,
        userRole,
        loading,
        signUp,
        signIn,
        signOut,
        resetPassword,
        getAllUsers,
        adminCreateStudent,
        adminCreateFaculty,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
