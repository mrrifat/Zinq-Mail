import { redirect, notFound } from "next/navigation";
import { getSessionUser, isAdminRole, type SessionUser } from "./auth";
import { getDb } from "./db";
import { isPlatformUser } from "./superadmin-auth";

/** Server-side guard for organisation admin pages: signed out goes to sign-in, members go home. */
export async function requireOrgAdminPage(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdminRole(user.role)) redirect("/");
  return user;
}

/**
 * Server-side guard for the platform console. Anyone who isn't platform staff
 * gets a plain 404, so the page doesn't reveal that it exists.
 */
export async function requirePlatformPage(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) notFound();
  if (!isPlatformUser(getDb(), user)) notFound();
  return user;
}
