import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schemas/index.js";
import { createDatabaseClient } from "./server.js";

const client = createDatabaseClient();

export const db = drizzle(client, { schema });
