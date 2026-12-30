import { cloudCode, isStatic, libraryKey, setCloudCode, setLibraryKey } from "./api";
import { syncClosedBooks } from "./journal";
import { migrateLibrary } from "./migration";
import { keepProfile, pendingErase, pendingRotation } from "./profile";
import { generateKey, rotateKey, validateKey } from "./remote";
import { libraryScope, remoteLibrary } from "./storage";

import { loadVault, remember, authorized } from "./privacy";
const active = () => isStatic ? cloudCode() : libraryKey();

export async function rotationStatus(code: string) {
  if (!authorized() || code !== active() || !remoteLibrary()) return;
  if (await (await pendingErase(libraryScope())).get()) return;
  const pending = await pendingRotation(libraryScope());
  if (await pending.get()) return "pending";
  if (!navigator.onLine) return;
  if (isStatic) {
    const cloud = await loadVault();
    if (await cloud.isRetired(code)) return "retired";
  } else {
    if (process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true") return;
    const result = await fetch("/api/sync-key", { redirect: "error", mode: "same-origin", cache: "no-store", headers: { "x-library-key": code } });
    if (result.status === 410) return "retired";
  }
}
function check(previous: string) {
  if (!navigator.onLine) throw new Error("Для этого действия нужен интернет.");
  if (!authorized() || !remoteLibrary()) throw new Error("Для смены кода откройте приложение по HTTPS или на localhost.");
  if (previous !== active()) throw new Error("Библиотека изменилась. Обновите страницу.");
}

export async function rotateSyncCode(previous: string, progress: (done: number, total: number) => void) {
  check(previous);
  const scope = libraryScope();
  const run = async () => {
    check(previous);
    if (await (await pendingErase(scope)).get()) throw Error("Deletion pending");
    const pending = await pendingRotation(scope);
    const saved = await pending.get();
    const cloud = isStatic ? await loadVault() : null;
    const next = saved ?? (cloud ? cloud.newCode() : generateKey(previous));
    if (!saved) {
      // Journal data keeps its device key and can also replay after a lost reply.
      await syncClosedBooks();
      await pending.set(next);
    }
    // Verify local storage can retain the binding before retiring any credentials.
    await keepProfile(scope, next);
    check(previous);
    if (cloud) {
      await cloud.rotateVault(previous, next, progress, async () => {
        await migrateLibrary("legacy", () => {});
      });
    } else await rotateKey(previous, next);
    if (active() !== previous) throw new Error("Библиотека изменилась. Обновите страницу.");
    if (isStatic) setCloudCode(next);
    else setLibraryKey(next);
    pending.clear();
    void syncClosedBooks(true).catch(() => {});
    return next;
  };
  return navigator.locks ? navigator.locks.request("bookworm.rotate", run) : run();
}

// Reuse this device's books only after the service confirms a direct replacement.
// Connecting an unrelated library must always select its own isolated profile.
export async function connectServerKey(next: string, tab = false) {
  const previous = libraryKey();
  if (!crypto.subtle || !navigator.onLine) throw Error("HTTPS required");
  const { replaces } = await validateKey(next, authorized() ? previous : "");
  if (previous && previous !== active()) throw Error("Changed");
  if (previous && replaces) await keepProfile(libraryScope(), next);
  if (previous && previous !== active()) throw Error("Changed");
  remember(next, tab);
}

export async function connectCloudKey(next: string) {
  const previous = cloudCode();
  const cloud = await loadVault();
  await cloud.connectVault(next);
  if (authorized() && previous && previous !== next && await cloud.replacesVault(previous, next)) {
    check(previous);
    await keepProfile(libraryScope(), next);
    check(previous);
  }
}
