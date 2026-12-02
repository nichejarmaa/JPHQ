// The particles the drill blanks (shared with the client, so no server imports here).
export const PARTICLES = ["は", "が", "を", "に", "で", "へ", "と", "も", "の", "から", "まで", "より", "や", "か"] as const;
export type Particle = (typeof PARTICLES)[number];
export const isParticle = (s: string): s is Particle => (PARTICLES as readonly string[]).includes(s);
