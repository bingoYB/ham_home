# qwen2.5:0.5b-instruct 小模型兼容模式实测

日期：2026-11-10。已复现“模型返回了文本，但小模型兼容模式仍然分析失败”。生产代码未修改。

## 复现结果

输入是一篇介绍 React 状态管理的中文文章，并提供已有分类 `开发：前端`，开启 `smallModelMode=true`。

| 请求 | 模型原始输出 | 当前处理 |
| --- | --- | --- |
| 标题 | `React 组件状态管理实践` | 通过 |
| 摘要 | 介绍 useState、props、Context 的正文摘要 | 通过 |
| 分类，首次 | `开发：前端` | 因 `：` 被拒绝 |
| 分类，重试 | `开发：前端` | 再次被拒绝 |

479 ms 后，现有 `BookmarkAnalysisService.analyzeBookmark()` 抛出：

```text
分类生成失败，请重试或更换模型。
```

标签请求没有发出，前面成功的标题、摘要也没有作为 `AnalysisResult` 返回。两次分类调用均正常返回非空文本，未发生请求异常。

根因是 `lib/agent/services/bookmark-field-analysis.ts:95` 的分类标点过滤，随后 `:146` 的两次校验都失败，在 `:161` 抛错。这并不是“返回任何文本就直接作为字段值”的实现。

完整输入、提示词、原始响应、耗时及错误见 [edge-results.json](./edge-results.json)。

## 其他样本

第一轮 5 个普通样本最终均成功，包含一次标签格式校验后的重试。连接测试也成功。所有 22 次 SDK 调用均未带 `outputSchema`。

| 样本 | 最终状态 | 总耗时 | 观察 |
| --- | --- | --- | --- |
| 中文 TypeScript 文章 | 成功 | 0.665 s | 标签包含与页面无关的“生活、饮食、预设”，成功不代表内容准确 |
| 中文 HamHome 工具介绍 | 成功 | 144.324 s | 标签反复输出，生成 40,960 token、52,662 字符，最终去重为 6 个标签 |
| 内容很少的首页 | 成功 | 0.325 s | 分类和标签存在无依据扩展 |
| 英文 Git 文章 | 成功 | 146.366 s | 首次标签输出 405 字符整段文章，被拒绝；重试生成 40,960 token、141,086 字符的重复标签，最终通过 |
| 中文家常菜文章 | 成功 | 0.331 s | 正常返回 |

完整记录见 [results.json](./results.json)。这些是人工编写的固定页面样本，不是对用户真实网页的成功率统计。

额外的“已有标签带冒号”样本，在标签生成 30 秒后由测试脚本主动取消，记录为 `TimeoutError`。这个 30 秒限制来自测试防护，不是产品自带超时，不能将其计作已复现的格式校验失败。第一轮每个样本的防护上限为 180 秒，均未触发。

当前 `packages/agent/src/llm/model.ts` 的 `generateText()` 调用未设置 `maxOutputTokens`。此次实际输出表明，小模型重复生成会显著增加等待时间；放宽格式校验本身无法解决请求尚未结束的问题。Ollama 生成日志摘录见 [server-generation.log](./server-generation.log)。

## 环境和测试范围

- Ollama `0.40.16`，macOS arm64，本地 `http://localhost:11434/v1`。
- 模型 `qwen2.5:0.5b-instruct`，Ollama ID `a8b0c5157701`，494.03M 参数，GGUF / Q4_K_M，文件约 397 MB。
- `temperature=0.2`，Chat Completions，小模型兼容模式开启。
- Git HEAD：`85cdbca432c5ff6970999f7298cd0c9a48283e04`；工作区原有其他改动未修改。
- 实际使用项目的 factory、Agent SDK、提示词、Ollama 服务、字段解析器和书签分析服务。仅浏览器配置存储及未使用的分类写入辅助函数被替换。
- 未通过浏览器扩展 UI 操作；未改用户扩展中的 AI 配置；本次结论来自实际模型与分析服务集成测试。
- Vitest 显示通过表示测试脚本已完成采集，不表示全部分析样本成功。模型分析结果以 JSON 中 `cases[].status` 为准。

## 安装记录

`ollama pull` 被本机代理的 fake-IP DNS 解析阻断：下载重定向域名解析为 `198.18.*`，Ollama 拒绝该目标。

随后通过 HTTPS 从同一官方 registry 下载 manifest 和所有模型文件，逐个验证官方 manifest 中的文件大小和 SHA-256，全部通过后写入 Ollama 缓存。未修改系统代理、DNS 或 Ollama 全局配置。模型已出现在 `ollama list`，并实际完成推理。

记录见 [installation.json](./installation.json)、[model-manifest.json](./model-manifest.json)、[environment.json](./environment.json)、[model-info.json](./model-info.json)。

## 重跑

从 `apps/extension` 目录执行普通样本：

```sh
pnpm exec vitest run --config output/ollama-small-model-20261110/vitest.config.ts
```

执行两个补充样本，启用 30 秒测试防护：

```sh
OLLAMA_SUITE=edge OLLAMA_CASE_TIMEOUT_MS=30000 OLLAMA_RESULTS_FILE=edge-results.json pnpm exec vitest run --config output/ollama-small-model-20261110/vitest.config.ts
```

重新运行会覆盖对应 JSON 文件。模型输出存在随机性，单次结果与耗时可能变化。
