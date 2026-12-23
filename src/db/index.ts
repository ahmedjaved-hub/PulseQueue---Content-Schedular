import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { getServerEnv } from "@/lib/env";

declare global {
  // eslint-disable-next-line no-var
  var __schedularSqlClient: postgres.Sql | undefined;
}

function createSqlClient(): postgres.Sql {
  const { DATABASE_URL } = getServerEnv();
  return postgres(DATABASE_URL, {
    // CRITICAL for Supabase Supavisor Transaction Mode Pooler (:6543):
    // prepared statements crash across pooled connections if enabled.
    prepare: false,
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
}

export function getDb(): PostgresJsDatabase<typeof schema> {
  const client = globalThis.__schedularSqlClient ?? createSqlClient();
  if (process.env.NODE_ENV !== "production") {
    globalThis.__schedularSqlClient = client;
  }
  return drizzle(client, { schema });
}

export { schema };
