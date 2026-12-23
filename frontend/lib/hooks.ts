"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useProject } from "./project";

export function useApi<T>(
  path: string | null,
  query?: Record<string, string | number | boolean | undefined | null>,
  opts?: { projectScoped?: boolean; deps?: unknown[] },
) {
  const { project } = useProject();
  const projectScoped = opts?.projectScoped ?? true;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const projectId = projectScoped ? project?.id ?? null : null;
  const queryKey = JSON.stringify(query ?? {});

  const load = useCallback(async () => {
    if (!path || (projectScoped && !projectId)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api<T>(path, {
        query: JSON.parse(queryKey),
        projectId,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }, [path, queryKey, projectId, projectScoped]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, ...(opts?.deps ?? [])]);

  return { data, error, loading, reload: load, projectId };
}
