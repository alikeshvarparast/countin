import { loadEnvConfig } from "@next/env";

export function loadScriptEnv() {
  loadEnvConfig(process.cwd());
}
