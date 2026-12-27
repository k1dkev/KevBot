"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-browser-client";
import type { AdminUser, AuthorizationRole } from "@/lib/api-client";
import { useAuth } from "@/lib/contexts/auth-context";

export default function AdminPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<Record<number, AuthorizationRole>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    void api.admin
      .users()
      .then((items) => {
        if (active) setUsers(items);
      })
      .catch((error: unknown) => {
        if (active)
          setError(
            error instanceof ApiError && error.status === 403 ? "Admin access is required." : "Could not load users.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function save(target: AdminUser) {
    const next = roles[target.id] ?? target.authorization_role;
    if (
      next === target.authorization_role ||
      !window.confirm(
        `Change ${target.discord_username ?? target.discord_id} from ${target.authorization_role} to ${next}?`,
      )
    )
      return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.admin.setRole(target.id, next);
      setUsers((previous) => previous.map((item) => (item.id === target.id ? updated : item)));
      setRoles((previous) => ({ ...previous, [target.id]: updated.authorization_role }));
      setMessage("Role updated.");
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 403
          ? "You do not have permission to change this role."
          : "Could not change the role. The last admin cannot be demoted.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Administration</h1>
      <p>Changes affect what users can do throughout KevBot. You cannot change your own role.</p>
      {loading && <p>Loading users…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <ul className="space-y-3">
        {users.map((target) => (
          <li key={target.id} className="rounded border p-3">
            <strong>{target.discord_username ?? target.discord_id}</strong> <span>({target.discord_id})</span>
            <label>
              {" "}
              Role{" "}
              <select
                aria-label={`Role for ${target.discord_username ?? target.discord_id}`}
                value={roles[target.id] ?? target.authorization_role}
                disabled={busy || target.id === user?.id}
                onChange={(event) =>
                  setRoles((previous) => ({ ...previous, [target.id]: event.target.value as AuthorizationRole }))
                }
              >
                <option value="user">User</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Admin</option>
              </select>
            </label>
            <button
              disabled={
                busy ||
                target.id === user?.id ||
                (roles[target.id] ?? target.authorization_role) === target.authorization_role
              }
              onClick={() => void save(target)}
            >
              Apply role
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
