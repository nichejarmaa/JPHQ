// Messages between the phone app's page (src/mobile/bridge.ts) and its engine worker (worker.ts).

export interface ReferenceInfo { builtAt: string; schemaVersion: number }

export type ToEngine =
  | { type: "init" }
  | { type: "request"; id: number; method: string; url: string; headers: [string, string][]; body: ArrayBuffer | null }
  // Reference data arrives as raw (already decompressed) chunks of an SQLite file.
  | { type: "import-begin"; builtAt: string }
  | { type: "import-chunk"; chunk: Uint8Array }
  | { type: "import-end" }
  | { type: "import-abort" };

export type FromEngine =
  | { type: "ready"; reference: ReferenceInfo | null }
  | { type: "response"; id: number; status: number; headers: [string, string][]; body: ArrayBuffer | null }
  | { type: "imported"; reference: ReferenceInfo; applied: boolean }
  | { type: "error"; message: string; during: "init" | "import" };
