/** Shared by Swaps and Activity. A missing roster must not imply removal. */
export function resolveMemberLabel(
  key: string,
  members: ReadonlyMap<string, string> | undefined,
  fallback = 'Former team member',
): string {
  return members?.get(key) ?? fallback;
}
