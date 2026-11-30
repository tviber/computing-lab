# 分支保护

`main` 是发布分支，`staging` 是集成分支。两者都只接受 PR，不允许直接 push。

## 必需检查

两个分支都要求以下检查通过：

- `checks`：format、lint、typecheck、单元测试、部署脚本和大文件检查
- `commits`：commitlint，仅对 PR 运行
- `e2e-showcase`：纯前端展示版 Playwright
- `e2e-classroom`：校内版 Playwright
- `e2e-base-path`：子路径部署 Playwright

## 规则

`main` 与 `staging` 使用同一组设置：

- Require a pull request before merging（审批数 0，单维护者仓库）。
- Require status checks to pass：上面列出的五项；分支不要求先更新到最新。
- Require conversation resolution before merging。
- 禁止 force push 和分支删除。
- 启用 Include administrators：管理员同样不能绕过。

目标是结束“边推边看”的直推习惯：UI 细节走 PR，让 Vercel/CI 预览先跑一遍。

## 配置方式

在 GitHub 仓库 Settings → Branches 中按上面的列表设置，或用有 admin 权限的 `gh` 执行：

```sh
repo=tviber/computing-lab
for branch in main staging; do
  gh api --method PUT "repos/$repo/branches/$branch/protection" --input - <<'JSON'
{
  "required_status_checks": {
    "strict": false,
    "contexts": ["checks", "commits", "e2e-showcase", "e2e-classroom", "e2e-base-path"]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": false,
    "require_code_owner_reviews": false,
    "required_approving_review_count": 0
  },
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
JSON
done
```

`commits` job 只对 `pull_request` 事件运行，因此 PR 里必须带 commitlint 工作流。
首次配置时检查名可能显示为 expected，等 PR 跑过一轮后生效。
