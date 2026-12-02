// npm run backup — writes a consistent copy of data/jhq.db to data/backups/.
import { openDb } from "./db.ts";
import { backup } from "./export.ts";

const db = openDb();
console.log(`Backup written: ${backup(db)}`);
db.close();
