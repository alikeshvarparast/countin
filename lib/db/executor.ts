import { db } from "./index";

/** Query surface shared by `db` and a synchronous better-sqlite3 transaction. */
export type DbExecutor = Pick<typeof db, "select" | "insert" | "update" | "delete">;
