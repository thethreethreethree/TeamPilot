/**
 * once_claims in memory, for route tests that run the real withAiRunClaim / claimAiRunStream (sweep 2026-12-26). The
 * primary key (scope, key) is a Set: a second claim of a held key is "taken", as the database's 23505 makes it. Mock
 * "@/lib/coach/remote/onceClaims" with `onceClaimsMemory` and "@/lib/supabase/admin" with any object.
 */
export const claimStore = { held: new Set<string>(), claimed: [] as string[], released: [] as string[] };

type Args = { scope: string; key: string; companyId: string };
export const onceClaimsMemory = {
  claimOnce: async (_admin: unknown, a: Args): Promise<"won" | "taken" | "unavailable"> => {
    claimStore.claimed.push(a.key);
    const pk = `${a.scope}\u0000${a.key}`;
    if (claimStore.held.has(pk)) return "taken";
    claimStore.held.add(pk);
    return "won";
  },
  releaseOnce: async (_admin: unknown, a: Args): Promise<void> => {
    claimStore.released.push(a.key);
    claimStore.held.delete(`${a.scope}\u0000${a.key}`);
  },
  releaseStaleOnce: async (): Promise<boolean> => false,
};

export function resetClaims(): void {
  claimStore.held.clear();
  claimStore.claimed.length = 0;
  claimStore.released.length = 0;
}
