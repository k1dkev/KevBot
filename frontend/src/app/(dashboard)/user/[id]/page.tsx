import { notFound } from "next/navigation";
import { getServerApiUrl } from "@/lib/server-api-url";
import { ApiUser } from "@/lib/types";
import { ApiClientError, createApiClient } from "@kevbot/api-client";
import UserPageClient from "./user-page-client";

interface UserPageProps {
  params: Promise<{ id: string }>;
}

async function fetchUser(id: string): Promise<ApiUser> {
  const api = createApiClient({ baseUrl: getServerApiUrl() });
  try {
    return await api.request<ApiUser>(`/v1/users/${encodeURIComponent(id)}`, { cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) notFound();
    throw new Error(`Failed to load user ${id}`);
  } finally {
    api.close();
  }
}

export default async function UserPage({ params }: UserPageProps) {
  const { id } = await params;
  const user = await fetchUser(id);

  return (
    <div className="kb-view">
      <UserPageClient user={user} />
    </div>
  );
}
