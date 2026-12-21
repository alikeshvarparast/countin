import path from "node:path";
import { APP_DB_FILE } from "../brand";

/** Resolve the SQLite file path, honoring COUNTIN_DB_PATH for isolated runs. */
export function resolveCountinDbPath() {
  if (process.env.COUNTIN_DB_PATH) return path.resolve(process.env.COUNTIN_DB_PATH);
  return path.join(process.cwd(), "data", APP_DB_FILE);
}
