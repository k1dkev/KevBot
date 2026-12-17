"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoginButton } from "@/components/login-button";
import { useAuth } from "@/lib/contexts/auth-context";

const DEFAULT_REDIRECT = "/tracks";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated, isLoading, checkAuth } = useAuth();
  const [discordId, setDiscordId] = useState("");
  const [localError, setLocalError] = useState("");
  const [localPending, setLocalPending] = useState(false);

  async function localLogin(id: string, createPreview = false) {
    setLocalPending(true);
    setLocalError("");
    try {
      const response = await fetch("/api/local-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discordId: id, createPreview }),
      });
      if (!response.ok) {
        const result = await response.json();
        setLocalError(result.error ?? "Local sign-in failed.");
        return;
      }
      await checkAuth();
    } catch {
      setLocalError("Local sign-in failed. Please try again.");
    } finally {
      setLocalPending(false);
    }
  }

  const redirectParam = searchParams?.get("redirect") ?? DEFAULT_REDIRECT;

  const redirectTarget = useMemo(() => {
    if (!redirectParam.startsWith("/")) {
      return DEFAULT_REDIRECT;
    }
    try {
      const normalized = new URL(redirectParam, "https://placeholder.local");
      const path = `${normalized.pathname}${normalized.search}`;
      if (path === "/login" || path.startsWith("/auth/discord/callback")) {
        return DEFAULT_REDIRECT;
      }
      return path;
    } catch {
      return DEFAULT_REDIRECT;
    }
  }, [redirectParam]);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace(redirectTarget);
    }
  }, [isAuthenticated, isLoading, redirectTarget, router]);

  return (
    <div className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold">Sign in to KevBot</h1>
          <p className="text-muted-foreground">
            {isLoading ? "Checking your account..." : "You need to sign in to continue."}
          </p>
        </div>
        <div className="space-y-4 rounded-xl border bg-background/80 p-6 shadow-sm backdrop-blur">
          {searchParams.get("error") === "no_account" && (
            <p role="alert">
              You don’t have a KevBot account yet. Use a library command such as search!hello in Discord first, then try
              signing in again.
            </p>
          )}
          {searchParams.get("error") === "invalid_state" && (
            <p role="alert">Your sign-in request expired or could not be verified. Please try again.</p>
          )}
          {searchParams.get("error") === "exchange_failed" && <p role="alert">Sign in failed. Please try again.</p>}
          <LoginButton redirect={redirectTarget} />
          {process.env.NEXT_PUBLIC_LOCAL_DEV_LOGIN === "true" && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void localLogin(discordId);
              }}
              className="space-y-3 border-t pt-4"
            >
              <label htmlFor="local-discord-id" className="block text-sm font-medium">
                Local dataset sign-in: Discord user ID
              </label>
              <input
                id="local-discord-id"
                value={discordId}
                onChange={(event) => setDiscordId(event.target.value)}
                className="w-full rounded border bg-background p-2"
                required
                inputMode="numeric"
              />
              {localError && <p role="alert">{localError}</p>}
              <button type="submit" disabled={localPending} className="rounded border px-4 py-2">
                {localPending ? "Signing in..." : "Sign in locally"}
              </button>
              <button
                type="button"
                disabled={localPending}
                onClick={() => void localLogin("123456789012345678", true)}
                className="block w-full text-sm underline"
              >
                Use local preview account
              </button>
              <p className="text-xs text-muted-foreground">
                Uses an existing user in this local dataset; does not authenticate with Discord.
              </p>
            </form>
          )}
          <p className="text-xs text-muted-foreground">
            By continuing you agree to share your Discord profile so we can personalize your experience.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-center">
            <h1 className="text-2xl font-semibold">Loading login page...</h1>
          </div>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
