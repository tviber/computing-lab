/**
 * Frame map for the restaurant diorama. The generated 512px transparent
 * sheets are intentionally kept as small individual frames: swapping a
 * frame is cheap, every state uses the same anchor, and a future
 * high-resolution pass only needs to replace files here.
 */

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/lunch-shift/diorama`;

export type DioramaRole = "clerk" | "chef" | "runner" | "customer" | "wok";

export const DIORAMA_STILLS = {
  room: `${ASSET_BASE}/room-base.webp`,
  stove: `${ASSET_BASE}/stove-module.webp`,
  customerUpset: `${ASSET_BASE}/customer-upset.webp`,
  chefBurst: `${ASSET_BASE}/chef-burst.webp`,
  flameBurst: `${ASSET_BASE}/flame-burst.webp`,
  plateBurst: `${ASSET_BASE}/plate-burst.webp`,
} as const;

function framesFor(role: DioramaRole): readonly string[] {
  return [1, 2, 3, 4].map((frame) => `${ASSET_BASE}/frames/${role}-${frame}.webp`);
}

export const DIORAMA_FRAMES: Record<DioramaRole, readonly string[]> = {
  clerk: framesFor("clerk"),
  chef: framesFor("chef"),
  runner: framesFor("runner"),
  customer: framesFor("customer"),
  wok: [1, 2, 3, 4].map((frame) => `${ASSET_BASE}/frames/effect-${frame}.webp`),
};

export type ActorMotion =
  | "idle"
  | "working"
  | "confirming"
  | "cooking"
  | "burst"
  | "rework"
  | "running"
  | "waiting"
  | "worried"
  | "happy"
  | "upset";

/**
 * Deterministic frame timeline. All timers in the stage come from the
 * domain tick, so pausing the simulation also freezes every actor.
 */
export function actorFrame(
  role: DioramaRole,
  motion: ActorMotion,
  tick: number,
  reducedMotion = false,
): number {
  if (reducedMotion) {
    if (motion === "confirming" || motion === "upset") return 3;
    if (motion === "cooking" || motion === "burst" || motion === "rework") return 2;
    return 0;
  }
  const cursor = Math.floor(tick / 4);
  if (motion === "working") return [1, 2, 1, 3][cursor % 4]!;
  if (motion === "confirming") return 3;
  if (motion === "cooking") return [1, 2, 3, 2][cursor % 4]!;
  if (motion === "burst") return cursor % 2 === 0 ? 3 : 2;
  if (motion === "rework") return [2, 1, 2, 3][cursor % 4]!;
  if (motion === "running") return cursor % 4;
  if (motion === "waiting") return cursor % 8 < 6 ? 0 : 1;
  if (motion === "worried") return [2, 3, 2, 1][cursor % 4]!;
  if (motion === "happy") return cursor % 2 === 0 ? 3 : 2;
  if (motion === "upset") return cursor % 2 === 0 ? 3 : 2;
  return 0;
}
