// Markdown vault and restore CLI.
//   node scripts/vault.ts export [dir]        write the vault (default data/vault or JHQ_VAULT_DIR)
//   node scripts/vault.ts sync [dir]          bring "## Notes" edits into the app, then re-export
//   node scripts/vault.ts restore <backup.db> replace data/jhq.db with a backup (stop the server first)
import { openDb, DB_PATH } from "../server/db.ts";
import { exportVault, restoreBackup, syncVault, VAULT_DIR } from "../server/vault.ts";

const [cmd, arg] = process.argv.slice(2);

function usage(): never {
  console.log(`Usage:
  node scripts/vault.ts export [dir]
  node scripts/vault.ts sync [dir]
  node scripts/vault.ts restore <backup.db>`);
  process.exit(cmd ? 1 : 0);
}

function printExport(r: ReturnType<typeof exportVault>) {
  console.log(`Vault: ${r.dir}`);
  console.log(`  ${r.written} written, ${r.unchanged} unchanged, ${r.removed} removed`);
  console.log(`  ${Object.entries(r.counts).map(([k, v]) => `${k}: ${v}`).join(", ")}`);
  for (const s of r.skipped) console.log(`  kept ${s.file}: ${s.reason}`);
}

try {
  if (cmd === "export") {
    const db = openDb();
    try { printExport(exportVault(db, arg ?? VAULT_DIR)); } finally { db.close(); }
  } else if (cmd === "sync") {
    const db = openDb();
    try {
      const r = syncVault(db, arg ?? VAULT_DIR);
      const i = r.imported;
      console.log(`Notes: ${i.updated.length} updated from the vault, ${i.conflicts.length} conflicts, ${i.skipped.length} skipped (${i.checked} edited notes checked)`);
      for (const u of i.updated) console.log(`  updated ${u.kind} ${u.ref} from ${u.file}`);
      for (const c of i.conflicts) console.log(`  CONFLICT ${c.kind} ${c.ref}: the app's note was kept; your file's version is in ${c.conflictFile}`);
      for (const s of i.skipped) console.log(`  skipped ${s.file}: ${s.reason}`);
      printExport(r.exported);
    } finally { db.close(); }
  } else if (cmd === "restore") {
    if (!arg) usage();
    const r = restoreBackup(arg, DB_PATH);
    console.log(`Restored ${DB_PATH} from ${r.restoredFrom} (${r.items} items, ${r.reviews} reviews).`);
    if (r.savedAs) console.log(`The previous database was saved as ${r.savedAs}`);
    console.log("Start the server again, then run `node scripts/vault.ts export` to refresh the vault.");
  } else usage();
} catch (e) {
  console.error(`Error: ${(e as Error).message}`);
  process.exit(1);
}
