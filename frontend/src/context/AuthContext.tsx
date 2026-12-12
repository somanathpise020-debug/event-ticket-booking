import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { api } from "../services/api";
import {
  AUTH_EXPIRED_EVENT,
  getStoredToken,
  removeStoredToken,
  storeToken
} from "../services/authStorage";
import type { AuthUser, RegisteredUser } from "../types/api";

interface TokenClaims {
  sub: string;
  email: string;
  role: AuthUser["role"];
  exp: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login(email: string, password: string): Promise<void>;
  register(email: string, password: string): Promise<RegisteredUser>;
  logout(): void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readClaims(token: string): TokenClaims | null {
  try {
    const encodedPayload = token.split(".")[1];
    if (!encodedPayload) {
      return null;
    }

    const base64 = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const claims: unknown = JSON.parse(window.atob(paddedBase64));
    if (typeof claims !== "object" || claims === null) {
      return null;
    }

    const data = claims as Record<string, unknown>;
    if (
      typeof data.sub !== "string" ||
      !/^[1-9]\d*$/.test(data.sub) ||
      typeof data.email !== "string" ||
      (data.role !== "user" && data.role !== "admin") ||
      typeof data.exp !== "number" ||
      !Number.isSafeInteger(data.exp) ||
      data.exp * 1000 <= Date.now()
    ) {
      return null;
    }

    return {
      sub: data.sub,
      email: data.email,
      role: data.role,
      exp: data.exp
    };
  } catch {
    return null;
  }
}

function makeUser(token: string): AuthUser | null {
  const claims = readClaims(token);
  if (!claims) {
    return null;
  }
  return {
    id: Number(claims.sub),
    email: claims.email,
    role: claims.role
  };
}

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [token, setToken] = useState<string | null>(() => {
    const storedToken = getStoredToken();
    if (storedToken && makeUser(storedToken)) {
      return storedToken;
    }
    if (storedToken) {
      removeStoredToken();
    }
    return null;
  });
  const user = token ? makeUser(token) : null;

  const logout = useCallback(() => {
    removeStoredToken();
    setToken(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await api.login(email, password);
    const authenticatedUser = makeUser(response.token);
    if (!authenticatedUser) {
      throw new Error("The server returned an invalid or expired login token.");
    }
    storeToken(response.token);
    setToken(response.token);
  }, []);

  const register = useCallback(
    async (email: string, password: string) => (await api.register(email, password)).user,
    []
  );

  useEffect(() => {
    const onExpired = () => {
      removeStoredToken();
      setToken(null);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  useEffect(() => {
    if (!token) {
      return;
    }
    const claims = readClaims(token);
    if (!claims) {
      logout();
      return;
    }
    const timeout = window.setTimeout(
      logout,
      Math.max(0, claims.exp * 1000 - Date.now())
    );
    return () => window.clearTimeout(timeout);
  }, [logout, token]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    token,
    isAuthenticated: user !== null,
    isAdmin: user?.role === "admin",
    login,
    register,
    logout
  }), [login, logout, register, token, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
