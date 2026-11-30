# 知识点证据与掌握判定

这份文档记录「一次过关是否代表掌握」这条线在代码里的落点：知识组件（KC）目录、
判题证据、尝试与提示记录，以及教师端的分组报告。

## 为什么需要它

原来的记录只有 `submissions.passed`。一个学生第一次提交就过、另一个学生第六次才过，
在教师看板上都是同一个勾。判题器返回的 `testSummary` 里其实已经有分项信息
（`parts`、`categories`、`accuracy`），但没有被归到「哪个概念」上，也没有被留存成
可以按班聚合的证据。

## 知识组件（KC）

KC 是「可以从一组相关任务的表现推断出来的一个习得单元」（Koedinger, Corbett &
Perfetti, 2012）。每个实验在自己的 domain 里声明：

```
src/features/<lab>/domain/knowledgeComponents.ts
```

导出 `KcCatalog`：

- `stages: StageKnowledgeClaim[]` —— 每关 2–4 个 KC，`id` 形如 `<lab>.<kebab-case>`；
- `evidenceFor(stageIndex, judgment)` —— 把一次判题结果折算成 `KcEvidence[]`。

判题结果仍是唯一事实来源。`evidenceFor` 只读取判题器已经算出来的字段
（`testSummary.parts`、`testSummary.categories`、`accuracy`、`report` 等），不重新判题。
拿不到分项时就退化成整关口径，并在 `detail` 里写明「整关通过 / 未细分」——不编造比例。

`src/shared/lab/knowledge.ts` 只放类型和纯函数（`evidenceFromParts`、`masteryOf`），
和 `judging.ts` 同层；具体某关考什么，留在 feature 的 domain 里。

## 一次提交记录什么

`submissions` 新增两列（迁移 v30）：

| 列            | 含义                                                           |
| ------------- | -------------------------------------------------------------- |
| `attempt_no`  | 该生在该关的第几次提交，1 起。历史数据按 `submitted_at` 回填。 |
| `kc_evidence` | `KcEvidence[]` JSON，这次提交对每个 KC 的证据。                |

提示单独成表 `hint_events`（`project_id, stage_index, level, opened_at`）。提示是事件，
不是草稿字段：它不该被自动保存覆盖，也不该在重置草稿时消失。

写入点是 `insertSubmission`；判题器把自己完整的结果传给 `judgeEvidence(labId, stage, result)`，
所以 `image-sampling` 的 `accuracy`、`lunch-shift` 的 `report` 都能进证据，而不只是 `testSummary`。

## 掌握判定

`masteryOf(evidence, { attempts, hintsOpened })`：

| verdict   | 条件                               | 教师看到的标签 |
| --------- | ---------------------------------- | -------------- |
| `gap`     | 至少一个 KC 不是 `demonstrated`    | 未掌握         |
| `shaky`   | 全部达成，但提交 ≥3 次或提示 ≥2 次 | 勉强通过       |
| `secure`  | 全部达成，且提交 ≤2 次、提示 ≤1 次 | 掌握           |
| `unknown` | 没有证据（旧提交）                 | 无记录         |

这是课堂信号，不是心理测量结论。一个班几十人，跑不出稳定的 IRT 参数；这里的阈值
只用来把「秒过」和「磨过去」分开，让教师知道该找谁谈。

## 学生端

`StageBrief` 接受 `attempts` 后改为逐条解锁提示：第一条始终可见，之后每失败一次
多解锁一条。未接线 `attempts` 的实验保持原行为（全部可见）。

每次展开提示调用 `project.recordHint(stage, level)`，本地先加计数，再尽力上报
`POST /api/classes/:classId/labs/:labId/hint`。上报失败不阻塞阅读。

本地计数按**已打开过的 level 集合**去重，而不是取最大 level：学生跳过第 1 条直接
打开第 2 条，是「看了一条提示」，不是两条。服务端返回的 `hintsOpened` 更准，回来
后直接覆盖本地值（切换班级/实验后的迟到响应按 `contextSeq` 丢弃）。已通过的关卡
不再上报（逻辑回归的提示保留可见，供复盘）。

`level` 的合法范围是 `MAX_HINT_LEVEL`（`src/shared/lab/knowledge.ts`，当前 12），
课堂路由、浏览器运行时、`recordHint` 三处用同一个常量，超出即 400 / 本地异常。

本地优先运行时（`localRuntime`）写同样的记录：`attempts`、`hintLevels` 存在
`localStorage` 的 project 里，判题返回同样的 `attemptNo` / `kcEvidence` / `hintsOpened`。

## 教师端

`GET /api/classes/:classId/dashboard/study?lab=` 返回按 KC 聚合的卡点：

```
{ students, hintTotal, kcs: [{ kc, label, stageIndex, mastered, gaps: [
  { name, studentNo, status, detail, attempts, hints, mastery }
], shaky: [
  { name, studentNo, status, detail, attempts, hints, mastery }
] }] }
```

`gaps` 是最近一次没达成的学生，`shaky` 是达成了但靠多次提交或提示才通过的。
两者分开列，因为「没过」和「过了但不像掌握」需要不同的处理；把 `shaky` 折进
`mastered` 会让最该看的那批人从报告里消失。`mastered` 只数干净通过的人。

`hints` 是**不同提示的条数**（`COUNT(DISTINCT level)`），不是展开次数：反复折叠
同一条提示不该让人看起来更需要帮助。只看**判题那一刻之前**打开的提示——
通关后回头翻提示是复盘，不是求助，不该把「掌握」改写成「勉强通过」。
被重置的关卡会同时删掉 `hint_events`，否则重开一关、一次过关仍会因为旧提示记成 shaky。
`hintTotal` 是全班提示展开总次数，不做这个时间过滤，用来判断整体求助行为的量。

只取每位学生每关的**最新一次**提交（按 `attempt_no` 最大值），按卡住人数降序。
看板在完成矩阵下方渲染「知识点卡点」面板，先显示概念，再显示名字。

## 边界与未做的事

- 判题效度：隐藏用例通过仍可能只是「凑答案」。迁移题（换场景考同一个 KC）没有做。
- 外环与间隔复习：解锁仍是单次通过，没有按掌握度插入复习关。
- 上报范围：只在本地与班级数据库内，没有 xAPI 导出，也没有跨设备合并。
- 未成年人数据：提示与尝试记录属于学习行为数据；当前只存必要的计数和 KC 状态，
  不存提示正文与停留时长。集中上报前需要先确认同意流程。
- 冷启动：KC 目录是手写的，新增关卡若忘记标注，报告里就少一行，不会报错。
