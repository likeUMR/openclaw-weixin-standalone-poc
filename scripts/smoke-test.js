const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const API_TOKEN = process.env.API_TOKEN ?? "dev-token";

const headers = {
  "Content-Type": "application/json",
  AuthorizationType: "ilink_bot_token",
  Authorization: `Bearer ${API_TOKEN}`,
  "X-WECHAT-UIN": Buffer.from("123456").toString("base64")
};

await post("/debug/reset", {}, false);
await post("/debug/inject", { from: "alice@im.wechat", text: "ping" }, false);
const updates = await post("/ilink/bot/getupdates", { get_updates_buf: "" });
assert(updates.ret === 0, "getupdates ret should be 0");
assert(updates.msgs?.[0]?.item_list?.[0]?.text_item?.text === "ping", "injected text should be returned");

await post("/ilink/bot/sendmessage", {
  msg: {
    to_user_id: "alice@im.wechat",
    context_token: updates.msgs[0].context_token,
    item_list: [{ type: 1, text_item: { text: "pong" } }]
  }
});

const config = await post("/ilink/bot/getconfig", {
  ilink_user_id: "alice@im.wechat",
  context_token: updates.msgs[0].context_token
});
assert(config.ret === 0 && config.typing_ticket, "getconfig should return typing_ticket");

await post("/ilink/bot/sendtyping", {
  ilink_user_id: "alice@im.wechat",
  typing_ticket: config.typing_ticket,
  status: 1
});

await post("/ilink/bot/getuploadurl", {
  filekey: "demo.txt",
  media_type: 3,
  to_user_id: "alice@im.wechat",
  rawsize: 4,
  rawfilemd5: "098f6bcd4621d373cade4e832627b4f6",
  filesize: 16,
  no_need_thumb: true
});

await post("/ilink/bot/msg/notifystart", { base_info: { bot_agent: "SmokeTest/0.1.0" } });
await post("/ilink/bot/msg/notifystop", { base_info: { bot_agent: "SmokeTest/0.1.0" } });

const sent = await get("/debug/sent");
assert(sent.sent?.length === 1, "one sent message should be recorded");

console.log("smoke test passed");

async function post(path, body, useAuth = true) {
  const res = await fetch(new URL(path, BASE_URL), {
    method: "POST",
    headers: useAuth ? headers : { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`${path} failed: ${res.status} ${JSON.stringify(json)}`);
  }
  return json;
}

async function get(path) {
  const res = await fetch(new URL(path, BASE_URL));
  const json = await res.json();
  if (!res.ok) {
    throw new Error(`${path} failed: ${res.status} ${JSON.stringify(json)}`);
  }
  return json;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
