# 《极限传图》image-coding 合并 Lab — 系统设计

> 作者：高见远（Architect）· 状态：已归档 · 范围：历史设计文档，不含实现承诺
> 目标：把 `image-sampling`（空间采样）与 `color-quantization`（颜色量化）合并为一个新 Lab `image-coding`，
> 5 关全部围绕「把一张边境证件压进极小流量发到接收端」这一件事，交互核心是「亲手破坏 / 亲手重建」。
> 完全取消 Python 代码题与说教卡片（不引入 Pyodide）。

---

## 0. 决策记录（Design Decisions）

| #   | 决策                                                              | 理由                                                                                                                        |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| D1  | 「证件」是唯一源资产：一个 16×16 调色板索引位图，二值掩码由其派生 | 5 关共用同一件东西才构成叙事闭环；16×16 让 5 关的判题都在 256 格量级，整数运算、可在浏览器与 Node 两侧逐位一致              |
| D2  | 颜色规则改为「色盘坐标平面内最近色」，不再用 RGB 欧氏距离         | 色盘要能画、Voronoi 要能解释给学生；平面距离是二维整数距离，渲染与判题同源                                                  |
| D3  | 判题一律为「签名两两不同」（uniqueness），不引入容差识别          | 等价于「最近邻能认出每一张」的最严格形式（距离 0 唯一 ⇒ 最近邻必然命中自己），且与旧两 Lab 的判题语义连续，避免新的模糊阈值 |
| D4  | 服务端判题输入是纯数据（整数/位串/索引数组），永不执行学生代码    | 沿用 `no Python` 决策，同时沿用仓库既有「学生代码只作快照」的边界                                                           |
| D5  | 可解性由**结构 + 装配期断言**保证，不做运行时搜索                 | 关卡可解必须是可测试的事实，而不是「希望存在」；见 §5.6 的 solvability 断言                                                 |
| D6  | 旧两 Lab 直接退役，不做进度迁移；只保留 URL 重定向                | 新玩法与旧关卡的 draft/判题语义不可映射；重定向解决旧链接 404，孤儿数据保留可读（沿用 `docs/architecture.md` 的退役策略）   |
| D7  | 单页 + 单 reducer，5 关共享一个 `StageDraft`                      | 旧两 Lab 各自一套 reducer 是重复的根源；合并后一个 draft 类型、一套 save-sync 逻辑                                          |

---

## 1. 命名与目录

```
lab id      : image-coding
中文名      : 极限传图
类别        : data-encoding（数据与编码）
mission     : 把一张边境证件压进极小流量，发到接收端后仍能被认出来
关卡身份    : 值班员 → 伪造者 → 安检工程师 → 印刷黑客 → 总控
```

全部代码落在 `src/features/image-coding/{domain,lesson,ui}` + `server/{judge,routes}`，
**不新建 `runtime/`（无 Pyodide）、不新建 `controller/`（无异步执行链）**，
符合 `docs/architecture.md`「默认只建 domain/lesson/ui 三层」。

---

## 2. 文件清单

### 2.1 新增 — 前端 feature（29 个）

| 路径                                                   | 职责                                                                                                                                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/features/image-coding/index.ts`                   | feature barrel，导出 `ImageCodingLabPage`、`IMAGE_CODING_STAGES`（对齐其他 feature 的 `index.ts` 习惯）                                                                                                               |
| `src/features/image-coding/domain/rng.ts`              | mulberry32 确定性随机（`makeRng` / `rngInt` / `rngShuffleIndices`）。**必须 feature 内自带**：跨 feature 引用被 lint 与边界测试禁止                                                                                   |
| `src/features/image-coding/domain/bits.ts`             | 二值掩码原语：`BitMask` 类型、`getBit/setBit`、`hamming`、`diffBounds`、位串 ⇄ base64（`bitmaskToBase64` / `bitmaskFromBase64`）、16×16 边界校验                                                                      |
| `src/features/image-coding/domain/plane.ts`            | 色盘平面：`PlaneColor` 类型、`planeDist2`、`hslToRgb`（整数 HSL→RGB）、`planeCss`、平面坐标夹取                                                                                                                       |
| `src/features/image-coding/domain/palette.ts`          | `SOURCE_COLORS`（8 个「据点」源色）、`TONER_RACK`（8 支粉 = 8 面旗）、`PAPER`、`sourceCellCss` / `tonerCellCss`、`SOURCE_COLOR_COUNT` / `TONER_COUNT`                                                                 |
| `src/features/image-coding/domain/badge.ts`            | `BadgeImage`（16×16 调色板索引格）、`makeBadge/cloneBadge/getCell/setCell/fillRect/fillEllipse`、`badgeSignature`（像素级内容签名）、`badgeToMask`（论文：非纸色即墨）、`badgeLuminance`（0–255 整数亮度，供第 5 关） |
| `src/features/image-coding/domain/generateBadge.ts`    | `generateBadge(seed, index)` 单张确定性生成 + `generateBadges(seed, count)` 去重批量（含 `throw new Error("badge pool exhausted …")` 保护）                                                                           |
| `src/features/image-coding/domain/fixtures.ts`         | `PUBLIC_BADGE_SEED`、`PUBLIC_BADGE_COUNT = 8`、`publicBadges()`（缓存）、`OFFICIAL_BADGE_SEED`、`officialBadge()`、`officialSignature()`（8×8 官方签名）                                                              |
| `src/features/image-coding/domain/downsample.ts`       | 块内多数阈值降采样：`cellBounds` / `cellStats` / `downsampleMask` / `downsampleGrid`（供第 1、2、5 关），floor-binning 保证非整除尺寸确定                                                                             |
| `src/features/image-coding/domain/quantize.ts`         | 映射规则：`nnTable(loaded)`（色盘最近色，平手取小索引）、`quantizeBadge(badge, table)`、`usedToners`、`countOverrides`、`sanitizeSubset` / `sanitizeTable` / `sanitizeBits` / `sanitizeSide` / `sanitizeTransfer`     |
| `src/features/image-coding/domain/territories.ts`      | Voronoi 势力范围：`assignTerritory(planePoint, loadout)`、`territoryGrid(loadout, size)`（UI 着色用）、`mergedColorPairs(table)`（被合并的源色对）                                                                    |
| `src/features/image-coding/domain/signature.ts`        | 5 关的「发出的信号」统一构造：`maskSignatureAt(n)`、`tonerSignature(table)`、`budgetSignature(w,h,bits)`、`forgeSignature(board)`                                                                                     |
| `src/features/image-coding/domain/recognize.ts`        | 闭集识别：`judgeGallery(entries, signatureOf)` → `verdicts/accuracy/identified`、`confusionPairs`、`encodeEvidence`（把碰撞对编码成带基础位图的证据）                                                                 |
| `src/features/image-coding/domain/solvability.ts`      | 纯函数 `minimalPassingSide(badges)`（2..16 扫描）、`hasPassingLoadout`、`hasPassingTransfer`：给测试与 showcase 用，不给 UI 当答案提示                                                                                |
| `src/features/image-coding/domain/protocol.ts`         | 线上协议：`PackedBits`、`ImageCodingSubmission`（5 分支判别联合）、`ImageCodingJudgeResult`、各证据块类型                                                                                                             |
| `src/features/image-coding/domain/stages.ts`           | `IMAGE_CODING_STAGES`（5 关定义，含 mission/description/hint/takeaway/judgeNote 所需字段）、`getStage` / `stageUnlocked` / `nextStage`                                                                                |
| `src/features/image-coding/lesson/state.ts`            | reducer：`ImageCodingLessonState`、`StageDraft`、14 个业务 action + 8 个 save-sync action、`sanitizeDraft`（边界夹取）                                                                                                |
| `src/features/image-coding/lesson/judge.ts`            | `evaluateImageCodingSubmission(project, stageIndex, rawSubmission, gallery, options)`：按关分派 → 校验 → 计算 → 组装结果（`gateStage` 复用 `shared/lab/judging.ts`）                                                  |
| `src/features/image-coding/lesson/scenario.ts`         | URL 场景编解码：`?stage=&n=&w=&h=&bits=&toners=&table=`，越界即忽略（对齐 `image-sampling/lesson/scenario.ts` 的语义）                                                                                                |
| `src/features/image-coding/ui/ImageCodingLabPage.tsx`  | 页面：`AppPageLayout` + `LabPageShell` + `StageRail` + `StageBrief` + `useLabSession` 装配，按关卡挂载面板                                                                                                            |
| `src/features/image-coding/ui/SampleGrid.tsx`          | 二值网格画布：绘制 `BitMask`、可点选/绘制、可高亮差异框（`region`）、可点击定位格子                                                                                                                                   |
| `src/features/image-coding/ui/BadgeCanvas.tsx`         | 彩色证件画布：按 `colorOf(cell)` 上色（源色 / 粉色的两套配色），支持 16×16 与降级小图                                                                                                                                 |
| `src/features/image-coding/ui/NightWatchPanel.tsx`     | 第 1 关实验台：n 选择器 + 分辨率扫描表 + 碰撞对并排高亮（含 16×16 差异像素框）                                                                                                                                        |
| `src/features/image-coding/ui/ForgeBoardPanel.tsx`     | 第 2 关：16×16 画板（画笔/橡皮）+ 实时 8×8 对比 + 差异像素计数                                                                                                                                                        |
| `src/features/image-coding/ui/ColorTerritoryPanel.tsx` | 第 3 关：8 支粉旗 + Voronoi 色盘 + 领地红灯 + 「被合并的颜色对」图例                                                                                                                                                  |
| `src/features/image-coding/ui/MapHackPanel.tsx`        | 第 4 关：焊死 4 支粉 + 源色 → 粉的改派列表（≤4 条，含剩余配额）                                                                                                                                                       |
| `src/features/image-coding/ui/BitBudgetPanel.tsx`      | 第 5 关：宽/高/色深三旋钮 + 预算表（w·h·bits）+ 预览瓦片                                                                                                                                                              |
| `src/features/image-coding/ui/VerdictPanel.tsx`        | 共用判定面板：通过/未通过、识别数/预算、碰撞证据、模式专属证据块（`kind` 分派）                                                                                                                                       |
| `src/features/image-coding/ui/imageCoding.css`         | 本 Lab 全部样式（复用 `--page-gutter` 等 token；不新增全局样式）                                                                                                                                                      |

### 2.2 新增 — 服务端与脚本（6 个）

| 路径                                      | 职责                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/judge/image-coding/hiddenSet.ts`  | **唯一持有隐藏种子**：`HIDDEN_BADGE_SEED`、`HIDDEN_BADGE_COUNT = 8`、`hiddenBadges()`（对公开 8 张做全分辨率去重）、`judgeGallery()`（16 张，缓存）                                                       |
| `server/judge/image-coding/judge.ts`      | `judgeImageCodingSubmission(db, project, stageIndex, body, options)`：调 `evaluateImageCodingSubmission` → 与 `insertSubmission` + `advanceStage` 同事务提交（照抄 `judge/image-sampling/judge.ts` 结构） |
| `server/judge/image-coding/judge.test.ts` | 服务端窄测：5 关契约、隐藏集去重、**全 16 张可解性**（公开 8 张的可解性由前端测试覆盖，但含隐藏集的必须在此）                                                                                             |
| `server/routes/imageCoding.ts`            | `imageCodingRoutes()`：`labRoutes({ labId: "image-coding", stageCount: 5, saveDraft, judge })`                                                                                                            |
| `server/routes/imageCoding.test.ts`       | 路由窄测：`/project`、`/draft`（OCC revision）、`/judge`（stage 锁、非法体）                                                                                                                              |
| `scripts/calibrate-image-coding.ts`       | 装配期校准：遍历 n / 4 槽组合 / override 组合 / (w,h,bits) 组合，打印每条断言的现状与最小可行解，供关卡数值定稿                                                                                           |

### 2.3 修改（同步改动，详见 §9）

`src/shared/lab/labMetadata.ts`、`src/app/labRegistry.ts`、`server/labs.ts`、`server/routes/labRegistry.ts`、
`src/app/home/catalog.ts`、`src/app/atlas/AtlasPlate.tsx`、`src/app/atlas/FeaturedLabDeck.tsx`（+ `.test.tsx`）、
`src/app/router.tsx`（旧 id 重定向）、`src/app/showcase/specs.ts`、`src/app/showcase/localRuntime.test.ts`、
`src/app/pages/HomePage.test.tsx`、`src/app/pages/AdminPage.test.tsx`、`src/app/router.integration.test.tsx`、
`src/app/architecture-boundaries.test.ts`（探针字符串）、`scripts/check-bundle-budget.mjs`、`scripts/check-bundle-budget.test.mjs`、
`server/routes/draftRevision.test.ts`、`server/routes/staffLabs.test.ts`、
`tests/e2e/receiverChallenge.e2e.ts` → `tests/e2e/imageCoding.e2e.ts`、`tests/e2e/readingEvidence.e2e.ts`、
`tests/showcase/motion.e2e.ts`、`tests/showcase/math.e2e.ts`、`docs/architecture.md`、`docs/retired-labs.md`。

### 2.4 删除

```
src/features/image-sampling/**            （22 个文件，含 runtime/pyodide.worker.ts）
src/features/color-quantization/**        （24 个文件，含 runtime/pyodide.worker.ts）
server/routes/imageSampling.ts  server/routes/imageSampling.test.ts
server/routes/colorQuantization.ts  server/routes/colorQuantization.test.ts
server/judge/image-sampling/**            （judge.ts / hiddenGallery.ts / judge.test.ts）
server/judge/color-quantization/**        （judge.ts / hiddenSet.ts / judge.test.ts）
scripts/calibrate-sampling.ts  scripts/calibrate-quantization.ts
```

---

## 3. domain 数据模型（TS 草案）

### 3.1 证件与掩码

```ts
// domain/badge.ts
export const BADGE_SIZE = 16;
export const BADGE_CELLS = 256;

/** 16×16、行主序、值是调色板索引（0 = 纸白，1..8 = SOURCE_COLORS[i-1]）。 */
export type BadgeImage = { width: 16; height: 16; cells: Uint8Array };

/** 16×16 二值掩码，1 = 墨。第 1、2 关的信号就是它。 */
export type BitMask = { width: number; height: number; cells: Uint8Array };

export function badgeToMask(badge: BadgeImage): BitMask; // 非纸即墨
export function badgeLuminance(badge: BadgeImage): Uint8Array; // 每格 0..255，整数
export function badgeSignature(badge: BadgeImage): string; // cells.join(",")
```

### 3.2 色盘平面与调色板

```ts
// domain/plane.ts
/** (lightness, saturation) 平面上的一个颜色。hue 只用于显示。 */
export type PlaneColor = {
  id: string;
  name: string;
  hue: number; // 0..359
  lightness: number; // 0..100  → 平面 x
  saturation: number; // 0..100  → 平面 y
};
export function planeDist2(a: PlaneColor, b: PlaneColor): number; // (ΔL)² + (ΔS)²，整数
export function hslToRgb(c: PlaneColor): [number, number, number]; // 整数 HSL→RGB
export function planeCss(c: PlaneColor): string; // "rgb(r, g, b)"

// domain/palette.ts
export const PAPER: PlaneColor; // 纸白，cell 0
export const SOURCE_COLORS: PlaneColor[]; // 8 个「据点」源色
export const TONER_RACK: PlaneColor[]; // 8 支「旗子」粉
export const SOURCE_COLOR_COUNT = 8;
export const TONER_COUNT = 8;
export const TO_PAPER = -1;
export const PAPER_CELL = 0; // 证件里 0 = 纸
```

**为什么平面距离忽略色相**：色相不可画成第二个轴（二维平面只能放两个量），而「只按明度/饱和度就近发配，
色相不同的两个颜色就会被并成一块领地」正是第 3、4 关要教的失败。曲面文字（关卡 hint）必须点明这一点。

### 3.2.1 调色板初版坐标（**待校准脚本定稿**）

平面 = (x 明度 L 0–100, y 饱和度 S 0–100)，距离 `planeDist2 = (ΔL)² + (ΔS)²`。
下表是**设计初稿**，用于把「哪些颜色会被同一支粉吞掉」的意图写清楚；具体数值以
`scripts/calibrate-image-coding.ts` 的扫描结果 + `solvability` 断言定稿后回填，数值本身是数据不是逻辑。

源色 8「据点」（`SOURCE_COLORS[0..7]`，证件里索引 1..8）：

| 索引 | id         | 中文 | hue | L (x) | S (y) | 设计意图                               |
| ---- | ---------- | ---- | --- | ----- | ----- | -------------------------------------- |
| 1    | `xuan`     | 玄墨 | 220 | 18    | 14    | 最暗、近灰：只在黑粉附近有归属         |
| 2    | `indigo`   | 靛青 | 232 | 36    | 62    | 夹在蓝与洋红之间（陷阱受害者 A）       |
| 3    | `bamboo`   | 竹青 | 152 | 50    | 52    | 与青粉重合，最稳的一支                 |
| 4    | `moss`     | 苔绿 | 118 | 30    | 40    | 低明度低饱和，与绿粉贴近，易被玄墨抢走 |
| 5    | `rattan`   | 藤黄 | 48  | 80    | 86    | 最高明度最高饱和，独占黄粉             |
| 6    | `cinnabar` | 朱砂 | 8   | 54    | 76    | 与紫檀靠明度分开，需橙/红在位          |
| 7    | `rosewood` | 紫檀 | 340 | 36    | 68    | 夹在红与洋红之间（陷阱受害者 B）       |
| 8    | `ivory`    | 素白 | 45  | 92    | 14    | 高明度低饱和，天然更容易落到**纸白**上 |

纸白 `PAPER` 也有平面坐标 `L=96, S=4`：它是永远免费的第九支「粉」，因此素白这类浅色会默认被当纸。

粉 8「旗子」（`TONER_RACK[0..7]`）：

| 索引 | id        | 中文 | hue | L (x) | S (y) | 设计意图                            |
| ---- | --------- | ---- | --- | ----- | ----- | ----------------------------------- |
| 0    | `black`   | 黑   | 220 | 14    | 8     | 玄墨的归属                          |
| 1    | `blue`    | 靛蓝 | 228 | 36    | 58    | 靛青的默认归属（洋红未装时，d²=16） |
| 2    | `cyan`    | 青   | 176 | 52    | 50    | 竹青的归属                          |
| 3    | `green`   | 绿   | 130 | 28    | 38    | 苔绿的归属                          |
| 4    | `yellow`  | 黄   | 50  | 82    | 88    | 藤黄的归属                          |
| 5    | `orange`  | 橙   | 28  | 62    | 80    | 朱砂的归属，也是藤黄旁边的「诱饵」  |
| 6    | `red`     | 红   | 4   | 36    | 74    | 紫檀的默认归属（洋红未装时，d²=36） |
| 7    | `magenta` | 洋红 | 330 | 36    | 64    | **陷阱**：正好卡在靛青与紫檀之间    |

洋红陷阱的机制（数值必须由校准脚本最终锁死，下面这组是可自洽的初版）：

```
靛青(36,62)：到 blue 16，到 magenta 4     → 装洋红后翻转到洋红
紫檀(36,68)：到 red  36，到 magenta 16    → 装洋红后翻转到洋红
⇒ 4 槽里一旦含洋红，靛青与紫檀并进同一块领地；不含洋红时二者分别落在蓝与红
```

这正是「装得更多反而更差」的算术来源：多一支粉改变的是**每种源色的最近归属**，
而不是让颜色更接近原色。校准脚本必须把坐标调到「装洋红 → 二者必合并；不装 → 必分开」的区间，
并在 S4 步前用断言锁死，否则第 3 关会退化为「随便装 4 支」。

### 3.3 信号（签名）

```ts
// domain/signature.ts
export type MaskSignature = { kind: "mask"; n: number; bits: string }; // 长度 n²
export type TonerSignature = { kind: "toner"; cells: string }; // 长度 256，值为 toner+1 / 0
export type BudgetSignature = {
  kind: "budget";
  width: number;
  height: number;
  bits: 1 | 2 | 3;
  levels: string;
};
export type ForgeSignature = { kind: "forge"; bits: string }; // 长度 64

export function maskSignatureAt(mask: BitMask, n: number): MaskSignature;
export function tonerSignature(badge: BadgeImage, table: readonly number[]): TonerSignature;
export function budgetSignature(
  badge: BadgeImage,
  w: number,
  h: number,
  bits: 1 | 2 | 3,
): BudgetSignature;
export function forgeSignature(board: BitMask): ForgeSignature; // 16×16 → 8×8 多数降采样
```

`ForgeSignature` 与 `MaskSignature(n=8)` 复用同一 `downsampleMask`，保证「官方签名」与「重算签名」用同一条规则。

### 3.4 映射表与领地

```ts
// domain/quantize.ts
/** table[i] = 源色 (i+1) 印成的粉索引（0..7），或 TO_PAPER。长度恒为 8。 */
export type MappingTable = readonly number[];
export function nnTable(loaded: readonly number[]): number[]; // 色盘最近色，平手取小索引
export function quantizeBadge(badge: BadgeImage, table: MappingTable): BadgeImage;
export function usedToners(table: MappingTable): number[];
export function countOverrides(table: MappingTable, base: MappingTable): number;

// domain/territories.ts
/** 每个源色当前落到哪支粉；同粉的源色集合 = 一块领地。 */
export type Territory = { toner: number; colorIndices: number[] };
export function territories(loadout: readonly number[], table?: MappingTable): Territory[];
/** 被合并的源色对（同一块领地里的两个源色）。 */
export type MergedColorPair = { aIndex: number; bIndex: number; toner: number };
export function mergedColorPairs(table: MappingTable): MergedColorPair[];
/** UI 着色：size×size 的最近粉索引网格（默认 100 → 每格代表 1 个平面单位）。 */
export function territoryGrid(loadout: readonly number[], size: number): Int8Array;
```

### 3.5 关卡定义

```ts
// domain/stages.ts
export type CodingMode = "sampling" | "forge" | "pick" | "free" | "budget";

export type CodingStageDef = {
  index: 1 | 2 | 3 | 4 | 5;
  id: "night-watch" | "forged-pass" | "color-territory" | "map-hacker" | "bit-budget";
  title: string;
  englishTitle: string;
  /** 本关叙事身份：值班员 / 伪造者 / 安检工程师 / 印刷黑客 / 总控 */
  role: string;
  mode: CodingMode;
  requiredAccuracy: 1;
  /** sampling: n² ≤ cellBudget；pick: 槽位；free: 覆盖条数；budget: w·h·bits */
  cellBudget: number | null;
  tonerSlots: number | null;
  fixedLoadout: number[] | null;
  overrideBudget: number | null;
  bitBudget: number | null;
  mission: string;
  description: string;
  hint: string;
  takeaway: string;
  /** 面板扫描/探针（永不包含正确答案） */
  probes: readonly number[];
};
```

### 3.6 线上协议

```ts
// domain/protocol.ts
export type PackedBits = { width: number; height: number; b64: string }; // 1 位/格，MSB-first

export type ImageCodingSubmission =
  | { stageIndex: 1; n: number }
  | { stageIndex: 2; board: PackedBits }
  | { stageIndex: 3; toners: number[] }
  | { stageIndex: 4; table: number[] }
  | { stageIndex: 5; width: number; height: number; bits: 1 | 2 | 3 };

export type ImageCodingJudgeResult = {
  kind: CodingMode;
  stageIndex: number;
  passed: boolean;
  accuracy: number;
  identified: number;
  total: number;
  requiredAccuracy: 1;
  /** 预算通读：sampling=n²/256，pick=槽位，free=覆盖条数，budget=w·h·bits */
  budget: { used: number; limit: number; withinBudget: boolean; label: string };
  collisions: { aId: string; aLabel: string; bId: string; bLabel: string }[];
  evidence: CollisionEvidence | null; // 一对碰撞的证据（两关共用）
  forge: ForgeReport | null; // 第 2 关专属
  palette: PaletteReport | null; // 第 3、4 关专属
  budgetReport: BitBudgetReport | null; // 第 5 关专属
  submissionId: string;
  currentStage: number;
  passedStages: number[];
};
```

**证据块字段（失败时必须返回，供 UI 并排高亮）**

```ts
export type CollisionEvidence = {
  a: { id: string; label: string; full: PackedBits; small: PackedBits; color?: PackedBits };
  b: { id: string; label: string; full: PackedBits; small: PackedBits; color?: PackedBits };
  /** 两张 16×16 原图的差异包围盒 + 差异像素数（第 1 关并排高亮用） */
  diff: { x0: number; y0: number; x1: number; y1: number; pixels: number } | null;
};

export type ForgeReport = {
  officialSignature: PackedBits; // 8×8 官方通行码
  submittedSignature: PackedBits; // 8×8 你的图降采样结果
  signatureDiffs: number[]; // 不匹配的 8×8 格序号
  editDistance: number; // 与原图的汉明距离
  editRequired: number; // 8
  editedPixels: PackedBits; // 16×16 差异位图（UI 涂红）
};

export type PaletteReport = {
  territories: { toner: number; colorIndices: number[] }[];
  merged: { aIndex: number; bIndex: number; toner: number }[];
  tonersUsed: number[];
  /** free 模式：生效的完整映射表 + 默认表（UI 标 ✎） */
  table: number[];
  defaultTable: number[] | null;
  overrides: number | null;
};

export type BitBudgetReport = {
  width: number;
  height: number;
  bits: 1 | 2 | 3;
  cells: number;
  levels: number;
  used: number;
  limit: number;
  /** 每张证件在接收端的 (w×h) 级数网格，key = badge id */
  grids: Record<string, PackedBits>;
};
```

---

## 4. 隐藏题库方案

### 4.1 生成器（公开，`domain/generateBadge.ts`）

```
params = {
  // 轮廓：决定二值掩码的差异（第 1、2 关靠它）
  frameInset   : 1 | 2                 // 边框内缩
  tabCorner    : 0 | 1 | 2 | 3         // 衬角位置（左上/右上/右下/左下）
  tabLength    : 2 | 3 | 4
  stripeY      : 4 | 6 | 8 | 10 | 12   // 横向条带行号
  stripeHeight : 1 | 2
  notchEdge    : 0 | 1 | 2 | 3         // 缺刻所在边
  notchAt      : 3 | 6 | 9 | 12        // 缺刻位置
  marks        : Array<{ x, y, size }>  // 3×3 格点阵里取 2–3 个微记，size 1..2
  // 颜色：决定第 3、4、5 关的差异
  colorOf      : { frame, tab, stripe, marks }  // 各自取 SOURCE_COLORS 的索引（按关卡轴表约束）
}
```

- 纯整数 `fillRect` 绘制，无浮点、无 `Math.random`、无 `Date.now`。
- 去重键 = `badgeSignature(badge)`（256 个像素索引的完整串）：参数不同但像素相同的两张只保留一张。
- 生成采用「基准卡 + 单轴变异（第二次 ~55%、第三次 ~20%）」，保证任意两张的差异是**可肉眼指认的单点差异**，
  这正是「n 小就糊掉」的教学前提。
- 池耗尽 → `throw new Error("badge pool exhausted for seed …")`，**不许静默返回更少的张数**
  （5 关都断言「16 张」，少一张会让「两两不同」变成假通过）。

**轮廓轴表（决定二值掩码的差异，第 1、2 关靠它）**

| 轴                      | 取值                              | 变异后继影响                                            |
| ----------------------- | --------------------------------- | ------------------------------------------------------- |
| `frameInset`            | 2 / 3                             | 整圈边框内缩 1 像素                                     |
| `tabCorner`             | 0..3                              | 衬角换到四角之一                                        |
| `tabLength`             | 2 / 3                             | 衬角长度（1–2 像素的差异，正是 4×4 最容易被抹平的量级） |
| `stripeY`               | 4 / 6 / 8 / 10 / 12               | 横向条带的行位置                                        |
| `notchEdge` + `notchAt` | 4 × 4                             | 边上的缺刻（宽 1–2 像素）                               |
| `marks`                 | 3×3 格点取 2–3 个，`size ∈ {1,2}` | 微记；`size=1` 的微记是「4×4 必然撞脸」的来源           |

**颜色轴表（决定第 3、4、5 关的差异，8 个源色分 4 组）**

| 组  | 源色（索引）              | 可变的部件 |
| --- | ------------------------- | ---------- |
| A   | 玄墨(1)、苔绿(4)          | `frame`    |
| B   | 靛青(2)、紫檀(7)          | `stripe`   |
| C   | 竹青(3)                   | `tab`      |
| D   | 藤黄(5)、朱砂(6)、素白(8) | `marks`    |

设计约束（`solvability` 断言的对象）：

- 同一张证件的同一部件只有一个颜色，**「必须分开」的颜色对只出现在同一部件内**，
  因此「4 槽可解」等价于「装载选择让每一对同部件颜色落到不同粉」——这是可枚举验证的。
- 组 B 的靛青/紫檀是洋红陷阱的载体（见 §3.2.1），组 D 的三色是「素白会被当纸」的载体。

### 4.2 编号规则

| 集合      | 种子位置                                                                        | index | id                  | label           |
| --------- | ------------------------------------------------------------------------------- | ----- | ------------------- | --------------- |
| 公开 8 张 | `domain/fixtures.ts` `PUBLIC_BADGE_SEED`（随 bundle 公开）                      | 0..7  | `card-0`…`card-7`   | `证-01`…`证-08` |
| 隐藏 8 张 | `server/judge/image-coding/hiddenSet.ts` `HIDDEN_BADGE_SEED`（**只在 server**） | 8..15 | `card-h0`…`card-h7` | `证-09`…`证-16` |

- 隐藏集在与公开集合并前做**全分辨率去重**（引用同一 `badgeSignature`），并对自身的重复抽取拒收；
  抽样上限 `HIDDEN_BADGE_COUNT * 4`，不足时抛错（见风险 R2）。
- 判题图集恒为 `judgeGallery() = [...publicBadges(), ...hiddenBadges()]`，长度 16，顺序稳定（公开在前）。
- 官方证件（第 2 关）用**独立公开种子** `OFFICIAL_BADGE_SEED` + index 0 生成，不复用公开图谱任何一张，
  避免「拿公开图当答案模板」。

### 4.3 每关用到的信号

| 关  | 信号                                     | 说明                                                                |
| --- | ---------------------------------------- | ------------------------------------------------------------------- |
| 1   | `maskSignatureAt(badgeToMask(badge), n)` | 只发 n×n 二值格子                                                   |
| 2   | 提交的 16×16 位图 → `forgeSignature`     | 与官方 8×8 签名比对；不涉及隐藏集，**服务端仍重算**，不看客户端声称 |
| 3   | `tonerSignature(badge, nnTable(toners))` | 16 张全判                                                           |
| 4   | `tonerSignature(badge, table)`           | 16 张全判                                                           |
| 5   | `budgetSignature(badge, w, h, bits)`     | 16 张全判                                                           |

---

## 5. 5 关判题契约

### 5.1 契约总表

| #   | id                | 模式     | 提交体                          | 预算（硬上限）                             | 通过条件（全部满足）                                            |
| --- | ----------------- | -------- | ------------------------------- | ------------------------------------------ | --------------------------------------------------------------- |
| 1   | `night-watch`     | sampling | `{ n }`                         | `n² ≤ 256`（2 ≤ n ≤ 16）                   | 16 张 n×n 签名两两不同                                          |
| 2   | `forged-pass`     | forge    | `{ board: PackedBits(16×16) }`  | `hamming(board, official) ≥ 8`             | `downsample(board, 8) == officialSignature` **且** 编辑距离 ≥ 8 |
| 3   | `color-territory` | pick     | `{ toners: number[] }`          | `slotsUsed ≤ 4`                            | 16 张映射后签名两两不同                                         |
| 4   | `map-hacker`      | free     | `{ table: number[] }`（长度 8） | `overrides ≤ 4`                            | 同上                                                            |
| 5   | `bit-budget`      | budget   | `{ width, height, bits }`       | `w·h·bits ≤ 256`（2≤w,h≤16，bits∈{1,2,3}） | 16 张签名两两不同                                               |

### 5.2 第 1 关 `night-watch`（低带宽值班室 · 采样碰撞）

- **服务端校验顺序**：`gateStage` → `sanitizeSide(n)`（整数、2..16；非法 → 400 `invalid-side`）→ 计算 16 张 mask 签名 → 统计 → 判定。
- **通过**：`uniqueCount === 16 && n*n <= 256`。
- **失败返回**：`collisions`（全部碰撞对，最多 12 组）+ `evidence`（第一对：双方 16×16 原图、n×n 小图、`diff` 差异包围盒与像素数）+ `budget{n²,256,false,"格子"}`。
- **UI 必须做**：碰撞对并排高亮，并在 16×16 原图上画 `diff` 虚线框（复用旧 `DownsampleExplorer` 的 `diffBounds` + `BitmapCanvas.region` 逻辑）。
- **开局必撞**：4×4 一定有至少一对碰撞（由生成器的微记尺寸保证；`solvability.test` 断言）。

### 5.3 第 2 关 `forged-pass`（伪造通行证 · 创造型）

- **提交体**：`board` 必须是 16×16 位图（`width === height === 16`，`b64` 长度 = 32 字节 base64）。
- **服务端校验顺序**：`gateStage` → `bitmaskFromBase64` + 尺寸校验（非法 → 400 `invalid-board`）→
  `submittedSig = forgeSignature(board)`（16×16 → 8×8，块内多数，≥半数为墨即 1）→
  `editDistance = hamming(board, officialBadgeToMask())` → `sigEqual = 逐格比较 officialSignature()`。
- **通过**：`sigEqual && editDistance >= 8`。
- **失败返回**：`forge.officialSignature` / `submittedSignature`（两张 8×8 PackedBits，UI 上下对照）+
  `signatureDiffs`（不匹配格序号）+ `editDistance` / `editRequired` + `editedPixels`（16×16 差异位图）。
- **两种情况必须区分文案**（由 UI 依据字段判断，服务端只给数据）：
  - 签名不一致 → 「接收端读到的通行码不对」；
  - 签名一致但 `editDistance < 8` → 「你交的就是原图」。
- **反作弊**：不读客户端传的 `editDistance`；payload 上限 4 KiB（`readJsonObject` 前先判 `Content-Length` 不现实，故在 sanitize 时判 `b64` 长度 ≤ 64）。

### 5.4 第 3 关 `color-territory`（色盘圈地 · pick）

- **服务端校验顺序**：`gateStage` → `sanitizeSubset(toners)`（整数、0..7、去重升序；空集 → 400 `invalid-toners`）→
  `table = nnTable(toners)` → `usedToners(table).length` → 16 张 `tonerSignature` → 统计。
- **通过**：`usedToners ≤ 4 && uniqueCount === 16`。
- **失败返回**：`palette.territories`（每支已装粉的领地源色列表，UI 给色盘着色）+ `palette.merged`（被合并颜色对）+
  `collisions` + `evidence`。
- **洋红陷阱**：存在装 4 支的失败解（含洋红）与不含洋红的成功解；`solvability.test` 同时断言两件事，
  否则这一关退化成「装满天」。
- **注意**：`nnTable` 忽略色相，只按 (L,S) 远近；平手取小索引，规则固定、可复算。

### 5.5 第 4 关 `map-hacker`（映射表改写 · free）

- **服务端校验顺序**：`gateStage` → `sanitizeTable(table)`（长度 8、每项 ∈ 固定 4 支粉 ∪ {TO_PAPER}；
  出现未装粉 → 400 `toner-not-loaded`）→ `defaultTable = nnTable(fixedLoadout)` →
  `overrides = countOverrides(table, defaultTable)` → 16 张 `tonerSignature` → 统计。
- **通过**：`overrides ≤ 4 && uniqueCount === 16`。
- **失败返回**：`palette.table/defaultTable/overrides`（UI 标出 ✎ 与被合并的颜色对）+ `collisions`。
- **默认必须失败**：`fixedLoadout` 下 `nnTable` 未通过（断言），且差距必须能用 ≤4 条改动补上（断言）。

### 5.6 第 5 关 `bit-budget`（比特预算大战 · 终极权衡）

- **服务端校验顺序**：`gateStage` → `sanitizeTransfer(width, height, bits)`（整数、2..16、bits ∈ {1,2,3}；非法 → 400 `invalid-transfer`）→
  对每张证件：
  1. `lum = badgeLuminance(badge)`（0..255 整数）；
  2. **亮度量化**：`level = floor(lum * levels / 256)`（`levels = 2^bits`）；
  3. **块平均降采样**：对 w×h 每格取其覆盖源块的 `level` 均值（整数 floor），再映射回最近档
     `levelIndex = round(mean * (levels - 1) / (levels - 1))`；即 `budgetSignature` 的 `levels` 串；
  4. 统计两两不同。
- **通过**：`w*h*bits <= 256 && uniqueCount === 16`。
- **失败返回**：`budgetReport.grids`（每张证件的 w×h 档位网格，UI 铺成瓦片墙）+ `collisions` + `evidence`。
- **必须允许非正方形**（16×8×2 = 256 是合法点），且 UI 要把 `w·h·bits` 实时算给用户看。

### 5.7 可解性断言（D5 落地）

三处断言，缺一不可：

1. `src/features/image-coding/domain/solvability.test.ts`（公开 8 张）：
   - 第 1 关：`n = 4` 存在碰撞；`minimalPassingSide(publicBadges())` 存在且 ≤ 16。
   - 第 3 关：存在 4 槽组合使公开 8 张全区分；且「装满 8 支」不是唯一解（存在更小的成功集）。
   - 第 5 关：存在 `w·h·bits ≤ 256` 且公开 8 张全区分。
2. `server/judge/image-coding/judge.test.ts`（含隐藏的 16 张）：上面 4 条全部在 16 张上重跑。
   **这是唯一能证明「含隐藏张数的关卡仍可解」的地方**，因此它必须在实现顺序的早期就写。
3. `scripts/calibrate-image-coding.ts`：把扫描表打出来（各 n / 各 4 槽组合 / 各 (w,h,bits) 的 identified 数），
   用于定稿数值，并把定稿值回填到 `palette.ts` / `generateBadge.ts` 轴表。

---

## 6. UI 组件分解

### 6.1 页面装配（`ImageCodingLabPage.tsx`）

```
AppPageLayout（topbar: LabSaveIndicator, title: labStageTitle("image-coding", stage.title)）
└─ LabPageShell（rail: StageRail(IMAGE_CODING_STAGES), resetControls: project.resetControls）
   └─ <Show keyed when={String(project.saveGeneration)}>
      ├─ StageBrief（task=mission, description, hints=[hint], judgeNote=judgeNoteFor(stage), takeaway）
      ├─ DismissibleAlert（state.message） / p.test-error（project.loadError ?? submitError）
      ├─ 按 stage.mode 挂载面板（见下表）
      ├─ submit-row（Button "提交判定" + submit-note 实时预算文案）
      └─ <Show when={state.judgeOutcome}> VerdictPanel
```

`useLabSession` 用法照抄 `ImageSamplingLabPage`，仅替换 `labId`/`toAction`/`draftOf`。
**无 `warmPyodide()`**（本 Lab 不含 Pyodide）。

### 6.2 面板与 action 对应

| 组件                  | 关卡    | props                                                                                    | dispatch                     | 移植来源                                                                                                                                                                                      |
| --------------------- | ------- | ---------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NightWatchPanel`     | 1       | `stage, n, badges, publicCount, selectedPairKey, onSide(n), onInspectPair(key)`          | `set-side` / `select-pair`   | **移植** `DownsampleExplorer`：分辨率扫描表（`judgeResolution` 换成 `judgeGallery`+`maskSignatureAt`）、碰撞对列表、`diffBounds` 差异框、`BitmapCanvas.region` 高亮；**新写**「并排双图」布局 |
| `ForgeBoardPanel`     | 2       | `official: BitMask, board: BitMask, officialSignature, onPaint(x,y,v), onResetBoard()`   | `paint-cell` / `reset-board` | **新写**（旧 Lab 无画板）。`SampleGrid` 提供点击绘制；8×8 对比用 `downsampleMask` 现算                                                                                                        |
| `ColorTerritoryPanel` | 3       | `stage, toners, onToggleToner(i), territories, merged`                                   | `toggle-toner`               | **移植** `QuantExplorer` 的 TonerSwatch / 探针按钮 / 碰撞列表；**新写** `TerritoryPlane`（Voronoi 着色，见 6.3）                                                                              |
| `MapHackPanel`        | 4       | `stage, table, defaultTable, overrides, onAssign(srcIndex, target)`                      | `assign-override`            | **移植** `QuantExplorer` 的映射表 + `cycleTarget` 循环切换 + ✎ 标记；改为「点源色 → 点目标」两步改派，配额条新写                                                                              |
| `BitBudgetPanel`      | 5       | `stage, width, height, bits, onTransfer(w,h,bits)`                                       | `set-transfer`               | **新写**（三旋钮 + 预算表 + 瓦片墙）                                                                                                                                                          |
| `VerdictPanel`        | 全      | `outcome: ImageCodingJudgeResult, stage`                                                 | —                            | **移植** `RecognitionPanel` 的判定统计 / counterexample 三联图 / confusion 文案骨架，按 `kind` 分支渲染 `forge`/`palette`/`budgetReport` 证据块                                               |
| `SampleGrid`          | 1,2     | `mask, pixelSize?, highlight?: {cx,cy}, region?: {x0,y0,x1,y1}, onCellClick?, ariaLabel` | —                            | **移植** `BitmapCanvas`（含键盘方向键探索与 `region` 虚线框），改名避免跨 feature 引用                                                                                                        |
| `BadgeCanvas`         | 1,3,4,5 | `badge, colorOf, pixelSize?, ariaLabel`                                                  | —                            | **移植** `PaletteCanvas`                                                                                                                                                                      |

**接口对齐细节**：第 1 关的 n 输入框必须沿用 `aria-label="正方形边长 n"`（`tests/showcase/motion.e2e.ts` 依赖它），
「接收端所见」画布必须保留 `aria-label` 前缀 `接收端看到的`（`tests/e2e/readingEvidence.e2e.ts` 依赖），
两条 e2e 因此只改路径、不改选择器。

### 6.3 Voronoi 色盘渲染

- `TerritoryPlane` 内部一个 `<canvas>`，逻辑分辨率 `100×100`（每格 = 1 个平面单位），CSS 放大到 ~260px，
  `image-rendering: pixelated`；每格颜色 = 该点最近粉的颜色（无粉时为纸白/网格）。
- **只在 `toners` / `table` 变化时重算**（`createMemo` + `createEffect` 依赖这两个信号），
  单次成本 = 100×100×8 = 8 万次整数距离，`Math.imul` 无关，耗时可忽略；**不做逐帧重绘**。
- 据点（源色）与旗子（粉）以 SVG 覆盖层绘制在 canvas 之上（`position: absolute`），避免每次重绘 canvas 都要重画标注。
- 领地红灯：`merged.length > 0` 时对相关领地网格叠 1px 斜纹（第二张离屏 canvas，生成一次后复用）。

### 6.4 lesson action 与 draft

```ts
export type StageDraft = {
  n: number | null;            // 第 1 关
  board: string;               // 第 2 关：16×16 位图 base64（"" = 尚未编辑，用官方图）
  toners: number[];            // 第 3 关
  table: number[] | null;      // 第 4 关：null = 默认 nnTable
  width: number | null;        // 第 5 关
  height: number | null;
  bits: 1 | 2 | 3 | null;
};

export type ImageCodingLessonAction =
  | { type: "load-project"; … }                       // 与旧 Lab 同签名
  | { type: "select-stage"; stageIndex: number }
  | { type: "set-side"; n: number }
  | { type: "paint-cell"; x: number; y: number; value: 0 | 1 }
  | { type: "reset-board" }
  | { type: "toggle-toner"; index: number }
  | { type: "assign-override"; sourceIndex: number; target: number }
  | { type: "set-transfer"; width?: number; height?: number; bits?: 1 | 2 | 3 }
  | { type: "select-pair"; key: string | null }
  | { type: "judge-result"; outcome: ImageCodingJudgeResult }
  | { type: "mark-saving"; stageIndex: number }        // 以下 8 条与 shared/lab 契约一致
  | { type: "mark-saved"; stageIndex: number; revision?: number }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | { type: "resolve-save-conflict"; stageIndex: number; draft?: StageDraft; revision?: number }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number }
  | { type: "dismiss-message" }
  | { type: "message"; text: string };
```

`paint-cell` 的边界夹取（0..15）在 reducer 内做；`assign-override` 在 reducer 内拒绝第 5 条改动
（`countOverrides` 已到 4 且本条不是「改回默认」时返回原 state）。所有改动清空 `judgeOutcome`（旧 Lab 一致）。

---

## 7. 实现顺序与依赖（7 步，每步一个窄测试）

| 步     | 内容                                                                                     | 依赖  | 完成后可跑的窄测试                                                                                                                                                                 |
| ------ | ---------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S1** | domain 底座：`rng` / `bits` / `plane` / `palette` / `badge` / `downsample` / `signature` | —     | `bunx vitest run src/features/image-coding/domain/`（`bits.test.ts` / `downsample.test.ts` / `signature.test.ts`：多数阈值平手取 1、非整除尺寸 floor-binning、位串 round-trip）    |
| **S2** | `generateBadge` + `fixtures` + `solvability`（含官方证件与 8×8 官方签名）                | S1    | `solvability.test.ts`：4×4 必撞、公开 8 张最小可行 n 存在、公开 8 张在 3/5 关可解                                                                                                  |
| **S3** | `quantize` / `territories` / `recognize` / `protocol` / `stages`（5 关定义与文案）       | S1,S2 | `quantize.test.ts` + `recognize.test.ts`：`nnTable` 平手规则、`mergedColorPairs` 与 `territories` 一致、`judgeGallery` 的 accuracy 分母 = 16                                       |
| **S4** | server：`hiddenSet` + `judge` + `judge.test.ts`（**含隐藏的 16 张可解性断言**）          | S3    | `bunx vitest run server/judge/image-coding/` —— 这一步是关卡数值定稿闸门；若 16 张不可解，回 S2 调轴表/坐标，不迁就                                                                |
| **S5** | `lesson/{state,judge,scenario}` + `server/routes/imageCoding` + 路由测试                 | S4    | `bunx vitest run src/features/image-coding/lesson/ server/routes/imageCoding.test.ts`（reducer 边界夹取、override 配额、stage 锁 409、非法体 400）                                 |
| **S6** | UI：`SampleGrid` / `BadgeCanvas` / 5 个面板 / `VerdictPanel` / 页面 / CSS                | S5    | `bunx vitest run src/features/image-coding/ui/`（面板组件测：第 1 关点碰撞对后出现差异框、第 2 关涂满 8 格后计数变化、第 4 关第 5 次改派被拒）                                     |
| **S7** | 注册与同步改动（§9 全表）+ 删除旧 Lab + e2e 改写 + 文档                                  | S6    | `bun run typecheck` → `bunx vitest run src/app/ server/ scripts/` → `bun run lint` → `bun run build && bun run bundle:check` → `bunx playwright test tests/e2e/imageCoding.e2e.ts` |

**顺序约束的理由**：S4 是数值定稿闸门，必须早于 UI——否则 UI 会围绕「不可解的关卡」写出无意义的面板；
S7 的删除必须晚于 S6，避免中途 `LabId` 悬空导致 typecheck 全面红。

---

## 8. 硬约束落实清单

| 约束                                                                                        | 落实方式                                                                                                       |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `domain`/`lesson` 禁止跨 feature 引用                                                       | `rng.ts`/`downsample.ts` 在本 feature 内自带副本（**不能** import `image-sampling/*`，边界测试会红）           |
| `domain`/`lesson` 禁止 `solid-js`/`@solidjs/*`/`@ui-sdk/*`/`react*`/`node:*`                | 全部纯函数；无 `runtime/`、无 worker                                                                           |
| `lesson` 只引 `../domain`、`../lesson`、`shared/lab/saveStatus.ts`、`shared/lab/judging.ts` | 与旧 Lab 同构：`judge.ts` 只额外引 `shared/lab/judging.ts` 的 `gateStage`                                      |
| 纯模块单文件 ≤ 800 行                                                                       | 最大的 `stages.ts`（5 关文案）预计 ~260 行；`quantize.ts` ~180 行；面板单文件 ≤ 300 行                         |
| 禁止 `Math.random()` / `Date.now()`                                                         | 只用 `domain/rng.ts`；UI 不需要时间                                                                            |
| `labMetadata`/`APP_LABS`/`LAB_REGISTRY`/`LAB_ROUTES` 全覆盖                                 | 同时改 4 处 + `labRegistry.ts`（前端）/ `labs.ts`（服务端），TypeScript 的 `satisfies Record<LabId, …>` 会强制 |
| 判题必须在服务端，隐藏种子只在 server                                                       | `HIDDEN_BADGE_SEED` 仅出现在 `server/judge/image-coding/hiddenSet.ts`                                          |
| 提交是纯数据，服务端不执行代码                                                              | 5 关提交体全部是整数/索引数组/位串                                                                             |
| 沿用 shared/lab 基础设施                                                                    | `LabPageShell` / `StageRail` / `StageBrief` / `useLabSession` / `AppPageLayout` / `useLabRuntime` 原样使用     |

---

## 9. 同步改动清单（逐文件）

### 9.1 注册表（4 处，必须同一提交）

| 文件                            | 改法                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/shared/lab/labMetadata.ts` | 删除 `"image-sampling"`、`"color-quantization"` 两条；新增 `"image-coding": { title: "极限传图", description: "把一张边境证件压进极小流量发到接收端：先撞脸，再伪造，再圈地，最后在分辨率与色深之间做一次硬取舍。", category: "data-encoding" }`。位置放在 `decoding` 之后（`data-encoding` 三连）                                                                                  |
| `src/app/labRegistry.ts`        | 换 import 为 `IMAGE_CODING_STAGES`（`../features/image-coding/domain/stages`）；`APP_LABS` 删两条、加 `"image-coding": { dashboardStages: IMAGE_CODING_STAGES, homeProgressStages: null, component: lazy(() => import("../features/image-coding/ui/ImageCodingLabPage"), { export: "ImageCodingLabPage" }) }`。**`homeProgressStages: null`** 与旧两 Lab 一致（地图墙不显示进度条） |
| `server/labs.ts`                | `LAB_SPECS` 删两条、加 `"image-coding": { stageCount: IMAGE_CODING_STAGES.length }`；顶部 import 同步                                                                                                                                                                                                                                                                               |
| `server/routes/labRegistry.ts`  | `LAB_ROUTES` 删 `imageSamplingRoutes` / `colorQuantizationRoutes`，加 `"image-coding": imageCodingRoutes`                                                                                                                                                                                                                                                                           |

> `router.tsx` **无需手工加路由**：`LAB_IDS.flatMap(createLabRoutePair)` 自动生成 `/labs/image-coding` 与 `/classes/:classId/labs/image-coding`。

### 9.2 首页 / 地图墙 / 展示页

| 文件                                      | 改法                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/home/catalog.ts`                 | `HOME_FEATURED_LABS` 中的 `"image-sampling"` → `"image-coding"`（否则 `satisfies readonly [LabId, …]` 编译失败）。`HOME_LABS` 自动派生，无需改                                                                                                                                                                                                                                                    |
| `src/app/atlas/AtlasPlate.tsx`            | `Specimen` 联合新增 `"transmission"`；`specialPlates` 中 `"image-sampling": "sampling"`、`"color-quantization": "ink"` 合并为 `"image-coding": "transmission"`；新增该 specimen 的 SVG（建议：左 16×16 证件方框 + 中间箭头 + 右侧 8×8 格子与 4 个粉点），`spec: "16×16 → 256 bit"`。可复用 `sampling` 的 16×16 → 8×8 构图并叠加 4 个 ink 圆点                                                     |
| `src/app/atlas/FeaturedLabDeck.tsx`       | `FEATURED_LABS` 内 `"image-sampling"` → `"image-coding"`                                                                                                                                                                                                                                                                                                                                          |
| `src/app/atlas/FeaturedLabDeck.test.tsx`  | 断言里的 lab id / 标题文案同步（标题变「极限传图」）                                                                                                                                                                                                                                                                                                                                              |
| `src/app/showcase/specs.ts`               | `localSpecs` 删 `"image-sampling"`、`"color-quantization"` 两条，加 `"image-coding": { stages: IMAGE_CODING_STAGES, sanitize: (_s, body) => sanitizeDraft(body.draft), evaluate: (project, stage, body) => verdict(evaluateImageCodingSubmission(project, stage, body, publicBadges())), next: nextCodingStage }`。注意浏览器侧判题**只用公开 8 张**（与现有 pattern 一致），故 accuracy 分母是 8 |
| `src/app/showcase/localRuntime.test.ts`   | `it.each([...])` 的 grading 表两行换一行：`["image-coding", { n: minimalPassingSide(publicBadges()) }]`（从 `domain/solvability.ts` 引入，别硬编码）。该测试对每行都固定 `stageIndex: 1`，所以只能是第 1 关                                                                                                                                                                                       |
| `src/app/pages/HomePage.test.tsx`         | 假 `/api/labs` 里的可见集合 `id === "image-sampling"` → `id === "image-coding"`                                                                                                                                                                                                                                                                                                                   |
| `src/app/pages/AdminPage.test.tsx`        | fixture 里的 lab 行 `id: "image-sampling"` → `id: "image-coding"`，`stageCount: 3` → `5`                                                                                                                                                                                                                                                                                                          |
| `src/app/router.integration.test.tsx`     | 「lets teachers enter an open image-sampling lab」整段路径与断言名换 `image-coding`                                                                                                                                                                                                                                                                                                               |
| `src/app/architecture-boundaries.test.ts` | 探针字符串 `"../../image-sampling/domain/downsample.ts"` → `"../../image-coding/domain/downsample.ts"`（三处 + 一处 `specifier` 变量）。它不是真实 import，但留着旧路径会误导后来者                                                                                                                                                                                                               |

### 9.3 服务端测试

| 文件                                      | 改法                                                                                                                                                                                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/routes/draftRevision.test.ts`     | `imageSamplingRoutes()` → `imageCodingRoutes()`，mount 路径 `/labs/image-coding`；`url()` 常量同步；所有 `draft:` 请求体换成新 `StageDraft`（如 `{ n: 8 }`、`{ toners: [0,1] }`）。OCC 断言逻辑不用改                                                                              |
| `server/routes/staffLabs.test.ts`         | 删 `image-sampling`、`color-quantization` 两个 case，加一个 `image-coding`：`mount: imageCodingRoutes`、`gatedStage: 3`、`draftBody: { stageIndex: 1, expectedRevision: 0, expectedGeneration: 0, draft: { n: 8 } }`、`judgeBody: { stageIndex: 1, expectedGeneration: 0, n: 16 }` |
| `server/routes/imageCoding.test.ts`（新） | `/project` 首次创建、`/draft` revision 递增与 409、`/judge` 的 `stage-locked` 409 与 `invalid-side` 400                                                                                                                                                                            |

### 9.4 预算与脚本

| 文件                                      | 改法                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/check-bundle-budget.mjs`         | `routeGzipBytes` 删 `"color-quantization"` / `"image-sampling"` 两键，加 `"image-coding"`。初始值给 `140 * KIB`（比旧两项都小：无 Pyodide、无 CodeMirror、无 worker），实测后按实际值 + 8 KiB 收敛。**键必须与 `src/features/image-coding/ui/ImageCodingLabPage.tsx` 的目录名/文件名严格一致**（`findRouteKeys` 的 regex 是 `^src/features/([^/]+)/ui/[^/]+LabPage\.tsx$`），否则会同时报「route has no budget」与「route chunk missing」 |
| `scripts/check-bundle-budget.test.mjs`    | 断言里的 lab 键集合同步（否则 `missingRouteBudgets` 断言直接红）                                                                                                                                                                                                                                                                                                                                                                          |
| `scripts/calibrate-image-coding.ts`（新） | 打印扫描表；`scripts/calibrate-sampling.ts` / `calibrate-quantization.ts` 删除（`package.json` 无 script 引用，无需改）                                                                                                                                                                                                                                                                                                                   |

### 9.5 e2e 与展示测试

| 文件                                                                  | 改法                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/e2e/receiverChallenge.e2e.ts` → `tests/e2e/imageCoding.e2e.ts` | `git mv` 后重写：第 1 关（进入 → 4×4 出现碰撞 callout → 提高 n → 提交 → 通过），第 2 关（进入 → 涂改 8 格 → 8×8 对比转绿 → 提交 → 通过）。`labWrites` 拦截路径改 `/image-coding/`                                        |
| `tests/e2e/readingEvidence.e2e.ts`                                    | 两段旧 Lab 证据换新：第 1 关用「点碰撞对 → 出现 `.pair-diff-note` 与差异框」；第 2 关用「8×8 对比格 + 差异像素计数」。旧第二段依赖的 `radiogroup "crimson 的候选色"`（旧 Lab 第 1 关的 guided 题）**已不存在**，整段替换 |
| `tests/showcase/motion.e2e.ts`                                        | 两处 `/labs/image-sampling` → `/labs/image-coding`；选择器 `spinbutton "正方形边长 n"` 保持不变（第 1 关沿用同一 `aria-label`）                                                                                          |
| `tests/showcase/math.e2e.ts`                                          | 表项 `["image-sampling",[1,4]]` + `["color-quantization",[1]]` → `["image-coding",[1,3]]`；前提是第 1、3 关的 `mission`/`description` 里确实含 `$…$` 公式（设计已在文案里保留 `n\times n`、`\frac{…}{…}`）               |

### 9.6 文档

| 文件                               | 改法                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/architecture.md`             | 「删除决策」段落把七个 Lab 名单改为六个（含 `image-coding`，去掉两个旧 id），并加一句：旧 `image-sampling` / `color-quantization` 已合并为 `image-coding`，旧 URL 由前端重定向，旧进度记录不再读取 |
| `docs/retired-labs.md`             | 追加两条退役记录（教学问题 / 为何合并 / 新旧关卡对照 / 重新实现门槛），沿用既有条目格式                                                                                                            |
| `docs/design/image-coding-plan.md` | 本文件                                                                                                                                                                                             |

### 9.7 旧 URL 重定向（`src/app/router.tsx`）

在 `appRoutes` 中新增两条最小重定向（照抄 `LegacyMlIntroEntryRedirect` / `LegacyMlIntroClassRedirect` 写法）：

```
/labs/image-sampling          → /labs/image-coding
/classes/:classId/labs/image-sampling → /classes/:classId/labs/image-coding
/labs/color-quantization      → /labs/image-coding
/classes/:classId/labs/color-quantization → /classes/:classId/labs/image-coding
```

保留 `location.search`（老师分享的旧 `?stage=` 链接进去后由 `parseCodingScenario` 丢弃无法映射的参数）。
理由：旧链接出现在已发出去的课表/邮件里，404 是可见事故；重定向成本 4 行。

---

## 10. 风险与缓解

| #      | 风险                                                                                                                | 影响                                                             | 缓解                                                                                                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **R1** | **旧项目数据孤儿化**：`student_projects` / `submissions` / `lab_settings` / `lab_class_settings` 里残留旧 lab id 行 | 教师端看板出现「未知实验」行；管理员实验设置页多出无法开关的条目 | `labCatalog` / `teacherLabView` 只遍历 `LAB_REGISTRY`，孤儿行天然不出现（已核实）；`lab_settings` 孤儿行不会被读到；**不做破坏性迁移**，只在 `docs/database-migrations.md` 记一条说明；加 `server/db/schema` 不改                                    |
| **R2** | **隐藏题库耗尽**：`generateBadges` 拒绝重复样本，若轴表太窄会抽不满 8 张隐藏卡                                      | 服务端 `throw`，整关 500                                         | 轴表按「12 个轮廓轴 × 8 个颜色轴」设计，单种子可达池 ≫ 64；服务端限制 `HIDDEN_BADGE_COUNT * 4` 抽样并在 `judge.test.ts` 里断言隐藏集**恰好 8 张且与公开 8 张全分辨率互不相同**；真耗尽时回退策略是**换隐藏种子**（只改 server 一个常量），不改公开集 |
| **R3** | **色盘 Voronoi 渲染卡顿**：100×100 网格 × 8 粉，若逐帧重算 + 每格 fillRect 会拖慢低端机                             | 第 3 关拖动粉旗时掉帧                                            | 逐格 `ImageData` 写入而非 `fillRect`（一次 `putImageData`）；网格结果按 `loadout.join()` 做 memo，只在装载变化时重算；据点/旗子用 SVG 覆盖层，不参与 canvas 重绘；`prefers-reduced-motion` 下关闭领地斜纹动画                                        |
| **R4** | **bundle budget 超限 / 键名错配**：新路由键写错会导致 `route has no budget` + `missing from manifest` 双报          | CI 红，且提示误导                                                | 第 7 步先跑 `bun run build && bun run bundle:check` 读取**实测值**再回填预算；`routeGzipBytes` 的键必须等于目录名；把此项写进 S7 的验收命令                                                                                                          |
| **R5** | **关卡不可解（数值退化）**：第 3 关可能在含隐藏 8 张时不存在 4 槽解；第 5 关可能不存在 ≤256 bit 的解                | 学生永远过不去，且教师无法察觉                                   | D5 的可解性断言是**实现期硬闸门**（S4 步），失败时调 `palette.ts` 坐标/轴表；`scripts/calibrate-image-coding.ts` 输出扫描表让人工定稿；断言放在 server 侧才能覆盖隐藏张数                                                                            |
| **R6** | **第 2 关被「复制原图」绕过**                                                                                       | 关卡失效（`editDistance = 0` 但签名天然相等）                    | 契约强制 `editDistance ≥ 8`；UI 在编辑距离 < 8 时禁用提交并直说「不能交原图」；服务端独立重算，不信客户端                                                                                                                                            |
| **R7** | **判题双端不一致**（浏览器 showcase 用公开 8 张、服务端用 16 张）                                                   | 学生在 showcase 里通过、在课堂上不过                             | 这是**既有设计**（旧两 Lab 相同）；`stages.ts` 的 `judgeNote` 必须写明「判题图谱含未公开的证件，共 16 张」，UI 的 accuracy 分母显示 `identified/16`                                                                                                  |

---

## 11. 验收清单

```
bun run format:check
bun run lint
bun run typecheck
bun run test:run
bun run build && bun run bundle:check
bunx playwright test tests/e2e/imageCoding.e2e.ts          （单条 spec，不跑全套）
bunx playwright test --config playwright.showcase.config.ts tests/showcase/math.e2e.ts
```

`bun run test:run` 必须覆盖到的断言（缺一不可）：

1. `src/features/image-coding/domain/solvability.test.ts` — 公开 8 张在 1/3/5 关可解，4×4 必撞。
2. `server/judge/image-coding/judge.test.ts` — 16 张（含隐藏）在 1/3/5 关可解；4 关默认表失败但 ≤4 条改动可解；隐藏集恰好 8 张。
3. `src/features/image-coding/lesson/state.test.ts` — 边界夹取、override 配额、改动即清空判定结果。
4. `server/routes/imageCoding.test.ts` — stage 锁、非法体、OCC revision。
5. `src/app/architecture-boundaries.test.ts` 与 `src/app/lint-constraints.test.ts` — 原样通过（证明新 feature 没有越界引用）。
