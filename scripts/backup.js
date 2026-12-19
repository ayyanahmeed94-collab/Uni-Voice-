const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const root = path.join(__dirname, "..");
const configuredPath = process.env.DB_PATH || "univoice.db";
const sourcePath = path.isAbsolute(configuredPath)
  ? configuredPath
  : path.join(root, configuredPath);
const backupDirectory = path.resolve(root, process.env.BACKUP_DIR || "backups");

async function backupDatabase() {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Database file not found: ${sourcePath}`);
  }
  if (!fs.statSync(sourcePath).isFile()) {
    throw new Error("The configured database path is not a file.");
  }

  fs.mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = path.join(
    backupDirectory,
    `univoice-${timestamp}-${process.pid}.db`,
  );
  const database = new Database(sourcePath, { readonly: true });

  try {
    await database.backup(destination);
    console.log(`Database backup created: ${destination}`);
  } finally {
    database.close();
  }
}

backupDatabase().catch((error) => {
  console.error(`Database backup failed: ${error.message}`);
  process.exitCode = 1;
});
