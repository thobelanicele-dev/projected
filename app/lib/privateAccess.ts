import { isComped } from "@/app/lib/compedAccess";

// While the live site is closed, only people on the PREMIUM_ACCESS_EMAILS list
// can log in and use the app. An empty list lets nobody in.

/** Closed everywhere except while developing on this computer. */
export function siteIsClosed(): boolean {
  return process.env.NODE_ENV !== "development";
}

export function mayEnter(user: { email: string; emailVerified: boolean } | null): boolean {
  if (!siteIsClosed()) return true;
  return user !== null && isComped(user);
}
