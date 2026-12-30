import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { isHash } from "@/lib/client/reading";
import { getDb } from "@/db";
import { books, syncKeys } from "@/db/schema";

/** Код библиотеки играет роль пароля: в базе хранится только его хеш. */
export function ownerFrom(req: Request): string | null {
  return keyDigest(req.headers.get("x-library-key"));
}

export function keyDigest(key: unknown): string | null {
  if (typeof key !== "string" || !/^(?:[A-Z0-9]{16}){1,2}$/.test(key)) return null;
  return createHash("sha256").update(key).digest("hex");
}

export async function retired(owner: string) {
  const db = await getDb();
  const [row] = await db.select().from(syncKeys).where(eq(syncKeys.owner, owner));
  return row?.successor;
}

export const revoked = () => fail(410, "Код отозван. Подключитесь с новым кодом.");

export const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export async function findBook(owner: string, id: string) {
  if (!isUuid(id) && !isHash(id)) return null;
  const db = await getDb();
  const [book] = await db
    .select()
    .from(books)
    .where(and(isHash(id) ? and(eq(books.sha256, id), eq(books.ready, 1)) : eq(books.id, id), eq(books.owner, owner)))
    .orderBy(books.chunkCount, books.createdAt).limit(1);
  return book ?? null;
}

export function publicBook(b: typeof books.$inferSelect) {
  const { owner: _owner, ready: _ready, ...rest } = b;
  void _owner;
  void _ready;
  return rest;
}

export const fail = (status: number, error: string) => Response.json({ error }, { status });
