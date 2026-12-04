# 计算实验室

[![CI](https://github.com/tviber/computing-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/tviber/computing-lab/actions/workflows/ci.yml)

六个可以直接在浏览器里动手的计算机科学实验。学生不需要账号，打开实验就能开始。
进度保存在本机浏览器，教师也可以选择部署带账号、班级和判题记录的校内版。

| 实验                                         | 学生会解决的问题                                                            |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| [实现 ALU](src/features/calculator)          | 从导线和逻辑门开始，搭出半加器、全加器、加减乘法器，最后完成一台 4 位计算器 |
| [解码侦探](src/features/decoding)            | 从字符编码、二进制分组一路追到 BMP 文件头、像素位平面和坏掉的 decoder       |
| [设计餐馆系统](src/features/lunch-shift)     | 用队列、优先级和自动化规则安排两口灶，让午市和晚高峰跑顺                    |
| [统计基础](src/features/stats-foundations)   | 拟合奶茶销量、核对天气预报、估计硬币概率，再从直线走到 Sigmoid              |
| [逻辑回归](src/features/logistic-regression) | 绕过短信过滤器、手动调权重、训练分类器，再检查模型会在哪些地方出错          |
| [极限传图](src/features/image-coding)        | 在 256 比特预算内完成采样、降采样、调色板、颜色映射和宽高分配               |

实验按短关卡推进。每关有可观察的输入和结果，本地判题通过后进入下一关。
逻辑回归另有三个推导 Bonus。校内课堂版里，极限传图默认由管理员按班级开放。

## 快速开始

需要 [Bun](https://bun.sh/) `>=1.4.5 <2.0.0`：

```sh
bun install --frozen-lockfile
bun run dev
```

打开终端里显示的本地地址即可。`postinstall` 会把固定版本的 Pyodide
同步到 `public/vendor/`。餐馆实验的 Python 规则在浏览器内运行，不需要模型服务。

构建静态站点：

```sh
bun run build
bun run vite preview
```

把 `dist/` 放到任意支持 SPA history fallback 的静态托管服务即可。仓库自带
[`vercel.json`](vercel.json) 和 [部署说明](docs/deployment.md)。

## 两套运行方式

|          | 默认展示版                         | 校内课堂版                                    |
| -------- | ---------------------------------- | --------------------------------------------- |
| 账号     | 不需要                             | 管理员、教师、学生                            |
| 数据     | 当前浏览器的 `localStorage`        | SQLite、Node API                              |
| 判题     | 公开练习数据                       | 服务端隐藏用例                                |
| 已有功能 | 六个实验、草稿保存、重置、提示记录 | 另含班级、实验可见性、教师看板、任务单和批改  |
| 构建命令 | `bun run build` → `dist/`          | `bun run build:classroom` → `dist-classroom/` |

两套版本共用实验组件、领域计算和判题函数。默认构建不会加载认证、班级路由、
API 客户端或服务端代码，详细边界见 [架构说明](docs/architecture.md)。

### 启动校内版

需要 Node 26（见 [`.node-version`](.node-version)）和一个可写的 SQLite 目录：

```sh
bun install --frozen-lockfile
node server/db/seed.ts

# 终端 1：API，默认 http://localhost:8788
bun run dev:server

# 终端 2：校内前端
bun run dev:classroom
```

种子账号只用于本地演示。部署时通过 `LAB_ADMIN_PASSWORD`、`LAB_TEACHER_PASSWORD`、
`LAB_DB_PATH` 等环境变量配置真实凭据和数据库路径，完整清单见
[`.env.example`](.env.example)。生产构建和启动方式：

```sh
bun run build:classroom
bun run build:server
bun run start:server
```

## 技术栈

- SolidJS、Vite 和 TypeScript 构建前端，产物输出到 `dist/`
- Hono、Node.js `node:sqlite` 和 SQLite 提供可选课堂 API
- Pyodide 在 Web Worker 中执行餐馆规则和 Python 代码题
- Vitest 覆盖前端与 Node 代码，Playwright 检查展示版和校内版的关键流程

仓库保持单一 Vite package，不拆分 workspace。实验代码按
`src/features/<lab>/{domain,lesson,ui}` 组织。领域计算和课程状态不依赖页面或 HTTP。

```text
src/
  app/          路由、展示版与课堂版宿主
  features/     六个实验及其领域逻辑、课程状态和界面
  shared/       认证、API、布局、实验运行时等有真实消费者的基础设施
  design/       全局设计 token 与基础样式
server/         可选课堂 API、SQLite、隐藏判题数据
docs/           架构、部署、测试与历史决策
tests/          Playwright 端到端测试
```

## 开发检查

提交前运行完整检查：

```sh
bun run format:check
bun run lint
bun run typecheck
bun run test:run
bun run test:meta
bun run build
```

修改浏览器路由、认证、API/持久化边界或完整用户流程时，再运行一个相关的
Playwright spec。完整的 `bun run test:e2e` 留给 CI 或发布验证。

Agent 日常迭代可运行 `bun run check:fast`，它会检查改动文件、执行增量类型检查和相关测试。
ESLint 规则测试通过 `bun run test:meta` 单独运行，CI 会运行它。
提交前 Hook 使用 `bun run check:fast -- --staged` 检查暂存快照。

测试分为三个 Vitest project：

- `app` 运行需要 jsdom 的 UI 测试
- `node` 运行服务端、脚本与纯 domain/lesson 测试
- `meta` 运行 ESLint 架构规则测试

新测试必须放进对应 glob，否则不会被执行。部署脚本可用 `bun run test:deploy`
和 `bun run test:caddy` 单独验证。

## 部署

- 静态展示版：发布 `dist/`。构建时可用 `VITE_BASE_PATH` 指定子路径
- 校内版：发布 `dist-classroom/`、`dist-server/` 和 SQLite 数据目录
- 发布步骤、反向代理、可选 SSH 发布模板：[`docs/deployment.md`](docs/deployment.md)
- 数据库升级边界与迁移规则：[`docs/database-migrations.md`](docs/database-migrations.md)
- 历史设计稿与调研记录：[`docs/archive/`](docs/archive/README.md)，不作为现行契约

## 参与开发

从 `staging` 切出功能分支，使用 Conventional Commits，PR 合并回 `staging`。
`main` 与 `staging` 都受分支保护。运行 `bun run hooks:install` 启用提交前快检与提交信息检查。
模型权重和超过 2 MiB 的文件不进入主库。

更完整的流程见 [`CONTRIBUTING.md`](CONTRIBUTING.md)，分支保护规则见
[`docs/branch-protection.md`](docs/branch-protection.md)。
