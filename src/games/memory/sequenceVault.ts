import type { GameResult } from "./types";
const dayMs = 86400000;
const name = "vyva.sequence.sealed.v2";
type Packet = { version?: string; id: string; day: number; until: number; iv: Uint8Array; body: ArrayBuffer };
type Marker = { id: string; cleared: true };
type RecordValue = Packet | Marker;
type Keys = {
  owner: string;
  day: number;
  version: string;
  issuedAt: number;
  writeUntil: number;
  writer: CryptoKey;
  readers: Map<string, CryptoKey[]>;
};
type Wire = { version: string; keys: string[] };
export async function importReserveKeys(owner: string, value: unknown): Promise<Keys> {
  const data = value as Wire & {
    owner: string;
    day: number;
    issuedAt: number;
    writeUntil: number;
    readers: Wire[];
  };
  if (
    !owner ||
    data?.owner !== owner ||
    !Number.isSafeInteger(data.issuedAt) ||
    !Number.isSafeInteger(data.writeUntil) ||
    data.day !== Math.floor(data.issuedAt / dayMs) ||
    data.writeUntil <= data.issuedAt ||
    data.writeUntil > Math.min(data.issuedAt + 300000, (data.day + 1) * dayMs) ||
    !Array.isArray(data.readers) ||
    data.readers.length > 4
  )
    throw Error("Invalid key response");
  const readers = new Map<string, CryptoKey[]>();
  async function load(raw: string, usage: KeyUsage) {
    const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) throw Error("Invalid key");
    try {
      return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [usage]);
    } finally {
      bytes.fill(0);
    }
  }
  for (const entry of [data, ...data.readers]) {
    if (
      typeof entry?.version !== "string" ||
      !/^[a-z0-9_-]{1,32}$/i.test(entry.version) ||
      readers.has(entry.version) ||
      !Array.isArray(entry.keys) ||
      entry.keys.length !== 2
    )
      throw Error("Invalid key response");
    readers.set(entry.version, await Promise.all(entry.keys.map((raw) => load(raw, "decrypt"))));
  }
  return {
    owner,
    day: data.day,
    version: data.version,
    issuedAt: data.issuedAt,
    writeUntil: data.writeUntil,
    writer: await load(data.keys[0], "encrypt"),
    readers,
  };
}

function access<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      reject(Error("Storage blocked"));
    }, 1800);
    open.onupgradeneeded = () => open.result.createObjectStore("pending", { keyPath: "id" });
    open.onerror = () => {
      clearTimeout(timer);
      reject(open.error);
    };
    open.onsuccess = () => {
      clearTimeout(timer);
      const db = open.result;
      try {
        if (timedOut) return;
        const tx = db.transaction("pending", mode);
        tx.onabort = () => reject(tx.error);
        const request = run(tx.objectStore("pending"));
        tx.oncomplete = () => resolve(request.result);
      } catch (e) {
        reject(e);
      } finally {
        db.close();
      }
    };
  });
}
const read = (id: string) => access<RecordValue | undefined>("readonly", (s) => s.get(id));
const erase = async (id: string) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      // Commit redaction separately so a failed delete cannot restore ciphertext.
      await access("readwrite", (s) => s.put({ id, cleared: true })).catch(() => {}); // Deletion may still work at quota.
      await access("readwrite", (s) => s.delete(id));
      if ((await read(id)) === undefined) return;
    } catch {
      /* Retry, then report unresolved cleanup. */
    }
  }
  throw Error("Sequence cleanup not verified");
};
const aad = (p: Pick<Packet, "id" | "day" | "until" | "version">) =>
  new TextEncoder().encode(
    JSON.stringify(
      p.version === undefined ? [name, p.id, p.day, p.until] : [name, p.id, p.day, p.until, p.version],
    ),
  );

export function sequenceVault(owner: string, warn: (pending: boolean) => void) {
  const handles = new Map<string, Set<string>>();
  const cleanup = new Set<string>();
  const due = new Map<string, number>();
  let keys: Keys | undefined;
  let clockFloor = 0;
  function now() {
    clockFloor = Math.max(clockFloor, Date.now());
    return clockFloor;
  }
  function canWrite() {
    return !!keys && now() < keys.writeUntil && Math.floor(now() / dayMs) === keys.day;
  }

  function bind(receipt: string, id: string) {
    const ids = handles.get(receipt) ?? new Set<string>();
    ids.add(id);
    handles.set(receipt, ids);
  }
  async function remove(id: string) {
    cleanup.add(id);
    try {
      await erase(id);
      cleanup.delete(id);
    } catch {
      /* retained for next sweep */
    }
    warn(cleanup.size > 0);
  }
  async function sweep() {
    const all = await access<RecordValue[]>("readonly", (s) => s.getAll());
    const live: Packet[] = [];
    for (const p of all) {
      if ("cleared" in p || cleanup.has(p.id) || !Number.isSafeInteger(p.until) || p.until <= now())
        await remove(p.id);
      else live.push(p);
    }
    for (const id of [...cleanup]) if (!all.some((p) => p.id === id)) cleanup.delete(id);
    warn(cleanup.size > 0);
    return live;
  }
  return {
    setKeys(k: Keys) {
      if (k.owner !== owner) throw Error("Wrong player");
      clockFloor = Math.max(clockFloor, k.issuedAt);
      if (k.writeUntil <= now()) throw Error("Expired lease");
      keys = k;
    },
    canWrite,
    track(id: string) {
      if (!due.has(id)) due.set(id, now() + dayMs);
      return due.get(id)!;
    },
    deadline(id: string) {
      return due.get(id);
    },
    expired(id: string) {
      return (due.get(id) ?? Infinity) <= now();
    },
    stop() {
      keys = undefined;
    },
    sweep,
    async save(row: GameResult) {
      const k = keys;
      if (
        !k ||
        row.userId !== owner ||
        !row.clientResultId ||
        row.gameType !== "sequence_memory" ||
        !canWrite()
      )
        throw Error("No current player key");
      const {
        userId,
        clientResultId,
        gameType,
        cognitiveDomain,
        variantId,
        level,
        score,
        accuracy,
        mistakes,
        durationSeconds,
        completedAt,
        language,
      } = row;
      const { sequenceVersion, steps, correctCount, pattern, reverse } = row.metadata ?? {};
      const json = JSON.stringify({
        userId,
        clientResultId,
        gameType,
        cognitiveDomain,
        variantId,
        level,
        score,
        accuracy,
        mistakes,
        durationSeconds,
        completedAt,
        language,
        metadata: { sequenceVersion, steps, correctCount, pattern, reverse },
      });
      const encoded = new TextEncoder().encode(json);
      if (encoded.length > 1024) throw Error("Receipt too large");
      const padded = new Uint8Array(1024).fill(32);
      padded.set(encoded);
      const until = due.get(clientResultId) ?? now() + dayMs;
      if (until <= now()) throw Error("Expired receipt");
      const header = { id: crypto.randomUUID(), day: k.day, until, version: k.version };
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad(header) },
        k.writer,
        padded,
      );
      if (keys !== k || !canWrite() || until <= now()) throw Error("Stale write");
      await access("readwrite", (s) => s.add({ ...header, iv, body }));
      due.set(clientResultId, Math.min(due.get(clientResultId) ?? Infinity, header.until));
      bind(clientResultId, header.id);
    },
    async restore() {
      const live = await sweep();
      const k = keys;
      const rows: GameResult[] = [];
      if (!k) return rows;
      for (const p of live) {
        const key = k.readers.get(p.version === undefined ? "v1" : p.version)?.[k.day - p.day];
        if (!key) continue;
        try {
          const bytes = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: new Uint8Array(p.iv), additionalData: aad(p) },
            key,
            p.body,
          );
          const row = JSON.parse(new TextDecoder().decode(bytes));
          if (
            k !== keys ||
            row.userId !== owner ||
            row.gameType !== "sequence_memory" ||
            !row.clientResultId ||
            p.until <= now()
          )
            continue;
          due.set(row.clientResultId, Math.min(p.until, due.get(row.clientResultId) ?? Infinity));
          bind(row.clientResultId, p.id);
          rows.push(row);
        } catch {
          /* Another owner's packet or invalid data. Never submit it. */
        }
      }
      return rows;
    },
    async expire(receipt: string) {
      due.set(receipt, 0);
      const ids = handles.get(receipt);
      handles.delete(receipt);
      if (ids) for (const id of ids) await remove(id);
    },
    async acknowledge(receipt: string) {
      const ids = handles.get(receipt);
      handles.delete(receipt);
      due.delete(receipt);
      if (ids) for (const id of ids) await remove(id);
    },
  };
}
