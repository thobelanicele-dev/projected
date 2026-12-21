/** True when a database address points at this same computer. */
export function isLocalDatabase(url: string | undefined): boolean {
  return /@(localhost|127\.0\.0\.1)(:|\/)/.test(url ?? "");
}
