# Release notes draft: assistant on pi-web-harness

Draft for the release that ships the agent migration (see `docs/agent-harness-migration.md`). Merge into the version's notes when it is cut.

## 中文

### 重要变化
- **AI 服务的 API Key 不再随浏览器同步。** 升级后，Key 会加密保存在当前设备的浏览器中，不再写入浏览器账号的同步存储。服务商、地址和模型等设置仍会同步；在其他设备上使用 AI 功能时，需要在该设备的设置页重新填写一次 API Key。
- 尚未升级的其他设备会在任一设备升级后失去同步来的 API Key，升级后在该设备重新填写即可。
- 助手的对话记录从新版本开始重新记录，升级前的会话不再显示。
- 最低浏览器版本：Chrome / Edge 116，Firefox 128。

### 改进
- 助手改用新的对话引擎：回答实时显示，可随时停止；删除、归档等操作仍需在对话中确认，2 分钟未确认自动取消。
- 设置页的「测试连接」会说明失败原因，例如无法连接、Key 无效、模型不存在或跨域请求被拒。
- API Key 输入框只写不读：保存后不再显示，可随时清除。

---

## English

### Important changes
- **AI provider API keys no longer sync between devices.** After the update, keys are stored encrypted in this browser on this device and are no longer written to your browser account's synced storage. The provider, address and model still sync; to use AI features on another device, enter the API key once in that device's settings.
- Other devices that have not updated yet lose the synced API key as soon as one device updates; enter it again there after updating.
- The assistant's chat history starts fresh with this version; conversations from before the update are no longer shown.
- Minimum browser versions: Chrome / Edge 116, Firefox 128.

### Improvements
- The assistant runs on a new chat engine: answers stream in and can be stopped at any time; deleting, archiving and similar actions still ask for confirmation in the chat and are cancelled after 2 minutes without an answer.
- "Test connection" in settings now says why it failed, such as an unreachable address, an invalid key, an unknown model or a refused cross-origin request.
- The API key field is write-only: a saved key is not shown again and can be cleared at any time.
