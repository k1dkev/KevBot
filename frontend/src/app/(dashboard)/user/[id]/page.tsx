"use client";

import { use } from "react";
import { notFound } from "next/navigation";
import { api } from "@/lib/api-browser-client";
import { useAuthenticatedResource } from "@/lib/hooks/useAuthenticatedResource";
import UserPageClient from "./user-page-client";

const loadUser = (id: string) => api.users.fetch(id);

export default function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { value: user, error } = useAuthenticatedResource(id, loadUser);
  if (error === "not_found") notFound();
  if (error) return <p role="alert">Could not load this user.</p>;
  if (!user) return <p>Loading user…</p>;
  return (
    <div className="kb-view">
      <UserPageClient user={user} />
    </div>
  );
}
