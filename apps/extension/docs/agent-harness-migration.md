# AI 助手迁移到 pi-web-harness

本文记录 HamHome 扩展的 AI 能力从自带的 `@hamhome/agent`（基于 Vercel AI SDK）迁到
pi-web-harness（`@pi-web-harness/*`，基于 pi-agent-core 与 pi-ai）的方案、数据迁移和已知限制。
用户能做的事和能看到的东西保持不变，只换底层引擎。

## 1. 目标形态

| 部分 | 迁移前 | 迁移后 |
| --- | --- | --- |
| 全局助手（多轮对话 + 工具） | `GlobalAgentService` 在 background，UI 每 300ms 轮询进度 | `startExtensionHost` 在 background 运行 agent，页面和网页内面板通过端口订阅事件 |
| 一次性命令（书签分析、剪藏、翻译、分类生成、标签页整理、分组建议） | `createExtensionAgent()` + `agent.commands.run` | 在 host 注册的 `defineTask`，调用方用 `client.tasks.run` |
| 模型配置 | `sync:aiConfig`（API Key 明文同步）+ `local:aiProviderConnections` | harness 的 provider 注册表；Key 加密存在本机 vault，不再同步 |
| 对话记录 | IndexedDB `hamhome-global-agent` | harness 数据库 `hamhome-agent`（会话、消息、运行状态） |
| 语义搜索 / Embedding | `@hamhome/agent` 的 `createEmbeddingClient`（AI SDK） | 留在 HamHome，改为自己的 fetch 客户端（不依赖 AI SDK） |

## 2. 步骤

1. 依赖：`apps/extension` 从 npm 安装 `@pi-web-harness/*` 1.0.0
   （adapter-webextension、runtime-host、client、model-pi-ai、ui-react、protocol）。
   Vite 对 `react`/`react-dom` 去重，保证只有一个 React。
2. background：`lib/agent/host/` 组装 `startExtensionHost`：
   - provider 注册表：`openai-compatible`、`anthropic-compatible`、`openai-responses`、`azure-openai` 四种 kind；
   - 36 个工具改为 `HostTool`，`label` 随语言切换；
   - `toolPolicy`：`riskLevel: "high"` 的工具 `ask`，单条“更新稍后读”例外放行；
   - `approvalPrompt`：沿用原来的可读描述（标题、目标、后果、是否破坏性）；
   - `approvalTimeoutMs: 120_000`、`maxTurns: 10`、`temperature: 0.2`、按语言生成的 `systemPrompt`、默认 compaction；
   - `contentClients: true`（保留默认拒绝列表：网页内不能改 provider、Key、默认模型），A2UI 不开启；
   - 一次性命令全部注册为 task。
3. 一次性命令：`lib/agent/services/*` 保留业务逻辑（缓存、分类匹配、结果规整），只把模型调用换成
   `client.tasks.run`。background 内用 host 自带的 client，扩展页面用 `connectExtensionClient()`，
   content script 仍经 background RPC。
   - 整页分析：`outputSchema`；小模型模式下逐字段请求，用 `parse` + `retries: 1` + `retryPrompt` + `maxTokens`；
   - 小模型模式下带 schema 的任务用 `outputMode: "text"`（schema 进系统提示，再解析文本）；
   - 图片剪藏：图片作为 task prompt 的 image part 发送。
4. 模型设置页：保留 HamHome 自己的“设置 → AI”页面（预设 provider、Key、Base URL、模型、测试、拉取模型列表），
   背后改为 `client.providers.*` / `client.models.*`。Key 输入框只写不读，并明确提示“Key 只保存在本设备，不再跨设备同步”。
5. 对话 UI：`GlobalAgentLauncher` 改为包裹 `@pi-web-harness/ui-react` 的 `Chat`：
   - 收起态仍是 HamHome 自己的输入条；展开后外框、头像、关闭按钮沿用 HamHome 样式（`slots.headerActions`、`slots.emptyState`）；
   - 审批卡片用 `renderers.approval` 画成原来的样子（含超时提示，按钮在 400ms 后才可点）；
   - 回答下方的“参考书签”和推荐操作用 `slots.afterAnswer`，数据来自工具的 `shareDetails`；
   - 头像状态（工作中 / 报错 / 休眠）由 `onStateChange` 驱动；
   - Tailwind 通过 `styles` 注入，主题色通过 `tokens` 的 `var(--background)` 等跟随 HamHome 的亮/暗主题；
   - 网页内书签面板用 `connectContentClient()`，面板关闭时断开；面板列表按助手最新回答的来源过滤。
6. 数据迁移（见第 4 节），一次性，在 background 启动时执行。
7. 删除旧引擎（见第 3 节），更新测试与 e2e。
8. 检查：lint、typecheck、单测、Chrome 与 Firefox 构建、用真实模型在浏览器里跑一次对话 + 一次工具审批 + 一次 task。

## 3. 文件去向

| 原文件 | 迁移后 |
| --- | --- |
| `packages/agent/**`（`@hamhome/agent`，18 个 AI SDK provider、MCP SDK） | 删除 |
| `lib/agent/factory.ts`、`sdk-providers.ts` | 删除；由 `lib/agent/host/*` 与 `lib/agent/client.ts` 取代 |
| `lib/agent/provider-config.ts` | 保留预设表与 embedding 规则，新增“预设 → harness provider profile”的映射 |
| `lib/agent/services/global-agent-service.ts` | 删除；对话由 harness 运行，系统提示移到 `host/system-prompt.ts` |
| `lib/agent/services/chat-search-session-store.ts` | 删除；会话由 harness 存储，搜索状态放进 `ToolContext.data` |
| `lib/agent/services/process-step-recorder.ts`、`turn-progress.ts` | 删除；过程步骤由对话记录里的工具卡片展示 |
| `lib/agent/services/tool-approval-service.ts` | 拆成 `host/tool-policy.ts`（何时询问）与 `host/approval-prompts.ts`（怎么描述） |
| `lib/agent/services/agent-config-service.ts` | 删除；连接测试和模型列表改用 `client.providers.test` / `client.models.list` |
| `lib/agent/services/{bookmark-analysis,bookmark-field-analysis,small-model-bookmark-analysis,clip-analysis,translation,category-generation,tab-triage-agent}-service.ts` | 保留业务逻辑，模型调用改为 task |
| `lib/agent/tasks/*.ts`（新） | 各一次性命令的 `defineTask` |
| `lib/agent/tools/*.ts` | 改为 `HostTool`；`chat-search-tools` 的会话状态改存 `ToolContext.data` |
| `lib/agent/skills/hamhome-feature-skill.ts` | 保留功能文档；skill 机制换成 `read_hamhome_guide` 工具 + 系统提示 |
| `lib/services/tab-group-rule-service.ts` 的 AI 部分 | 改为 task |
| `lib/embedding/embedding-client.ts` | 改用新的 `embedding-http.ts`（fetch 调 OpenAI 兼容 / Google / Azure 的 embedding 接口） |
| `lib/services/background-service-server.ts` 的 `globalAgent*` 方法 | 删除 |
| `hooks/useGlobalAgent.ts`、`useAgentTurnProgress.ts`、`useAgentScrollFollow.ts` | 删除；由 `Chat` 与 `useAgentChat` 取代 |
| `components/agent/GlobalAgentLauncher.tsx` | 包裹 `Chat` |
| `components/agent/AgentApprovalCard.tsx` | 改为 `renderers.approval` |
| `components/agent/AgentSessionPicker.tsx` | 删除；用 `Chat` 自带的会话列表 |
| `hooks/useAIConfig.ts`、`components/options/AITab.tsx` 等 | 改为调用 `client.providers` / `client.models` |
| `utils/global-agent-session.utils.ts` 及相关类型 | 删除 |

## 4. 数据迁移

在 background 启动时执行一次，标记写在 `local:aiHarnessMigration`：

1. 读取 `sync:aiConfig`（当前 provider）和 `local:aiProviderConnections`（切换前记住的其他 provider）。
2. 每个有配置的预设写成一个 harness provider（id 即预设名，如 `openai`、`deepseek`）：
   - 大多数预设与自定义 → `openai-compatible`，沿用 Base URL；
   - `apiMode: "responses"` → `openai-responses`；
   - Anthropic → `anthropic-compatible`，去掉 HamHome 自己补上的末尾 `/v1`；
   - Google → 其 OpenAI 兼容端点 `…/v1beta/openai`；
   - Azure → `azure-openai`，`…/openai` 补成 `…/openai/v1`，模型名即部署名；
   - 原来的模型写进 profile，当前 provider 的模型设为默认模型。
3. 有 Key 的写进 vault（`providers.setCredential`，AES-GCM 加密保存在本机 IndexedDB），然后从 `sync:aiConfig` 和 `local:aiProviderConnections` 删除 `apiKey`（其他字段保留，切换 provider 时仍用来恢复地址和模型）。
   之后若同步配置里又出现 `apiKey`（旧版本设备写入，或测试数据），background 同样把它移入本机 vault 并从同步配置删除（`applyAISettings`）。
   删除 Key 要把配置读出再写回，扩展存储没有“比较后写入”：若读写之间有新的写入（设置页、其他设备），会被覆盖。
   因此写回后查看这次写入替换掉的值（变更事件的旧值），不是刚读到的那份就把它写回去（`storeWithoutKey`）。
4. `sync:aiConfig` 里保留非机密字段（provider、Base URL、模型、温度、开关、预设标签等）。
   这样另一台设备更新后，同一迁移会从同步来的字段建好 provider，用户只需在那台设备上重新填一次 Key。
5. 迁移失败不会删任何东西，下次启动再试。

**Key 不再跨设备同步。** 设置页的 Key 输入框下方和发布说明都会写明。
仍停留在旧版本的其他设备，会在这台设备迁移后读不到 Key，需要更新或重新填写。
Embedding 的 Key 不在本次范围内，仍按原方式保存。

**对话记录：从新开始，不导入。** 原因：
- harness 没有导入会话的接口，只能直接写它内部的 IndexedDB 记录格式（schema v4），这些格式随 harness 版本变化，属于脆弱做法；
- 旧记录里的工具调用是 AI SDK 的消息格式，过程步骤、来源等元数据在 harness 里没有对应位置，导入后也无法完整显示；
- 旧会话主要是检索书签的临时问答，价值有限。

旧数据库 `hamhome-global-agent` 原样保留、不删除，将来 harness 提供导入接口时可以再导入。发布说明会写明“升级后助手的历史对话不再显示”。

## 5. harness 做不到或需要注意的

- 对话历史导入：见上，harness 缺少 `sessions.import`。
- 工具 `label` 在 run 开始时读取；HamHome 切换语言后，已开始的 run 仍用旧语言的标签。
- 小模型模式和本地模型批量分析的 `maxTokens` 依赖端点遵守输出上限。harness 按 OpenAI 的新写法发送 `max_completion_tokens`，Ollama 会直接忽略它，
  回答一旦重复就停不下来；所以对 OpenAI、Azure 以外的服务改发 `max_tokens`（`harness/adaptive-fetch.ts`）。
- harness 需要 `AbortSignal.any`：Firefox 最低版本从 109 提到 128（ESR），Chrome 加 `minimum_chrome_version: 116`。
- `@pi-web-harness/*` 以 `^1.0.0` 从 npm 安装。迁移期间曾用 `link:` 指向本机检出目录，1.0.0 发布后已改掉。
- 任务输出校验失败（`INVALID_TASK_OUTPUT`）的原因只在英文错误消息里（`Task "…" returned an invalid result: <原因>. Model reply: …`）。
  HamHome 从消息里截取原因显示给用户，`Model reply:` 部分仍是英文；harness 若在错误上给出结构化的原因字段会更稳。
- 模型能否读图：harness 会读端点 `/models` 里的图片字段（`architecture.input_modalities`、`input_modalities`、`supports_vision`、
  `capabilities.vision`、`capabilities.image_input`），但 OpenAI、DeepSeek、智谱、Moonshot、SiliconFlow 的 `/models` 都不给这些字段。
  没有字段时 harness 按只读文字（`input: ["text"]`）处理，pi-ai 发送前把图片换成文字占位，模型没看到图也照常回答，不报错。
  harness 缺的是“不知道能否读图”这一状态。所以 HamHome 在 profile 里给每个模型声明 `input: ["text", "image"]`（profile 的声明覆盖端点列表）：
  图片照常发出，不支持的模型由服务端拒绝，`isVisionUnsupportedError` 转成 `CLIP_IMAGE_VISION_UNSUPPORTED`（与迁移前一致）。
  副作用：端点明确说只读文字的模型也被覆盖，结果同样是服务端报错。
- `@pi-web-harness/ui-react` 的输入框按内容自动调整高度，只在内容变化时测量；在 `display: none` 的容器里测量会得到约 2px，显示后不会恢复。
  HamHome 收起助手窗口时改用 `visibility: hidden` + `inert`，保持布局，打开时尺寸正确。
  `Chat` 的根节点用 `all: initial` 重置样式，不继承外层的 `visibility`，收起后仍会画出来，所以还要加 `opacity: 0`。
- `azure-openai` 只走 Responses API；老的 Chat Completions 部署需要用自定义 OpenAI 兼容地址。
- 体积：background 增加约 431 KB（gzip 约 180 KB）。主要来自 pi-ai 打包的官方 OpenAI / Anthropic SDK：
  只打包四种模型接入就有约 770 KB（gzip 196 KB），只保留 OpenAI 兼容一种也有约 499 KB（gzip 120 KB）；host 本身约 150 KB（gzip 47 KB）。
- 设置变更是异步应用到 harness 的：background 按写入顺序依次应用 `sync:aiConfig` 和 `sync:aiEndpoints`，并在 `local:aiStatus.endpoint` 写出当前生效的地址。
  一次性任务会先等已收到的变更应用完；对话不等，改完地址后立刻（约百毫秒内）发出的消息可能仍用旧地址。e2e 的 `pointAiConfigToMock` 会等 `endpoint` 生效。
  `aiStatus` 的刷新互不重叠（`createAIStatusRefresher`）：刷新进行中又收到变更时，结束后再读一次，旧的读取结果不会覆盖新的。

## 6. 验证结果

- 单元测试 85 个文件 / 662 个用例通过；`tsc --noEmit` 通过；Chrome、Firefox 构建通过。
- `pnpm lint` 只有 `apps/web` 的 `next lint` 失败（Next 16 已移除该命令，main 上同样失败）；扩展本身没有 lint 任务。
- e2e（Chromium）全量 89 个通过，2 个按环境变量跳过（WebDAV 账号、桌面自动分组）。
  助手、AI 设置、页内保存、小模型模式等用例已按新界面和“Key 不进同步存储”更新。
  另修了两个与时序有关的旧用例：画廊用例改为直接滚动画廊的滚动容器（卡片可能在滚动中被卸载）；
  拼音搜索用例在移动鼠标前先等边缘按钮挂载（与其他面板用例一致）。
- 浏览器实测（Chrome 155 通过 CDP 加载扩展，Firefox 159 通过远程调试协议安装临时附加组件），
  先用脚本化的 OpenAI 兼容模拟端点，再用真实模型（OpenAI 兼容网关）各跑一遍，全部通过：
  - Chrome（7 项）：Key 进入 vault 且离开同步存储；扩展主页对话、一次工具确认后执行删除；
    页内保存的书签分析任务；页内书签面板（content-script 客户端）打开、对话、一次工具确认后执行删除。
  - Firefox（5 项）：同上，但不含扩展主页的对话和确认（Playwright 无法驱动 Firefox 的 `moz-extension://` 页面），
    Firefox 的扩展主页只有构建，没有实测。

## 7. 迁移之后的变化

- **多个端点**：一个服务商可以有多个端点，每个端点对应一个 harness provider，id 是端点 ID（`<provider>` 或 `<provider>-<随机后缀>`），
  不再总是预设名。默认端点仍保存在 `sync:aiConfig`，旧版本的设备照常使用；其他端点和各功能的模型在 `sync:aiEndpoints`。
- **按功能选模型**：harness 的 task 可以在 `prepare` 里返回 `model`，HamHome 用它给每个 task 指定场景对应的模型（`harness/task-models.ts`）。
- **对话里选模型**：用 `Chat` 自带的 `modelPicker`。1.0.0 的选项显示为 `<provider id> / <模型>`；显示端点名称需要 harness 在模型信息里带上服务商名称。

数据结构、场景和批量分析见 `docs/components.md` 的 config-storage 与 Agent Services。
