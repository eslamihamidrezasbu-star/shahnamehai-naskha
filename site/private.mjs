import { execFileSync } from "node:child_process";
execFileSync(process.execPath, [process.env.npm_execpath, "run", "build:pages"], {
  stdio: "inherit",
  env: { ...process.env, BOOKWORM_PRIVATE: "true", BOOKWORM_FIREBASE_CONFIG: "", BOOKWORM_BASE_PATH: process.env.BOOKWORM_BASE_PATH ?? "" },
});
