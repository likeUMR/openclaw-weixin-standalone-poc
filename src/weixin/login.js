import { randomUUID } from "node:crypto";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import { apiGet, apiPost, DEFAULT_BASE_URL, DEFAULT_BOT_TYPE } from "./api.js";
import { listAccounts, saveAccount } from "./store.js";

const QR_LONG_POLL_TIMEOUT_MS = 35000;
const LOGIN_TIMEOUT_MS = 480000;

export async function loginWithQr({ baseUrl = DEFAULT_BASE_URL, botType = DEFAULT_BOT_TYPE } = {}) {
  const qr = await fetchQrCode({ baseUrl, botType });
  const sessionKey = randomUUID();

  console.log("\nScan this URL with WeChat to connect the bot:");
  console.log(qr.qrcode_img_content);
  console.log("\nWaiting for confirmation...");

  const result = await waitForQrConfirmation({
    sessionKey,
    baseUrl,
    botType,
    qrcode: qr.qrcode,
    timeoutMs: LOGIN_TIMEOUT_MS
  });

  if (!result.connected) {
    throw new Error(result.message);
  }

  const account = saveAccount({
    accountId: result.accountId,
    rawAccountId: result.accountId,
    token: result.botToken,
    baseUrl: result.baseUrl || baseUrl,
    userId: result.userId
  });

  console.log(`Connected account: ${account.accountId}`);
  return account;
}

async function fetchQrCode({ baseUrl, botType }) {
  const localTokenList = listAccounts()
    .map((account) => account.token)
    .filter(Boolean)
    .slice(-10);

  const raw = await apiPost({
    baseUrl,
    endpoint: `ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(botType)}`,
    body: { local_token_list: localTokenList },
    label: "fetchQRCode"
  });
  const parsed = JSON.parse(raw);
  if (!parsed.qrcode || !parsed.qrcode_img_content) {
    throw new Error(`fetchQRCode returned invalid body: ${raw}`);
  }
  return parsed;
}

async function waitForQrConfirmation({ baseUrl, botType, qrcode, timeoutMs }) {
  const deadline = Date.now() + timeoutMs;
  let currentBaseUrl = baseUrl;
  let pendingVerifyCode;
  const rl = readline.createInterface({ input, output });

  try {
    while (Date.now() < deadline) {
      const status = await pollQrStatus({
        baseUrl: currentBaseUrl,
        qrcode,
        verifyCode: pendingVerifyCode
      });

      switch (status.status) {
        case "wait":
          process.stdout.write(".");
          break;
        case "scaned":
          pendingVerifyCode = undefined;
          process.stdout.write("\nScanned. Confirm on your phone...\n");
          break;
        case "need_verifycode":
          pendingVerifyCode = await rl.question("\nEnter the verify code shown in WeChat: ");
          break;
        case "scaned_but_redirect":
          if (status.redirect_host) currentBaseUrl = `https://${status.redirect_host}`;
          break;
        case "binded_redirect":
          return { connected: false, alreadyConnected: true, message: "This bot is already connected." };
        case "expired":
          return { connected: false, message: "QR code expired. Run login again." };
        case "verify_code_blocked":
          return { connected: false, message: "Verify code blocked. Try again later." };
        case "confirmed":
          if (!status.ilink_bot_id || !status.bot_token) {
            return { connected: false, message: "Confirmed but token/account id was missing." };
          }
          return {
            connected: true,
            botToken: status.bot_token,
            accountId: status.ilink_bot_id,
            baseUrl: status.baseurl || currentBaseUrl,
            userId: status.ilink_user_id
          };
        default:
          console.log(`\nUnknown QR status: ${status.status ?? "(missing)"}`);
      }

      await sleep(1000);
    }
  } finally {
    rl.close();
  }

  return { connected: false, message: "Login timed out." };
}

async function pollQrStatus({ baseUrl, qrcode, verifyCode }) {
  let endpoint = `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`;
  if (verifyCode) endpoint += `&verify_code=${encodeURIComponent(verifyCode)}`;

  try {
    const raw = await apiGet({
      baseUrl,
      endpoint,
      timeoutMs: QR_LONG_POLL_TIMEOUT_MS,
      label: "pollQRStatus"
    });
    return JSON.parse(raw);
  } catch (error) {
    if (error?.name === "AbortError") return { status: "wait" };
    console.warn(`poll QR status failed, retrying: ${String(error)}`);
    return { status: "wait" };
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
