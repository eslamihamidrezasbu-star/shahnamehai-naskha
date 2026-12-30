export async function loadVault() {
  if (process.env.NEXT_PUBLIC_BOOKWORM_PROJECT && process.env.NEXT_PUBLIC_BOOKWORM_PRIVATE !== "true") return import("./vault");
  throw Error("Firebase disabled");
}
export const privateEdition = process.env.NEXT_PUBLIC_BOOKWORM_PRIVATE === "true";
export const site = process.env.NEXT_PUBLIC_BOOKWORM_STATIC === "true";
export const project = process.env.NEXT_PUBLIC_BOOKWORM_PROJECT || "";
export const cloudEnabled = site && !privateEdition && !!project;
export const canSync = !privateEdition && (!site || cloudEnabled);
export const credential = site ? "bookworm.cloud.v1" : "folio.key";
export const approval = "bookworm.sync.permission." + (site ? "site" : "server");
const destination = site ? project : "server-v1";
export const pauseKey = approval + ".paused";
export function pauseSync() {
  sessionStorage.removeItem(approval);
  localStorage.removeItem(approval);
  // Invalidate tab-only grants too, including tabs suspended during the event.
  localStorage.setItem(pauseKey, crypto.randomUUID());
  window.dispatchEvent(new Event("bookworm:pause"));
}
const temporary = credential + ".tab";
export function savedCode() {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(temporary) || (privateEdition ? "" : localStorage.getItem(credential) || "");
}
export function sessionOnly() {
  return !!sessionStorage.getItem(temporary);
}
export function authorized() {
  if (!canSync || !savedCode() || !globalThis.crypto?.subtle) return false;
  const store = sessionOnly() ? sessionStorage : localStorage;
  return store.getItem(approval) === destination &&
    (store === localStorage || store.getItem(pauseKey) === localStorage.getItem(pauseKey));
}
export function remember(code: string, tab = sessionOnly()) {
  if (!canSync || !crypto.subtle) throw new Error("HTTPS required");
  const store = tab ? sessionStorage : localStorage;
  store.removeItem(approval);
  store.setItem(tab ? temporary : credential, code);
  if (tab) {
    const epoch = localStorage.getItem(pauseKey);
    if (epoch) sessionStorage.setItem(pauseKey, epoch);
    else sessionStorage.removeItem(pauseKey);
  }
  store.setItem(approval, destination);
  if (tab) {
    localStorage.removeItem(approval);
    localStorage.removeItem(credential);
  } else {
    sessionStorage.removeItem(temporary);
    sessionStorage.removeItem(approval);
  }
}
export function unlockLocal(raw: string) {
  const code = raw.replace(/[\s-]/g, "");
  if (!(site ? /^[a-f0-9]{64}$/i : /^(?:[a-z0-9]{16}){1,2}$/i).test(code)) return false;
  sessionStorage.removeItem(approval);
  sessionStorage.setItem(temporary, site ? code.toLowerCase() : code.toUpperCase());
  location.reload();
  return true;
}
export function disconnect() {
  const tab = sessionOnly();
  sessionStorage.removeItem(temporary);
  sessionStorage.removeItem(approval);
  if (tab) return location.replace((process.env.NEXT_PUBLIC_BOOKWORM_PATH || "") + "/");
  // Pause other tabs before removing the credential.
  localStorage.removeItem(approval);
  localStorage.removeItem(credential);
  location.replace((process.env.NEXT_PUBLIC_BOOKWORM_PATH || "") + "/");
}
