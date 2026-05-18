import {
  getUpdates,
  sendTextMessage,
  getConfig,
  sendTyping,
  notifyStart,
  notifyStop
} from "./api.js";
import {
  getContextToken,
  getSyncBuf,
  setContextToken,
  setSyncBuf
} from "./store.js";

export class WeixinStandaloneClient {
  constructor({ account, handleMessage, botAgent, longPollTimeoutMs = 35000 }) {
    if (!account?.token) throw new Error("account token is required");
    if (!account?.baseUrl) throw new Error("account baseUrl is required");
    if (typeof handleMessage !== "function") throw new Error("handleMessage function is required");

    this.account = account;
    this.handleMessage = handleMessage;
    this.botAgent = botAgent;
    this.longPollTimeoutMs = longPollTimeoutMs;
    this.stopped = false;
  }

  async start() {
    this.stopped = false;
    await this.safeNotifyStart();
    console.log(`Weixin standalone client started for ${this.account.accountId}`);

    while (!this.stopped) {
      await this.pollOnce();
    }
  }

  async stop() {
    this.stopped = true;
    await this.safeNotifyStop();
  }

  async pollOnce() {
    const syncBuf = getSyncBuf(this.account.accountId);
    const resp = await getUpdates({
      baseUrl: this.account.baseUrl,
      token: this.account.token,
      getUpdatesBuf: syncBuf,
      timeoutMs: this.longPollTimeoutMs,
      botAgent: this.botAgent
    });

    if (resp.ret && resp.ret !== 0) {
      throw new Error(`getUpdates failed: ret=${resp.ret} errcode=${resp.errcode ?? ""} ${resp.errmsg ?? ""}`);
    }

    if (resp.get_updates_buf != null) {
      setSyncBuf(this.account.accountId, resp.get_updates_buf);
    }

    for (const msg of resp.msgs ?? []) {
      await this.processMessage(msg);
    }
  }

  async processMessage(msg) {
    const inbound = normalizeInboundMessage(msg, this.account.accountId);
    if (!inbound.from) return;

    if (inbound.contextToken) {
      setContextToken(this.account.accountId, inbound.from, inbound.contextToken);
    }

    const reply = await this.handleMessage({
      ...inbound,
      reply: (text) => this.sendText(inbound.from, text, inbound.contextToken)
    });

    if (typeof reply === "string" && reply.trim()) {
      await this.sendText(inbound.from, reply, inbound.contextToken);
    } else if (reply?.text) {
      await this.sendText(inbound.from, reply.text, reply.contextToken ?? inbound.contextToken);
    }
  }

  async sendText(to, text, contextToken = getContextToken(this.account.accountId, to)) {
    return sendTextMessage({
      baseUrl: this.account.baseUrl,
      token: this.account.token,
      to,
      text,
      contextToken,
      botAgent: this.botAgent
    });
  }

  async sendTyping(to, status = 1) {
    const contextToken = getContextToken(this.account.accountId, to);
    const config = await getConfig({
      baseUrl: this.account.baseUrl,
      token: this.account.token,
      ilinkUserId: to,
      contextToken,
      botAgent: this.botAgent
    });
    if (!config.typing_ticket) return { ret: 0, skipped: true };
    return sendTyping({
      baseUrl: this.account.baseUrl,
      token: this.account.token,
      ilinkUserId: to,
      typingTicket: config.typing_ticket,
      status,
      botAgent: this.botAgent
    });
  }

  async safeNotifyStart() {
    try {
      await notifyStart({
        baseUrl: this.account.baseUrl,
        token: this.account.token,
        botAgent: this.botAgent
      });
    } catch (error) {
      console.warn(`notifyStart failed, continuing: ${String(error)}`);
    }
  }

  async safeNotifyStop() {
    try {
      await notifyStop({
        baseUrl: this.account.baseUrl,
        token: this.account.token,
        botAgent: this.botAgent
      });
    } catch (error) {
      console.warn(`notifyStop failed: ${String(error)}`);
    }
  }
}

export function normalizeInboundMessage(msg, accountId) {
  return {
    accountId,
    raw: msg,
    from: msg.from_user_id ?? "",
    to: msg.to_user_id ?? "",
    sessionId: msg.session_id ?? "",
    messageId: msg.message_id ?? msg.seq,
    createTimeMs: msg.create_time_ms,
    contextToken: msg.context_token,
    text: textFromItems(msg.item_list),
    items: msg.item_list ?? []
  };
}

function textFromItems(items) {
  for (const item of items ?? []) {
    if (item.type === 1 && item.text_item?.text != null) {
      return String(item.text_item.text);
    }
    if (item.type === 3 && item.voice_item?.text) {
      return String(item.voice_item.text);
    }
  }
  return "";
}
