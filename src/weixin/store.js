import fs from "node:fs";
import path from "node:path";

const DATA_DIR = process.env.WEIXIN_DATA_DIR
  ? path.resolve(process.env.WEIXIN_DATA_DIR)
  : path.resolve("data", "weixin");

const ACCOUNTS_PATH = path.join(DATA_DIR, "accounts.json");
const SYNC_PATH = path.join(DATA_DIR, "sync.json");
const CONTEXT_PATH = path.join(DATA_DIR, "context-tokens.json");

export function saveAccount(account) {
  const accounts = loadAccounts();
  const id = normalizeAccountId(account.accountId);
  accounts[id] = {
    accountId: id,
    rawAccountId: account.rawAccountId ?? account.accountId,
    token: account.token,
    baseUrl: account.baseUrl,
    userId: account.userId,
    savedAt: new Date().toISOString()
  };
  writeJson(ACCOUNTS_PATH, accounts);
  return accounts[id];
}

export function loadAccounts() {
  return readJson(ACCOUNTS_PATH, {});
}

export function loadAccount(accountId) {
  const accounts = loadAccounts();
  const keys = Object.keys(accounts);
  if (accountId) return accounts[normalizeAccountId(accountId)] ?? null;
  if (keys.length === 1) return accounts[keys[0]];
  return null;
}

export function listAccounts() {
  return Object.values(loadAccounts());
}

export function getSyncBuf(accountId) {
  const sync = readJson(SYNC_PATH, {});
  return sync[normalizeAccountId(accountId)] ?? "";
}

export function setSyncBuf(accountId, buf) {
  const sync = readJson(SYNC_PATH, {});
  sync[normalizeAccountId(accountId)] = buf ?? "";
  writeJson(SYNC_PATH, sync);
}

export function setContextToken(accountId, userId, token) {
  if (!accountId || !userId || !token) return;
  const all = readJson(CONTEXT_PATH, {});
  const id = normalizeAccountId(accountId);
  all[id] ??= {};
  all[id][userId] = token;
  writeJson(CONTEXT_PATH, all);
}

export function getContextToken(accountId, userId) {
  const all = readJson(CONTEXT_PATH, {});
  return all[normalizeAccountId(accountId)]?.[userId];
}

export function normalizeAccountId(id) {
  return String(id ?? "")
    .trim()
    .replace(/@/g, "-")
    .replace(/\./g, "-")
    .replace(/[^a-zA-Z0-9_.-]/g, "-");
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows may not support chmod semantics; best effort is enough here.
  }
}
