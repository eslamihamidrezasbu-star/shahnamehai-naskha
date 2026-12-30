import { bookId } from "@/lib/bookId";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { annotationHistory, books, settings, syncKeys } from "@/db/schema";
import { fail, keyDigest, ownerFrom, retired, revoked } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const owner = ownerFrom(req);
  if (!owner) return fail(401, "Нет кода библиотеки");
  if (await retired(owner)) return revoked();
  const previous = keyDigest(req.headers.get("x-previous-key"));
  return Response.json({ replaces: !!previous && await retired(previous) === owner },
    { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  return rotate(req, false);
}

// A separate method fails closed on older servers that only understand DELETE.
export async function PATCH(req: Request) {
  return rotate(req, true);
}

async function rotate(req: Request, erase: boolean) {
  const owner = ownerFrom(req);
  if (!owner) return fail(401, "Нет кода библиотеки");
  const body = await req.json().catch(() => null);
  const nextCode = body?.next;
  if (erase && !(body?.kind === "history" || (body?.kind === "book" &&
    typeof body.id === "string" && /^[a-f0-9]{64}$/.test(body.id)))) return fail(400, "Invalid scope");
  const next = keyDigest(nextCode);
  const previous = req.headers.get("x-library-key")!;
  if (!next || next === owner) return fail(400, "Неверный код");
  if ((erase && nextCode.length !== 32) || (previous.length === 32 && nextCode.slice(16) !== previous.slice(16))) return fail(400, "Invalid namespace");
  // Never claim a normal replacement after erasure. Older clients would rebind stale snapshots.
  const receipt = erase ? "erase/" + next + "/" + (body.kind === "history" ? "history" : body.id) : next;
  const db = await getDb();
  return db.transaction(async tx => {
    // Both book registration and rotation serialize on this row, including empty libraries.
    await tx.insert(syncKeys).values({ owner }).onConflictDoNothing();
    const [current] = await tx.select().from(syncKeys).where(eq(syncKeys.owner, owner)).for("update");
    if (current.successor) {
      // The original response may have been lost after commit.
      if (current.successor !== receipt) return revoked();
      const [target] = await tx.select().from(syncKeys).where(eq(syncKeys.owner, next));
      return target && !target.successor ? Response.json({ rotated: true }) : revoked();
    }
    // Libraries created before this migration might not have a sync_keys row yet.
    if ((await tx.select({ id: books.id }).from(books).where(eq(books.owner, next)).limit(1)).length ||
        (await tx.select({ id: settings.owner }).from(settings).where(eq(settings.owner, next))).length ||
        !(await tx.insert(syncKeys).values({ owner: next }).onConflictDoNothing().returning()).length)
      return fail(409, "Код уже используется");
    if (erase) {
      const owned = eq(books.owner, owner);
      // Serialize against writers that already looked up the old owner.
      await tx.select({ id: books.id }).from(books).where(owned).for("update");
      if (body.kind === "history") {
        await tx.delete(annotationHistory).where(inArray(annotationHistory.bookId, tx.select({ id: books.id }).from(books).where(owned)));
      } else {
        await tx.delete(books).where(and(owned, eq(books.sha256, body.id), eq(books.chunkCount, 0)));
      }
    }
    if (previous.length === 16 && nextCode.length === 32) {
      const rows = await tx.select({ id: books.id, hash: books.sha256, chunks: books.chunkCount }).from(books).where(eq(books.owner, owner));
      for (const row of rows) {
        if (!row.chunks && row.hash) await tx.update(books).set({ sha256: bookId(nextCode.slice(16), row.hash) }).where(eq(books.id, row.id));
      }
    }
    await tx.update(books).set({ owner: next }).where(eq(books.owner, owner));
    await tx.update(settings).set({ owner: next }).where(eq(settings.owner, owner));
    await tx.update(syncKeys).set({ successor: receipt }).where(eq(syncKeys.owner, owner));
    return Response.json({ rotated: true });
  });
}

export async function DELETE(req: Request) {
  const owner = ownerFrom(req);
  if (!owner) return fail(401, "Unauthorized");
  const body = await req.json().catch(() => null);
  if (body?.kind !== "all") return fail(400, "Invalid scope");
  const db = await getDb();
  return db.transaction(async tx => {
    await tx.insert(syncKeys).values({ owner }).onConflictDoNothing();
    const [key] = await tx.select().from(syncKeys).where(eq(syncKeys.owner, owner)).for("update");
    if (key.successor === "deleted" && body.kind === "all") return Response.json({ ok: true });
    if (key.successor) return revoked();
    await tx.delete(books).where(eq(books.owner, owner));
    await tx.delete(settings).where(eq(settings.owner, owner));
    await tx.update(syncKeys).set({ successor: "deleted" }).where(eq(syncKeys.owner, owner));
    return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  });
}
