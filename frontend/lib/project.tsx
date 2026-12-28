"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { fetchProjects } from "./auth";
import { api } from "./api";
import type { Project } from "./types";

interface ProjectState {
  ready: boolean;
  accessReady: boolean;
  projects: Project[];
  project: Project | null;
  roles: string[];
  capabilities: string[];
  hasCap: (cap: string) => boolean;
  selectProject: (id: string) => void;
  reload: () => Promise<void>;
}

const ProjectContext = createContext<ProjectState | null>(null);
const STORAGE_KEY = "buildmind.projectId";

export function ProjectProvider({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const urlProject = params.get("project_id");
  const [ready, setReady] = useState(false);
  const [accessReady, setAccessReady] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [capabilities, setCapabilities] = useState<string[]>([]);

  const reload = useCallback(async () => {
    try {
      const list = await fetchProjects();
      setProjects(list);
      setProjectId((current) => {
        if (current && list.some((p) => p.id === current)) return current;
        const stored =
          typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
        if (stored && list.some((p) => p.id === stored)) return stored;
        return list[0]?.id ?? null;
      });
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (urlProject) setProjectId(urlProject);
  }, [urlProject]);

  const selectProject = useCallback((id: string) => {
    setProjectId(id);
    if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, id);
  }, []);

  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? null,
    [projects, projectId],
  );

  useEffect(() => {
    if (!project) {
      setRoles([]);
      setCapabilities([]);
      setAccessReady(true);
      return;
    }
    let active = true;
    setAccessReady(false);
    api<{ your_roles?: string[]; your_capabilities?: string[] }>(`/projects/${project.id}/roles`, { projectId: project.id })
      .then((res) => {
        if (!active) return;
        setRoles(res.your_roles || []);
        setCapabilities(res.your_capabilities || []);
      })
      .catch(() => {
        if (!active) return;
        setRoles([]);
        setCapabilities([]);
      })
      .finally(() => {
        if (active) setAccessReady(true);
      });
    return () => {
      active = false;
    };
  }, [project]);

  const capSet = useMemo(() => new Set(capabilities), [capabilities]);
  const hasCap = useCallback((cap: string) => capSet.has(cap), [capSet]);

  return (
    <ProjectContext.Provider
      value={{ ready, accessReady, projects, project, roles, capabilities, hasCap, selectProject, reload }}
    >
      {children}
    </ProjectContext.Provider>
  );
}

export function useProject(): ProjectState {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject must be used inside ProjectProvider");
  return ctx;
}
