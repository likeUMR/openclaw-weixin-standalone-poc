#!/usr/bin/env node
import { DEFAULT_BASE_URL } from "./weixin/api.js";
import { WeixinStandaloneClient } from "./weixin/client.js";
import { loginWithQr } from "./weixin/login.js";
import { listAccounts, loadAccount } from "./weixin/store.js";

const command = process.argv[2] ?? "help";
const accountId = readArg("--account");

if (command === "login") {
  await loginWithQr({
    baseUrl: process.env.WEIXIN_BASE_URL || DEFAULT_BASE_URL
  });
} else if (command === "start") {
  const account = mustLoadAccount(accountId);
  const client = new WeixinStandaloneClient({
    account,
    botAgent: process.env.BOT_AGENT || "CustomAgent/0.1.0",
    handleMessage: async (message) => {
      console.log(`inbound from=${message.from} text=${JSON.stringify(message.text)}`);
      return handleMessageWithYourAgent(message);
    }
  });

  process.on("SIGINT", async () => {
    console.log("\nStopping...");
    await client.stop();
    process.exit(0);
  });

  await client.start();
} else if (command === "send") {
  const to = readArg("--to");
  const text = readArg("--text") ?? process.argv.slice(3).join(" ");
  if (!to || !text) {
    throw new Error("Usage: npm run weixin:send -- --to <user@im.wechat> --text <message>");
  }
  const account = mustLoadAccount(accountId);
  const client = new WeixinStandaloneClient({
    account,
    handleMessage: async () => null
  });
  const result = await client.sendText(to, text);
  console.log(`sent ${result.messageId}`);
} else if (command === "accounts") {
  console.log(JSON.stringify(listAccounts(), null, 2));
} else {
  printHelp();
}

async function handleMessageWithYourAgent(message) {
  if (!message.text) {
    return "I received a non-text message. Media support is the next migration step.";
  }

  // Replace this function with your own model/agent call. Keep the return value
  // as a string or { text } and the client will send it back to WeChat.
  return `Echo from custom agent: ${message.text}`;
}

function mustLoadAccount(id) {
  const account = loadAccount(id);
  if (account) return account;
  const accounts = listAccounts();
  if (accounts.length > 1 && !id) {
    throw new Error("Multiple accounts found. Pass --account <accountId>.");
  }
  throw new Error("No account found. Run npm run weixin:login first.");
}

function readArg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  return process.argv[index + 1];
}

function printHelp() {
  console.log(`Usage:
  node src/custom-agent.js login
  node src/custom-agent.js start [--account <accountId>]
  node src/custom-agent.js send --to <user@im.wechat> --text <message> [--account <accountId>]
  node src/custom-agent.js accounts
`);
}
