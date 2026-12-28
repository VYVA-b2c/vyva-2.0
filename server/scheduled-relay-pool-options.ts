// Optional, explicitly scoped transaction-mode pool for the scheduled Brain Coach relay.
// Fail closed if configured incorrectly; never silently retry a failed operation on the session pool.
export function scheduledRelayPoolOptions(primary: string | undefined, candidate: string | undefined) {
  if (candidate === undefined || candidate === "") return null;
  try {
    if (!primary) throw new Error();
    const session = new URL(primary);
    const relay = new URL(candidate);
    const postgres = (url: URL) => url.protocol === "postgres:" || url.protocol === "postgresql:";
    const allowedParams = new Set(["sslmode"]);
    const primaryParams = new Set([...allowedParams, "uselibpqcompat", "pgbouncer"]);
    const only = (url: URL, allowed: Set<string>) => {
      const keys = [...url.searchParams.keys()];
      return keys.every(key => allowed.has(key)) && new Set(keys).size === keys.length;
    };
    if (!postgres(session) || !postgres(relay)
      || !session.hostname.endsWith(".pooler.supabase.com")
      || session.hostname !== relay.hostname
      || (session.port !== "" && session.port !== "5432")
      || relay.port !== "6543"
      || !session.username || session.username !== relay.username
      || !session.pathname || session.pathname === "/" || session.pathname !== relay.pathname
      || !relay.password || session.hash || relay.hash
      || !only(session, primaryParams) || !only(relay, allowedParams)
      || relay.searchParams.get("sslmode") !== "verify-full") throw new Error();
    // The new client requires certificate and hostname verification. Do not
    // weaken TLS to work around an untrusted staging certificate.
    return { connectionString: relay.toString(), max: 2, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 5_000 };
  } catch {
    // Never expose either connection string in an error or log.
    throw new Error("Invalid scheduled Brain Coach transaction pool configuration");
  }
}
