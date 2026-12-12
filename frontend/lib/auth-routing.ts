import type { ApiUser } from "./api-client.ts";

export function getPostLoginPath(user: Pick<ApiUser, "roles">): string {
  return user.roles.includes("librarian") || user.roles.includes("admin")
    ? "/admin/resources"
    : "/";
}
