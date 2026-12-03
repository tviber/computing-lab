# Lunch Shift Diorama Assets

The restaurant stage uses the generated transparent 512×512 frames under
`public/assets/lunch-shift/diorama/frames/`. `ui/dioramaFrames.ts` is the
single asset map and `ui/RushDiorama.tsx` is the only frame consumer, so a
future high-resolution pass can replace files without touching game rules.

## Frame Map

| Actor         | State      | Frames                                                 | Extra layer                          |
| ------------- | ---------- | ------------------------------------------------------ | ------------------------------------ |
| 前台 clerk    | idle       | `clerk-1`                                              | —                                    |
| 前台 clerk    | 记单       | `clerk-2`, `clerk-3`, `clerk-1`, `clerk-4` loop        | “请再说一遍” bubble while confirming |
| 厨房 chef     | idle       | `chef-1`                                               | —                                    |
| 厨房 chef     | 翻炒       | `chef-2`, `chef-3`, `chef-4`, `chef-3` loop            | fire glow                            |
| 厨房 chef     | 猛火赶工   | `chef-2` / `chef-4` burst                              | `chef-burst.webp` flash              |
| 厨房 chef     | 错单返工   | `chef-3`, `chef-2`, `chef-3`, `chef-4` loop            | 汗滴 + 黑烟 overlay                  |
| 跑堂 runner   | idle       | `runner-1`                                             | —                                    |
| 跑堂 runner   | 端盘小跑   | `runner-1..4` loop                                     | dotted path + `plate-burst.webp`     |
| 顾客 customer | 进店/等待  | `customer-1`, `customer-2`                             | —                                    |
| 顾客 customer | 焦急看表   | `customer-3`, `customer-4`, `customer-2`, `customer-1` | “还要多久？” bubble                  |
| 顾客 customer | 吃到菜开心 | `customer-4` / `customer-3`                            | “好吃！” + star overlay              |
| 顾客 customer | 超时离席   | `customer-3`                                           | `customer-upset.webp`                |
| 灶台/餐具     | 空闲       | `stove-module.webp`                                    | —                                    |
| 灶台/餐具     | 烹煮       | `effect-1..4` loop                                     | flame burst + steam                  |
| 灶台/餐具     | 出锅摆盘   | `stove-module.webp`                                    | gold glow + steam                    |
| 灶台/餐具     | 错单       | `effect-1..4` loop                                     | red glow + black smoke               |

All animation indices are derived from the domain `state.tick`; pausing the
simulation pauses every asset. `prefers-reduced-motion` freezes the frame
cycle and removes non-essential CSS motion.

## Stage Zones

The stage is split into three non-overlapping horizontal zones so the runner
can never be mistaken for a front-desk clerk standing on stove B:

- Kitchen: stoves sit at `left: 35%`, `top: 40%`, `width: 32%`; the chef is
  drawn behind the stoves at `left: 42%`, `bottom: 44%`.
- Pass: the pass target is at `left: 55%`, `bottom: 12%`, `width: 16%`; the
  runner idles just to its right at `left: 71%`, `bottom: 14%`.
- Dining: the customer starts at `left: 85%`, `bottom: 31%`; the runner only
  travels right/up from the pass toward this table while delivering.

Zone labels at the bottom of the stage name the three areas. They are
decorative (`aria-hidden`) and hidden when the stage is narrower than 680px.
When replacing the room image or actor frames, keep these anchors aligned
with the visible counter, stove, pass, and table positions.

## Replacement Contract

- Keep the transparent square canvas and a common foot anchor for every
  actor frame. Current placement assumes the character's feet sit near the
  lower 8% of the image.
- Keep the same filename pattern: `<role>-<frame>.webp`.
- Keep the semantic order: frame 1 is idle, frames 2–4 are the motion loop.
- Provide at least 4 frames per actor and 4 wok/steam frames. More frames can
  be added, but the mapping table in `dioramaFrames.ts` must be updated.
- The room, stove, flame, plate, burst, and upset stills remain separate
  layers so effects can be reused by multiple actors.

The pressure frames for `customer-furious` and `wok-overheat` were edited as
whole 2×2 transparent sheets with GPT Image 2.6 Flare in Magpie. The customer
poses contain only the person and share the normal foot baseline. The wok
cels align the rim, handle, and burner base with `effect-1..4`. The
`runner-sprint` cels use the existing artwork with detached edge pixels
removed and a shared foot baseline. The repository stores only the final
512×512 transparent WebP frames.
