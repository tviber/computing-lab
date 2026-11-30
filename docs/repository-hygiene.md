# 仓库体积与大文件

## 现状

2026-11-30 的测量结果：

- `.git` 约 68 MiB，pack 约 32.5 MiB。
- 历史最大的 blob 是 22.9 MiB 的
  `public/vendor/models/Xenova/bge-small-zh-v1.5/onnx/model_quantized.onnx`。
  它在 `e9e22b1`（#222）从 HEAD 删除，但仍留在历史里。
- 当前 HEAD 没有超过 1 MiB 的 tracked 文件；Pyodide 运行时由 `postinstall`
  同步到 `public/vendor/`，本身不入库。

需要复核时运行：

```sh
git count-objects -vH
git rev-list --objects --all |
  git cat-file --batch-check='%(objecttype) %(objectname) %(objectsize) %(rest)' |
  awk '$1=="blob" && $3>1048576 {printf "%.1f MiB %s\n", $3/1048576, $4}' |
  sort -rn | head -20
```

## 规则

- 单个 tracked 文件不超过 2 MiB。
- 模型权重（`.onnx`、`.safetensors`、`.gguf`）、训练数据、录屏和生成的二进制包不入库。
- 需要随站点发布的大资源使用 GitHub Release asset、对象存储或部署机上的文件；
  构建时下载并校验哈希，不要提交进 Git。
- 本地调试材料放在 gitignored 的 `local/`。
- `bun run check:large-files` 在 CI 的 `checks` job 中运行；`public/vendor/models/`
  和常见权重后缀也已加入 `.gitignore`。

当前体积还不需要重写历史。重写会让所有克隆、fork、PR 和 commit hash 失效，
必须协调所有协作者重新克隆，因此只在体积明显影响日常操作时安排：

1. 冻结写入并备份 `git bundle`。
2. 用 `git filter-repo --path <large-path> --invert-paths` 清理。
3. 强推所有长期分支，通知协作者重新克隆。

不要为了回收空间反复执行 `git gc --aggressive`；它只重新打包，不会删除仍可达的历史对象。
