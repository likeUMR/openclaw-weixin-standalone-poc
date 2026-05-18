import { WeixinStandaloneClient } from "../src/weixin/client.js";
import { saveAccount } from "../src/weixin/store.js";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const API_TOKEN = process.env.API_TOKEN ?? "dev-token";

await fetch(new URL("/debug/reset", BASE_URL), {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}"
});

const account = saveAccount({
  accountId: "test@im.bot",
  token: API_TOKEN,
  baseUrl: BASE_URL,
  userId: "tester@im.wechat"
});

await fetch(new URL("/debug/inject", BASE_URL), {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ from: "tester@im.wechat", text: "hello custom agent" })
});

const client = new WeixinStandaloneClient({
  account,
  handleMessage: async (message) => {
    if (message.text !== "hello custom agent") {
      throw new Error(`unexpected inbound text: ${message.text}`);
    }
    return `custom reply: ${message.text}`;
  }
});

await client.pollOnce();

const sent = await fetch(new URL("/debug/sent", BASE_URL)).then((res) => res.json());
const last = sent.sent.at(-1)?.msg;
if (last?.item_list?.[0]?.text_item?.text !== "custom reply: hello custom agent") {
  throw new Error(`unexpected sent payload: ${JSON.stringify(last)}`);
}

console.log("standalone client test passed");
