import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const utf8 = new TextEncoder();
// The namespace belongs to one library and survives credential rotation.
export function bookId(namespace: string, fingerprint: string) {
  if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw Error("Invalid book id");
  if (!namespace) return fingerprint; // Existing libraries until their first upgrade.
  return bytesToHex(hmac(sha256, utf8.encode(namespace), utf8.encode("bookworm/v2/" + fingerprint)));
}
