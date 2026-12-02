// What the desktop app needs from the server, bundled into one file (scripts/build-desktop.mjs).
// The host sets JHQ_DATA_DIR before importing this: db.ts reads it at import time.
export { startServer, type RunningServer } from "../server/main.ts";
export { currentSession } from "../server/study.ts";
export { REFERENCE_SCHEMA_VERSION } from "../server/core/db.ts";
