import { ApiClientError as SharedApiError, createApiClient as createSharedApiClient } from "@kevbot/api-client";
import type {
  ApiPlaylist,
  ApiTrack,
  ApiUser,
  AuthGrantResponse,
  AuthMeResponse,
  FarewellResponse,
  GreetingResponse,
  PaginatedResponse,
  TrackFetchParams,
  UnifiedSearchRequest,
  UnifiedSearchResponse,
} from "@kevbot/api-client";
import type { ApiMethod } from "@kevbot/api-client";

export type {
  AuthGrantResponse,
  AuthMeResponse,
  FarewellResponse,
  GreetingResponse,
  TrackFetchParams,
} from "@kevbot/api-client";

export type AuthorizationRole = "user" | "moderator" | "admin";
export type AdminUser = ApiUser & { authorization_role: AuthorizationRole };

export type FetchLike = typeof fetch;

export interface AuthStore {
  getToken(): string | null;
  setToken(token: string | null): void;
  isTokenExpired(): boolean;
}

export type UnauthenticatedReason = "logout" | "refresh_failed" | "unauthorized";
export type AuthEvent = { type: "authenticated" } | { type: "unauthenticated"; reason?: UnauthenticatedReason };
export interface AuthEvents {
  subscribe(listener: (event: AuthEvent) => void): () => void;
}

function createAuthEventEmitter() {
  const listeners = new Set<(event: AuthEvent) => void>();
  return {
    subscribe(listener: (event: AuthEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event: AuthEvent) {
      listeners.forEach((listener) => listener(event));
    },
  };
}

export function isTokenExpired(jwt: string): boolean {
  try {
    const [, payload] = jwt.split(".");
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === "number" ? Date.now() / 1000 >= exp - 15 : true;
  } catch {
    return true;
  }
}

export function createMemoryAuthStore(): AuthStore {
  let token: string | null = null;
  return {
    getToken: () => token,
    setToken: (value) => {
      token = value;
    },
    isTokenExpired: () => (token ? isTokenExpired(token) : true),
  };
}

export { SharedApiError as ApiError };

export class UnauthenticatedError extends SharedApiError {
  readonly reason?: UnauthenticatedReason;

  constructor(message = "Unauthenticated", reason?: UnauthenticatedReason) {
    super("auth", 401);
    this.name = "UnauthenticatedError";
    this.message = message;
    this.reason = reason;
  }
}

export type ApiClient = ReturnType<typeof createApiClient>;

function parseGrant(value: unknown): AuthGrantResponse {
  if (
    !value ||
    typeof value !== "object" ||
    !("access_token" in value) ||
    typeof value.access_token !== "string" ||
    value.access_token.length === 0 ||
    !("token_type" in value) ||
    value.token_type !== "Bearer" ||
    !("expires_in" in value) ||
    typeof value.expires_in !== "number"
  )
    throw new Error("Invalid authentication response");
  return value as AuthGrantResponse;
}

export function createApiClient(opts: { baseUrl: string; fetch?: FetchLike; timeoutMs?: number }) {
  const transport = createSharedApiClient({
    baseUrl: opts.baseUrl,
    fetch: opts.fetch,
    timeoutMs: opts.timeoutMs,
    maxResponseBytes: 8 * 1024 * 1024,
    maxConcurrentRequests: 32,
  });
  const baseUrl = transport.baseUrl;
  const auth = createMemoryAuthStore();
  let refreshFlight: Promise<boolean> | undefined;
  const authEventsEmitter = createAuthEventEmitter();
  const authEvents: AuthEvents = {
    subscribe: (listener) => authEventsEmitter.subscribe(listener),
  };

  async function performRefresh(): Promise<boolean> {
    try {
      const data = await transport.request<AuthGrantResponse>("/v1/auth/refresh", {
        method: "POST",
        credentials: "include",
        parse: parseGrant,
      });
      const hadPreviousToken = auth.getToken() !== null;
      auth.setToken(data.access_token);
      if (hadPreviousToken) authEventsEmitter.emit({ type: "authenticated" });
      return true;
    } catch {
      auth.setToken(null);
      return false;
    }
  }

  function refreshAccessToken(): Promise<boolean> {
    if (refreshFlight) return refreshFlight;
    const flight = performRefresh();
    refreshFlight = flight;
    void flight.finally(() => {
      if (refreshFlight === flight) refreshFlight = undefined;
    });
    return flight;
  }

  async function doFetch<T>(
    path: string,
    init?: RequestInit,
    query?: Record<string, string | number | boolean | undefined>,
    bytes = false,
  ): Promise<T> {
    const method = (init?.method ?? "GET").toUpperCase() as ApiMethod;
    let unauthReason: UnauthenticatedReason | undefined;

    for (let attempt = 0; attempt < 2; attempt++) {
      if (auth.isTokenExpired()) {
        const refreshed = await refreshAccessToken();
        if (!refreshed) {
          unauthReason = "refresh_failed";
          break;
        }
      }

      const headers = new Headers(init?.headers ?? {});
      const token = auth.getToken();
      headers.set("Authorization", `Bearer ${token}`);
      try {
        const options = {
          method,
          query,
          headers,
          body: init?.body,
          credentials: init?.credentials ?? "same-origin",
          cache: init?.cache,
          signal: init?.signal ?? undefined,
        };
        if (bytes) {
          return (await transport.requestBytes(path, {
            ...options,
            accept: "audio/mpeg",
            expectedContentType: /^audio\/mpeg(?:\s*;|$)/i,
          })) as T;
        }
        return await transport.request<T>(path, options);
      } catch (error) {
        if (!(error instanceof SharedApiError) || error.status !== 401) throw error;
        if (auth.getToken() === token) auth.setToken(null);
        unauthReason = "unauthorized";
      }
    }

    const reason = unauthReason ?? "unauthorized";
    auth.setToken(null);
    authEventsEmitter.emit({ type: "unauthenticated", reason });
    throw new UnauthenticatedError("Unauthenticated", reason);
  }

  async function exchangeDiscordCode(code: string): Promise<AuthGrantResponse> {
    const data = await transport.request<AuthGrantResponse>("/v1/auth/discord-exchange", {
      method: "POST",
      credentials: "include",
      json: { code },
      parse: parseGrant,
    });
    if (data.access_token) {
      auth.setToken(data.access_token);
      authEventsEmitter.emit({ type: "authenticated" });
    }
    return data;
  }

  async function logout(): Promise<void> {
    await doFetch<void>("/v1/auth/logout", { method: "POST", credentials: "include" });
    auth.setToken(null);
    authEventsEmitter.emit({ type: "unauthenticated", reason: "logout" });
  }

  async function ensureStreamAccess(): Promise<void> {
    if (!auth.isTokenExpired()) return;
    if (await refreshAccessToken()) return;
    authEventsEmitter.emit({ type: "unauthenticated", reason: "refresh_failed" });
    throw new UnauthenticatedError("Unauthenticated", "refresh_failed");
  }

  async function fetchMe(): Promise<AuthMeResponse> {
    return doFetch<AuthMeResponse>("/v1/auth/me");
  }

  const trackQuery = async (params: TrackFetchParams = {}) => {
    const query: Record<string, string | number | boolean | undefined> = {
      offset: params.offset,
      limit: params.limit,
      include_deleted: params.include_deleted,
      user_id: params.user_id,
      playlist_id: params.playlist_id,
    };
    return doFetch<PaginatedResponse<ApiTrack>>("/v1/tracks", undefined, query);
  };

  async function fetchPlaylists(params: { include_deleted?: boolean } = {}): Promise<ApiPlaylist[]> {
    return doFetch<ApiPlaylist[]>("/v1/playlists", undefined, params);
  }

  async function unifiedSearch(params: UnifiedSearchRequest): Promise<UnifiedSearchResponse> {
    const query: Record<string, string | number | boolean | undefined> = {
      q: params.q?.trim() || undefined,
      type: params.type,
      sort: params.sort,
      order: params.order,
      include_deleted: params.include_deleted,
      limit: params.limit,
      offset: params.offset,
      playlist_id: params.playlistId ?? undefined,
      user_id: params.userId ?? undefined,
    };
    return doFetch<UnifiedSearchResponse>("/v1/search", undefined, query);
  }

  async function reportPlay(
    trackId: number,
    eventId: string,
    playlist?: { id: number; sessionId: string },
  ): Promise<unknown> {
    const send = () =>
      doFetch<unknown>("/v1/plays/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: eventId,
          track_id: trackId,
          play_type: playlist ? "sequential" : "play",
          ...(playlist
            ? { source: "playlist", playlist_id: playlist.id, playlist_session_id: playlist.sessionId }
            : {}),
        }),
      });
    try {
      return await send();
    } catch (error) {
      if (
        !(error instanceof SharedApiError) ||
        (error.kind !== "timeout" &&
          !(error.kind === "unavailable" && (error.status === undefined || error.status >= 500)))
      ) {
        throw error;
      }
      return send();
    }
  }

  return {
    baseUrl,
    authEvents,
    auth: { exchangeDiscordCode, logout, fetchMe, ensureStreamAccess },
    plays: { report: reportPlay },
    audio: {
      normalize: (file: File, signal?: AbortSignal) => {
        const body = new FormData();
        body.append("file", file);
        return doFetch<Uint8Array>("/v1/audio/normalize", { method: "POST", body, signal }, undefined, true);
      },
    },
    tracks: {
      upload: (file: File, name: string) => {
        const body = new FormData();
        body.append("file", file);
        body.append("name", name);
        return doFetch<ApiTrack>("/v1/tracks", { method: "POST", body });
      },
      fetch: trackQuery,
      get: (id: number | string) => doFetch<ApiTrack>(`/v1/tracks/${encodeURIComponent(String(id))}`),
      rename: (id: number, name: string) =>
        doFetch<ApiTrack>(`/v1/tracks/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }),
      delete: (id: number) => doFetch<ApiTrack>(`/v1/tracks/${id}`, { method: "DELETE" }),
      restore: (id: number, name?: string) =>
        doFetch<ApiTrack>(`/v1/tracks/${id}/restore`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(name ? { name } : {}),
        }),
      download: (id: number) => doFetch<Uint8Array>(`/v1/tracks/${id}/download`, undefined, undefined, true),
      streamUrl: (id: number | string) => `${baseUrl}/v1/tracks/${encodeURIComponent(String(id))}/stream`,
    },
    playlists: {
      fetch: fetchPlaylists,
      get: (id: number | string) => doFetch<ApiPlaylist>(`/v1/playlists/${encodeURIComponent(String(id))}`),
      create: (name: string) =>
        doFetch<ApiPlaylist>("/v1/playlists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }),
      rename: (id: number, name: string) =>
        doFetch<ApiPlaylist>(`/v1/playlists/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }),
      delete: (id: number) => doFetch<ApiPlaylist>(`/v1/playlists/${id}`, { method: "DELETE" }),
      restore: (id: number, name?: string) =>
        doFetch<ApiPlaylist>(`/v1/playlists/${id}/restore`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(name ? { name } : {}),
        }),
      tracks: (id: number) => doFetch<ApiTrack[]>(`/v1/playlists/${id}/tracks`),
      addTracks: (id: number, trackIds: number[]) =>
        doFetch<unknown>(`/v1/playlists/${id}/tracks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track_ids: trackIds }),
        }),
      removeTracks: (id: number, trackIds: number[]) =>
        doFetch<unknown>(`/v1/playlists/${id}/tracks`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track_ids: trackIds }),
        }),
    },
    users: {
      fetch: (id: number | string) => doFetch<ApiUser>(`/v1/users/${encodeURIComponent(String(id))}`),
      greeting: (id: number | string) =>
        doFetch<GreetingResponse>(`/v1/users/${encodeURIComponent(String(id))}/greeting`),
      farewell: (id: number | string) =>
        doFetch<FarewellResponse>(`/v1/users/${encodeURIComponent(String(id))}/farewell`),
      setGreeting: (trackId: number | null, playlistId: number | null) =>
        doFetch<GreetingResponse>("/v1/users/@me/greeting", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ greeting_track_id: trackId, greeting_playlist_id: playlistId }),
        }),
      setFarewell: (trackId: number | null, playlistId: number | null) =>
        doFetch<FarewellResponse>("/v1/users/@me/farewell", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ farewell_track_id: trackId, farewell_playlist_id: playlistId }),
        }),
    },
    admin: {
      users: () => doFetch<AdminUser[]>("/v1/admin/users"),
      setRole: (id: number, role: AuthorizationRole) =>
        doFetch<AdminUser>(`/v1/admin/users/${id}/role`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role }),
        }),
    },
    search: { unified: unifiedSearch },
    fetch: doFetch,
    close: () => transport.close(),
  };
}
