import { resolve } from "node:path";
const basePath = process.env.BOOKWORM_BASE_PATH ?? "/bookworm";

const privateEdition = process.env.BOOKWORM_PRIVATE === "true";
const firebase = privateEdition ? null : process.env.BOOKWORM_FIREBASE_CONFIG
  ? JSON.parse(process.env.BOOKWORM_FIREBASE_CONFIG) : null;
if (firebase && (!firebase.projectId || !firebase.appId || !firebase.apiKey ||
    Object.keys(firebase).some(k => !["projectId","appId","apiKey","authDomain","storageBucket","messagingSenderId","projectNumber","version"].includes(k)))) {
  throw Error("Supply only the public Firebase web app configuration");
}
const config = {
  output: "export",
  trailingSlash: true,
  basePath,
  turbopack: { root: resolve(import.meta.dirname, "..") },
  env: {
    NEXT_PUBLIC_BOOKWORM_PRIVATE: String(privateEdition),
    NEXT_PUBLIC_BOOKWORM_PROJECT: firebase?.projectId || "",
    NEXT_PUBLIC_BOOKWORM_FIREBASE: JSON.stringify(firebase),
    NEXT_PUBLIC_BOOKWORM_CHECKS: privateEdition || process.env.BOOKWORM_UPDATE_CHECKS === "off" ? "off" : "on",
    NEXT_PUBLIC_BOOKWORM_COMMIT: process.env.GITHUB_SHA?.slice(0, 8) ?? "",
    NEXT_PUBLIC_BOOKWORM_STATIC: "true", NEXT_PUBLIC_BOOKWORM_PATH: basePath,
  },
};

export default config;
