// Keep per-instance session connections conservative on Vercel. Supavisor's
// session pool holds a server connection for each connected client.
export function databasePoolOptions(databaseUrl: string, isVercel: boolean): {
  max?: number;
  idleTimeoutMillis?: number;
} {
  if (!isVercel) return {};
  try {
    const url = new URL(databaseUrl);
    const isSessionPooler = (url.protocol === "postgres:" || url.protocol === "postgresql:")
      && url.hostname.endsWith(".pooler.supabase.com")
      && (url.port === "5432" || url.port === "");
    if (isSessionPooler) return { max: 2, idleTimeoutMillis: 5_000 };
  } catch {
    // Preserve the driver's existing behavior for unrecognized connection strings.
  }
  return {};
}
