import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const PORT = Number.parseInt(process.env.PORT ?? "8787", 10);
const HOST = process.env.HOST ?? "0.0.0.0";
const API_TOKEN = process.env.API_TOKEN ?? "dev-token";
const LONG_POLL_TIMEOUT_MS = Number.parseInt(process.env.LONG_POLL_TIMEOUT_MS ?? "30000", 10);
const BOT_USER_ID = process.env.BOT_USER_ID ?? "compat-bot@im.bot";

let nextSeq = 1;
let cursorVersion = 0;
const queuedMessages = [];
const sentMessages = [];
const pendingPolls = new Set();

const routeAliases = new Map([
  ["/getupdates", "getupdates"],
  ["/sendmessage", "sendmessage"],
  ["/getuploadurl", "getuploadurl"],
  ["/getconfig", "getconfig"],
  ["/sendtyping", "sendtyping"],
  ["/notifystart", "notifystart"],
  ["/notifystop", "notifystop"],
  ["/ilink/bot/getupdates", "getupdates"],
  ["/ilink/bot/sendmessage", "sendmessage"],
  ["/ilink/bot/getuploadurl", "getuploadurl"],
  ["/ilink/bot/getconfig", "getconfig"],
  ["/ilink/bot/sendtyping", "sendtyping"],
  ["/ilink/bot/msg/notifystart", "notifystart"],
  ["/ilink/bot/msg/notifystop", "notifystop"]
]);

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { ok: true, queued: queuedMessages.length, sent: sentMessages.length });
    }

    if (req.method === "GET" && url.pathname === "/debug/sent") {
      return sendJson(res, 200, { sent: sentMessages });
    }

    if (req.method === "POST" && url.pathname === "/debug/reset") {
      queuedMessages.splice(0, queuedMessages.length);
      sentMessages.splice(0, sentMessages.length);
      cursorVersion += 1;
      flushPendingPolls();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/debug/inject") {
      const body = await readJson(req);
      const msg = makeTextMessage(body);
      queuedMessages.push(msg);
      cursorVersion += 1;
      flushPendingPolls();
      return sendJson(res, 200, { ok: true, msg });
    }

    if (req.method !== "POST") {
      return sendJson(res, 405, { ret: -1, errmsg: "method not allowed" });
    }

    const route = routeAliases.get(url.pathname.toLowerCase());
    if (!route) {
      return sendJson(res, 404, { ret: -1, errmsg: `unknown endpoint: ${url.pathname}` });
    }

    const auth = checkAuth(req);
    if (!auth.ok) {
      return sendJson(res, 401, { ret: -1, errcode: 401, errmsg: auth.reason });
    }

    const body = await readJson(req);
    return handleApiRoute(route, body, res);
  } catch (error) {
    return sendJson(res, 500, { ret: -1, errmsg: String(error?.message ?? error) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`openclaw-weixin compat API listening on http://${HOST}:${PORT}`);
  console.log(`API token: ${API_TOKEN}`);
});

function handleApiRoute(route, body, res) {
  switch (route) {
    case "getupdates":
      return handleGetUpdates(body, res);
    case "sendmessage":
      sentMessages.push({ at: new Date().toISOString(), msg: body.msg ?? null, raw: body });
      console.log("sendmessage", JSON.stringify(body.msg ?? body));
      return sendJson(res, 200, {});
    case "getuploadurl":
      return sendJson(res, 200, {
        upload_param: makeOpaqueParam("upload"),
        thumb_upload_param: body.no_need_thumb ? "" : makeOpaqueParam("thumb"),
        upload_full_url: ""
      });
    case "getconfig":
      return sendJson(res, 200, { ret: 0, typing_ticket: Buffer.from("typing-ticket").toString("base64") });
    case "sendtyping":
      console.log("sendtyping", JSON.stringify(body));
      return sendJson(res, 200, { ret: 0 });
    case "notifystart":
    case "notifystop":
      console.log(route, JSON.stringify(body.base_info ?? {}));
      return sendJson(res, 200, { ret: 0 });
    default:
      return sendJson(res, 404, { ret: -1, errmsg: `unhandled route: ${route}` });
  }
}

function handleGetUpdates(body, res) {
  const requestedCursor = String(body.get_updates_buf ?? body.sync_buf ?? "");
  const currentCursor = String(cursorVersion);

  if (queuedMessages.length > 0 || requestedCursor !== currentCursor) {
    const msgs = queuedMessages.splice(0, queuedMessages.length);
    return sendJson(res, 200, {
      ret: 0,
      msgs,
      get_updates_buf: currentCursor,
      longpolling_timeout_ms: LONG_POLL_TIMEOUT_MS
    });
  }

  const poll = {
    res,
    timeout: setTimeout(() => {
      pendingPolls.delete(poll);
      sendJson(res, 200, {
        ret: 0,
        msgs: [],
        get_updates_buf: String(cursorVersion),
        longpolling_timeout_ms: LONG_POLL_TIMEOUT_MS
      });
    }, LONG_POLL_TIMEOUT_MS)
  };
  pendingPolls.add(poll);
}

function flushPendingPolls() {
  for (const poll of pendingPolls) {
    clearTimeout(poll.timeout);
    pendingPolls.delete(poll);
    const msgs = queuedMessages.splice(0, queuedMessages.length);
    sendJson(poll.res, 200, {
      ret: 0,
      msgs,
      get_updates_buf: String(cursorVersion),
      longpolling_timeout_ms: LONG_POLL_TIMEOUT_MS
    });
  }
}

function makeTextMessage(input) {
  const now = Date.now();
  const from = String(input.from_user_id ?? input.from ?? "tester@im.wechat");
  const text = String(input.text ?? "hello from compat server");
  const contextToken = String(input.context_token ?? `ctx-${from}`);

  return {
    seq: nextSeq++,
    message_id: now,
    from_user_id: from,
    to_user_id: String(input.to_user_id ?? BOT_USER_ID),
    create_time_ms: now,
    session_id: String(input.session_id ?? `dm:${from}`),
    message_type: 1,
    message_state: 2,
    context_token: contextToken,
    item_list: [
      {
        type: 1,
        create_time_ms: now,
        is_completed: true,
        msg_id: `item-${now}`,
        text_item: { text }
      }
    ]
  };
}

function checkAuth(req) {
  const authType = req.headers.authorizationtype;
  if (authType && authType !== "ilink_bot_token") {
    return { ok: false, reason: "AuthorizationType must be ilink_bot_token" };
  }

  const auth = req.headers.authorization;
  if (!auth) {
    return { ok: true };
  }

  return auth === `Bearer ${API_TOKEN}`
    ? { ok: true }
    : { ok: false, reason: "invalid bearer token" };
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function makeOpaqueParam(prefix) {
  return Buffer.from(`${prefix}:${randomBytes(12).toString("hex")}`).toString("base64");
}
