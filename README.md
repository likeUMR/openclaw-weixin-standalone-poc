# Weixin Standalone Agent POC

一个最小的微信文本 Agent 验证项目，目标是把 `openclaw-weixin` 的核心文本能力移植成独立后端，不依赖 OpenClaw 宿主运行。

当前支持：

- 扫码登录并保存 bot token。
- 长轮询接收微信私聊文本消息。
- 将用户消息交给自定义 `handleMessage()` 处理。
- 自动回复文本消息。
- 后端主动发送文本消息，适合定时任务、告警、日报等场景。
- 本地模拟网关，用于不扫码也能测试协议闭环。

暂不支持：

- 图片、文件、视频、语音等媒体消息。
- 群聊语义。
- OpenClaw 的 session routing、权限配对和完整 agent runtime。

## Quick Start

需要 Node.js 18+。

```bash
npm install
```

本项目目前没有第三方运行依赖，`npm install` 主要用于生成常规 Node 项目的安装状态。

## 1. 本地协议测试

启动本地模拟网关：

```bash
npm start
```

运行 API smoke test：

```bash
npm run test:api
```

运行独立客户端闭环测试：

```bash
npm run test:standalone
```

测试链路：

```text
debug inject -> getupdates -> standalone client -> custom handler -> sendmessage -> debug sent
```

## 2. 扫码登录真实微信 Bot

```bash
npm run weixin:login
```

终端会输出一个微信扫码 URL。扫码确认后，账号凭证会保存到：

```text
data/weixin/accounts.json
```

`data/` 已在 `.gitignore` 中忽略，不要提交这些凭证。

## 3. 启动自定义 Agent

```bash
npm run weixin:start
```

如果本地保存了多个账号：

```bash
npm run weixin:start -- --account <accountId>
```

收到微信文本消息后，程序会调用 [src/custom-agent.js](./src/custom-agent.js) 中的：

```js
async function handleMessageWithYourAgent(message) {
  return `Echo from custom agent: ${message.text}`;
}
```

把这个函数替换成你自己的 agent 调用即可。

推荐输入输出约定：

- 输入：`{ from, text, items, contextToken, raw, reply }`
- 返回字符串：自动作为文本回复发送。
- 返回 `{ text: "..." }`：自动发送其中的 `text`。
- 函数内部也可以主动调用 `await message.reply("...")`。

## 4. 主动发消息

适合定时任务、后台事件、告警等场景。

```bash
npm run weixin:send -- --to <user@im.wechat> --text "hello"
```

代码里可以直接调用：

```js
await client.sendText(toUserId, "定时提醒内容");
```

注意：微信侧通常需要最近会话里的 `context_token`。本项目会在用户发来消息时保存 `accountId + userId -> context_token`，主动发送时自动使用。如果用户从未给 bot 发过消息，或 token 已失效，主动发送可能失败。

## Project Structure

```text
src/server.js              本地模拟网关
src/custom-agent.js        独立 agent 示例入口
src/weixin/api.js          微信 HTTP API 客户端
src/weixin/client.js       长轮询客户端和文本收发
src/weixin/login.js        扫码登录流程
src/weixin/store.js        本地账号、游标、context token 存储
scripts/smoke-test.js      模拟网关 API 测试
scripts/standalone-test.js 独立客户端闭环测试
```

## Environment Variables

```bash
WEIXIN_DATA_DIR=./data/weixin
WEIXIN_BASE_URL=https://ilinkai.weixin.qq.com
BOT_AGENT=CustomAgent/0.1.0
```

本地模拟网关还支持：

```bash
PORT=8787
HOST=0.0.0.0
API_TOKEN=dev-token
LONG_POLL_TIMEOUT_MS=30000
BOT_USER_ID=compat-bot@im.bot
```

这些默认值仅用于本地开发测试。

## Safety

公开仓库前请确认不要提交：

- `data/`
- `.env`
- 日志文件
- 真实 `accountId`
- 真实 `bot_token`
- 真实 `user@im.wechat`
- 真实消息记录

本仓库已通过 `.gitignore` 默认屏蔽这些本地数据。

## References

- [Tencent/openclaw-weixin](https://github.com/Tencent/openclaw-weixin)
- [openclaw/openclaw](https://github.com/openclaw/openclaw)
