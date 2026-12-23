"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";
import type { MeResponse, Organization, Project, User } from "./types";

interface AuthState {
  ready: boolean;
  user: User | null;
  organizations: Organization[];
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setOrganizations([]);
      setReady(true);
      return;
    }
    try {
      const me = await api<MeResponse>("/auth/me");
      setUser(me.user);
      setOrganizations(me.organizations || []);
    } catch {
      setToken(null);
      setUser(null);
      setOrganizations([]);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api<{ access_token: string }>("/auth/login", {
        body: { email, password },
      });
      setToken(res.access_token);
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    setToken(null);
    setUser(null);
    setOrganizations([]);
  }, []);

  return (
    <AuthContext.Provider value={{ ready, user, organizations, refresh, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export async function fetchProjects(): Promise<Project[]> {
  const res = await api<Project[] | { projects: Project[] }>("/projects");
  return Array.isArray(res) ? res : res.projects || [];
}
