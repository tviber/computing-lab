# 参与开发

## 环境

使用 Bun `>=1.4.5 <2.0.0`，Node 版本见 `.node-version`：

```sh
bun install --frozen-lockfile
bun run hooks:install
```

`hooks:install` 将 `core.hooksPath` 指向仓库内的 `.githooks/`，提交前检查暂存快照，
并用 commitlint 检查提交信息。不要用 `--no-verify` 绕过；确需紧急提交时，在 PR 里说明。

## 分支与发布

- 从最新 `staging` 切出 `codex/<topic>` 或 `fix/<topic>`。
- 功能 PR 的目标分支是 `staging`；`staging` 通过 PR 合入 `main`。
- `main` 与 `staging` 都受分支保护：禁止直接 push 和强推，合并前必须通过必需检查。
  配置细节见 [docs/branch-protection.md](docs/branch-protection.md)。
- 一个 PR 只做一件事。跨实验的大改动请拆成多个 PR，或在描述里写清验证顺序。

## 提交信息

使用 Conventional Commits：

```text
<type>(<scope>): <subject>
```

允许的 `type`：

- `feat`：新功能或新关卡
- `fix`：修复缺陷
- `docs`：只改文档
- `style`：格式、空白、无行为变化的样式
- `refactor`：不改变行为的重构
- `perf`：性能优化
- `test`：测试
- `build`：构建、依赖、工具链
- `ci`：CI 配置
- `chore`：其他维护工作
- `revert`：回滚提交

`type` 与 `scope` 使用英文小写；`subject` 可以用中文或英文，但一条提交只用一种语言，
不要中英混排。示例：

```text
feat(decoding): 用偏移积木重建第六关
fix(lunch-shift): keep the queue stable when a stove finishes twice
docs(repo): document the 2 MiB asset budget
```

commitlint 会检查类型、标题长度和空 subject；合并提交自动忽略。
本地可用 `bun run lint:commits` 检查 `origin/staging..HEAD`。

## 大文件

模型权重、checkpoint、数据集、录屏和其他超过 2 MiB 的二进制文件不进入主库。
需要随站点发布的大资源放到 GitHub Release asset、对象存储或部署机，本地调试文件放进
gitignored `local/`。`bun run check:large-files` 在 CI 中执行，规则与历史体积说明见
[docs/repository-hygiene.md](docs/repository-hygiene.md)。

## PR 检查

提交 PR 前：

```sh
bun run format:check
bun run lint
bun run typecheck
bun run test:run
bun run build
```

涉及浏览器路由、认证、API/持久化边界或完整用户流程时，再跑一个相关 Playwright spec。
PR 描述里写清改动、验证命令和仍未覆盖的风险。
