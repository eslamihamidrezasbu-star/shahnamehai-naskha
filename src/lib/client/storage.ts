import { cloudCode, isStatic, libraryKey } from "./api";
import { fingerprint } from "./backup";
import { deviceSeed } from "./profile";

export const remoteLibrary = () => !!(isStatic ? cloudCode() : libraryKey()) && !!globalThis.crypto?.subtle;
export const owner = () => remoteLibrary() ? cloudCode() ?? libraryKey() : "browser";
export const libraryScope = () => (isStatic ? "site/" : "server/") + owner();

// Keep library credentials out of keys and separate backup dates by library.
export async function deviceScope(scope: string) {
  return scope.slice(0, scope.indexOf("/") + 1) + await deviceSeed(scope);
}

export async function storageId() {
  if (!remoteLibrary()) return "browser";
  return fingerprint(new TextEncoder().encode("bookworm-storage/" + await deviceScope(libraryScope())));
}

export function formatBytes(value: number, language: string) {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"];
  const i = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(1, value)) / 3));
  return new Intl.NumberFormat(language, { style: "unit", unit: units[i], maximumFractionDigits: 1 })
    .format(value / 1000 ** i);
}
