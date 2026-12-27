"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api-client";

type Result<T> = { id: string; value: T | null; error: "not_found" | "failed" | null };

export function useAuthenticatedResource<T>(id: string, load: (id: string) => Promise<T>) {
  const [result, setResult] = useState<Result<T>>({ id, value: null, error: null });
  useEffect(() => {
    let cancelled = false;
    setResult({ id, value: null, error: null });
    void load(id)
      .then((value) => {
        if (!cancelled) setResult({ id, value, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setResult({
            id,
            value: null,
            error: error instanceof ApiError && error.status === 404 ? "not_found" : "failed",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [id, load]);
  return result.id === id ? result : { id, value: null, error: null };
}
