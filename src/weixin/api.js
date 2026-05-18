import crypto from "node:crypto";

const DEFAULT_LONG_POLL_TIMEOUT_MS = 35000;
const DEFAULT_API_TIMEOUT_MS = 15000;
const DEFAULT_LIGHT_TIMEOUT_MS = 10000;

export const DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";
export const DEFAULT_BOT_AGENT = "CustomAgent/0.1.0";
export const DEFAULT_BOT_TYPE = "3";

export async function apiGet({ baseUrl, endpoint, timeoutMs, label }) {
  const url = new URL(endpoint, ensureTrailingSlash(baseUrl));
  const res = await fetchWithTimeout(url, {
    method: "GET",
    headers: buildCommonHeaders()
  }, timeoutMs, label);
  return res.text();
}

export async function apiPost({ baseUrl, endpoint, body, token, timeoutMs, label, botAgent }) {
  const url = new URL(endpoint, ensureTrailingSlash(baseUrl));
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: buildHeaders({ token }),
    body: JSON.stringify({
      ...body,
      base_info: {
        channel_version: "standalone",
        bot_agent: botAgent ?? DEFAULT_BOT_AGENT
      }
    })
  }, timeoutMs, label);
  return res.text();
}

export async function getUpdates({ baseUrl, token, getUpdatesBuf, timeoutMs, botAgent }) {
  try {
    const raw = await apiPost({
      baseUrl,
      endpoint: "ilink/bot/getupdates",
      body: { get_updates_buf: getUpdatesBuf ?? "" },
      token,
      timeoutMs: timeoutMs ?? DEFAULT_LONG_POLL_TIMEOUT_MS,
      label: "getUpdates",
      botAgent
    });
    return JSON.parse(raw);
  } catch (error) {
    if (error?.name === "AbortError") {
      return { ret: 0, msgs: [], get_updates_buf: getUpdatesBuf ?? "" };
    }
    throw error;
  }
}

export async function sendTextMessage({ baseUrl, token, to, text, contextToken, timeoutMs, botAgent }) {
  const clientId = generateId("custom-weixin");
  await apiPost({
    baseUrl,
    endpoint: "ilink/bot/sendmessage",
    body: {
      msg: {
        from_user_id: "",
        to_user_id: to,
        client_id: clientId,
        message_type: 2,
        message_state: 2,
        context_token: contextToken || undefined,
        item_list: text ? [{ type: 1, text_item: { text } }] : undefined
      }
    },
    token,
    timeoutMs: timeoutMs ?? DEFAULT_API_TIMEOUT_MS,
    label: "sendMessage",
    botAgent
  });
  return { messageId: clientId };
}

export async function getConfig({ baseUrl, token, ilinkUserId, contextToken, botAgent }) {
  const raw = await apiPost({
    baseUrl,
    endpoint: "ilink/bot/getconfig",
    body: {
      ilink_user_id: ilinkUserId,
      context_token: contextToken
    },
    token,
    timeoutMs: DEFAULT_LIGHT_TIMEOUT_MS,
    label: "getConfig",
    botAgent
  });
  return JSON.parse(raw);
}

export async function sendTyping({ baseUrl, token, ilinkUserId, typingTicket, status, botAgent }) {
  const raw = await apiPost({
    baseUrl,
    endpoint: "ilink/bot/sendtyping",
    body: {
      ilink_user_id: ilinkUserId,
      typing_ticket: typingTicket,
      status
    },
    token,
    timeoutMs: DEFAULT_LIGHT_TIMEOUT_MS,
    label: "sendTyping",
    botAgent
  });
  return JSON.parse(raw || "{}");
}

export async function notifyStart({ baseUrl, token, botAgent }) {
  const raw = await apiPost({
    baseUrl,
    endpoint: "ilink/bot/msg/notifystart",
    body: {},
    token,
    timeoutMs: DEFAULT_LIGHT_TIMEOUT_MS,
    label: "notifyStart",
    botAgent
  });
  return JSON.parse(raw || "{}");
}

export async function notifyStop({ baseUrl, token, botAgent }) {
  const raw = await apiPost({
    baseUrl,
    endpoint: "ilink/bot/msg/notifystop",
    body: {},
    token,
    timeoutMs: DEFAULT_LIGHT_TIMEOUT_MS,
    label: "notifyStop",
    botAgent
  });
  return JSON.parse(raw || "{}");
}

function buildHeaders({ token }) {
  return {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": randomWechatUin(),
    ...buildCommonHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

function buildCommonHeaders() {
  return {
    "iLink-App-Id": "",
    "iLink-App-ClientVersion": "1"
  };
}

async function fetchWithTimeout(url, init, timeoutMs, label) {
  const controller = timeoutMs ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetch(url, {
      ...init,
      ...(controller ? { signal: controller.signal } : {})
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) {
      const raw = await res.text();
      throw new Error(`${label} ${res.status}: ${raw}`);
    }
    return res;
  } catch (error) {
    if (timer) clearTimeout(timer);
    throw error;
  }
}

function ensureTrailingSlash(url) {
  return url.endsWith("/") ? url : `${url}/`;
}

function randomWechatUin() {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf8").toString("base64");
}

function generateId(prefix) {
  return `${prefix}:${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
}
