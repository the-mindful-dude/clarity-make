import { readFile } from "node:fs/promises";
import { join } from "node:path";

const migrationDirectory = join(
  process.cwd(),
  "packages",
  "db",
  "src",
  "migrations"
);
const metadataDirectory = join(migrationDirectory, "meta");

function fail(message) {
  console.error(`Database migration check failed: ${message}`);
  process.exitCode = 1;
}

const journalPath = join(metadataDirectory, "_journal.json");
let journal;
try {
  journal = JSON.parse(await readFile(journalPath, "utf8"));
} catch (error) {
  fail(`could not read migration journal (${String(error)})`);
  process.exit();
}

if (journal.dialect !== "postgresql" || !Array.isArray(journal.entries)) {
  fail("expected a PostgreSQL journal with an entries array");
  process.exit();
}

let previousSnapshotId = "00000000-0000-0000-0000-000000000000";
const seenSnapshotIds = new Set();

for (let index = 0; index < journal.entries.length; index += 1) {
  const entry = journal.entries[index];
  const expectedPrefix = String(index).padStart(4, "0");

  if (entry.idx !== index) {
    fail(`journal entry ${entry.tag} has idx ${entry.idx}; expected ${index}`);
    continue;
  }

  if (typeof entry.tag !== "string" || !entry.tag.startsWith(`${expectedPrefix}_`)) {
    fail(`journal entry ${index} has an invalid migration tag: ${String(entry.tag)}`);
    continue;
  }

  const sqlPath = join(migrationDirectory, `${entry.tag}.sql`);
  const snapshotPath = join(metadataDirectory, `${expectedPrefix}_snapshot.json`);

  try {
    const sql = await readFile(sqlPath, "utf8");
    if (sql.trim().length === 0) fail(`migration SQL is empty: ${entry.tag}`);
  } catch {
    fail(`missing migration SQL: ${entry.tag}.sql`);
  }

  try {
    const snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
    if (snapshot.dialect !== "postgresql") {
      fail(`${expectedPrefix}_snapshot.json is not a PostgreSQL snapshot`);
    }
    if (snapshot.prevId !== previousSnapshotId) {
      fail(
        `${expectedPrefix}_snapshot.json prevId ${String(snapshot.prevId)} ` +
        `does not match previous snapshot id ${previousSnapshotId}`
      );
    }
    if (typeof snapshot.id !== "string" || seenSnapshotIds.has(snapshot.id)) {
      fail(`${expectedPrefix}_snapshot.json has a missing or duplicate id`);
    } else {
      seenSnapshotIds.add(snapshot.id);
    }
    previousSnapshotId = snapshot.id;
  } catch (error) {
    fail(`missing or invalid snapshot ${expectedPrefix}_snapshot.json (${String(error)})`);
  }
}

if (process.exitCode !== 1) {
  console.log(`Database migration history valid: ${journal.entries.length} migrations.`);
}
