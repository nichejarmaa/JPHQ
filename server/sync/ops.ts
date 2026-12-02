// Sync ops: what one device tells the others. Portable (no Node imports): runs on the desktop and in
// the phone's Web Worker. See docs/SYNC.md.
import { z } from "zod";

// One change, identified by natural keys (never local row ids). `at` is the device clock (ms) when
// it was recorded; (at, device, seq) is the last-writer-wins stamp.
export interface Op {
  id: string;        // `${device}:${seq}`, globally unique
  device: string;
  seq: number;       // per-device, increasing
  at: number;
  type: OpType;
  data: Record<string, unknown>;
}

export const OP_TYPES = [
  "setting", "fsrs.params", "fsrs.active",
  "item.add", "item.del", "item.notes",
  "card.add", "card.status", "card.base", "card.reset", "card.reschedule", "review",
  "practice", "mined.add", "mined.words", "mined.del",
  "text.set", "text.progress", "text.del",
  "template.set", "template.del", "plan.set", "plan.del",
  "inbox.add", "inbox.handled", "inbox.del",
] as const;
export type OpType = (typeof OP_TYPES)[number];

// Applied in phases so a parent always exists before its children, whatever the clocks say;
// within a phase, in stamp order.
export const PHASE: Record<OpType, number> = {
  "setting": 1, "fsrs.params": 1, "fsrs.active": 1,
  "item.add": 2, "item.del": 2,
  "card.add": 3, "item.notes": 3, "card.status": 3, "mined.add": 3, "mined.del": 3, "text.set": 3, "text.del": 3,
  "template.set": 3, "template.del": 3, "plan.set": 3, "plan.del": 3, "inbox.add": 3, "inbox.del": 3,
  "review": 4, "card.reset": 4, "card.reschedule": 4, "card.base": 4, "mined.words": 4, "text.progress": 4,
  "inbox.handled": 4, "practice": 4,
};

// A file in the repo: ops/<deviceId>/<iso time>-<first seq>.json
export const OPS_FORMAT = "jhq-sync-ops";
export const opFileSchema = z.object({
  format: z.literal(OPS_FORMAT),
  version: z.literal(1),
  device: z.string().min(1).max(100),
  deviceName: z.string().max(100).optional(),
  ops: z.array(z.object({
    id: z.string().min(1).max(200),
    seq: z.number().int().nonnegative(),
    at: z.number().finite(),
    type: z.enum(OP_TYPES),
    data: z.record(z.string(), z.unknown()),
  })),
});
export type OpFile = z.infer<typeof opFileSchema>;

export interface Stamp { at: number; device: string; seq: number }
export function cmpStamp(a: Stamp, b: Stamp) {
  return a.at - b.at || (a.device < b.device ? -1 : a.device > b.device ? 1 : 0) || a.seq - b.seq;
}

// A card across devices: kind:ref:dimension (also the FSRS cardId, which seeds the fuzz).
export const cardKey = (kind: string, ref: string, dimension: string) => `${kind}:${ref}:${dimension}`;

// Device-local settings: never captured, sent or applied.
export const isLocalSetting = (key: string) => key.toLowerCase().startsWith("sync.");

// ---------- Transport ----------

export interface RemoteFile { path: string; sha: string }
export interface Transport {
  list(): Promise<RemoteFile[]>;               // every file under ops/
  read(file: RemoteFile): Promise<string>;
  create(path: string, content: string): Promise<void>; // create-only
}

export type SyncErrorKind = "auth" | "permission" | "notfound" | "ratelimit" | "offline" | "config" | "http";
export class SyncError extends Error {
  kind: SyncErrorKind;
  constructor(kind: SyncErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

// In-memory repo, for tests and local experiments. `offline` makes every call fail like a dead network.
export function memoryTransport(files = new Map<string, string>()) {
  const t = {
    files,
    offline: false,
    async list() {
      if (t.offline) throw new SyncError("offline", "Offline");
      return [...files.keys()].filter((p) => p.startsWith("ops/")).map((path) => ({ path, sha: path }));
    },
    async read(f: RemoteFile) {
      if (t.offline) throw new SyncError("offline", "Offline");
      const c = files.get(f.sha);
      if (c == null) throw new SyncError("notfound", `No file ${f.path}`);
      return c;
    },
    async create(path: string, content: string) {
      if (t.offline) throw new SyncError("offline", "Offline");
      if (files.has(path)) throw new SyncError("http", `${path} already exists`);
      files.set(path, content);
    },
  };
  return t;
}
