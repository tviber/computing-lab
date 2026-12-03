/**
 * Frame map for the restaurant diorama. The generated 512px transparent
 * sheets are intentionally kept as small individual frames: swapping a
 * frame is cheap, every state uses the same anchor, and a future
 * high-resolution pass only needs to replace files here.
 */

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/lunch-shift/diorama`;
const PRESSURE_ASSET_BASE = `${ASSET_BASE}/frames`;

export type DioramaRole =
  | "clerk"
  | "chef"
  | "runner"
  | "customer"
  | "wok"
  | "chef-panic"
  | "runner-sprint"
  | "customer-furious"
  | "wok-overheat";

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
  "chef-panic": [1, 2, 3, 4].map((frame) => `${PRESSURE_ASSET_BASE}/chef-panic-${frame}.webp`),
  "runner-sprint": [1, 2, 3, 4].map(
    (frame) => `${PRESSURE_ASSET_BASE}/runner-sprint-${frame}.webp`,
  ),
  "customer-furious": [1, 2, 3, 4].map(
    (frame) => `${PRESSURE_ASSET_BASE}/customer-furious-${frame}.webp`,
  ),
  "wok-overheat": [1, 2, 3, 4].map((frame) => `${PRESSURE_ASSET_BASE}/wok-overheat-${frame}.webp`),
};

export type ActorMotion =
  | "idle"
  | "working"
  | "cooking"
  | "burst"
  | "running"
  | "waiting"
  | "worried"
  | "happy"
  | "upset"
  | "panic"
  | "sprint"
  | "furious"
  | "overheat";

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
    if (motion === "upset") return 3;
    if (motion === "cooking" || motion === "burst" || motion === "panic" || motion === "overheat")
      return 2;
    if (motion === "sprint" || motion === "furious") return 0;
    return 0;
  }
  const cursor = Math.floor(tick / 4);
  if (motion === "working") return [1, 2, 1, 3][cursor % 4]!;
  if (motion === "cooking") return [1, 2, 3, 2][cursor % 4]!;
  if (motion === "burst") return cursor % 2 === 0 ? 3 : 2;
  if (motion === "running") return cursor % 4;
  if (motion === "waiting") return cursor % 8 < 6 ? 0 : 1;
  if (motion === "worried") return [2, 3, 2, 1][cursor % 4]!;
  if (motion === "happy") return cursor % 2 === 0 ? 3 : 2;
  if (motion === "upset") return cursor % 2 === 0 ? 3 : 2;
  if (motion === "panic" || motion === "overheat") return [1, 2, 3, 2][cursor % 4]!;
  if (motion === "sprint" || motion === "furious") return [0, 1, 2, 3][cursor % 4]!;
  return 0;
}
