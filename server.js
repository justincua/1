const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ADMIN_PIN = String(process.env.ADMIN_PIN || '07072000');
const EA_TOKEN = String(process.env.EA_TOKEN || 'cua');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const BOTS_DIR = path.join(DATA_DIR, 'bots');
const DAILY_DIR = path.join(DATA_DIR, 'daily');
const COMMAND_LIMIT_PER_BOT = 100;
const activeSessions = new Map();

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

ensureDir(DATA_DIR);
ensureDir(BOTS_DIR);
ensureDir(DAILY_DIR);
ensureStateFile();

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function ensureStateFile() {
  if (!fs.existsSync(STATE_FILE)) {
    const initial = {
      meta: {
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      bots: {},
      commands: {},
    };
    writeJsonAtomic(STATE_FILE, initial);
  }
}

function readJson(file, fallback = {}) {
  try {
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf8');
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(temp, file);
}

function updateState(mutator) {
  const state = readJson(STATE_FILE, {
    meta: {},
    bots: {},
    commands: {},
  });
  mutator(state);
  state.meta = state.meta || {};
  state.meta.updatedAt = new Date().toISOString();
  writeJsonAtomic(STATE_FILE, state);
  return state;
}

function safeName(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120) || 'unknown';
}

function todayDDMMYYYY(date = new Date()) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}${mm}${yyyy}`;
}

function getBotKey(id, bot, symbol) {
  return `${safeName(id)}__${safeName(bot)}__${safeName(symbol)}`;
}

function parseNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toText(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

function requireEa(req, res, next) {
  const token = String(req.query.ea_token || req.headers['x-ea-token'] || '');
  if (token !== EA_TOKEN) {
    return res.status(401).json({ ok: false, error: 'invalid_ea_token' });
  }
  next();
}

function getAdminToken(req) {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return String(req.headers['x-admin-token'] || '');
}

function requireAdmin(req, res, next) {
  const token = getAdminToken(req);
  const session = activeSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (token) activeSessions.delete(token);
    return res.status(401).json({ ok: false, error: 'admin_auth_required' });
  }
  req.admin = session;
  next();
}

function makeAdminSession() {
  const token = crypto.randomBytes(24).toString('hex');
  activeSessions.set(token, {
    createdAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 7,
  });
  return token;
}

function listBotsSorted(state) {
  return Object.values(state.bots || {}).sort((a, b) => {
    const ta = new Date(a.lastSeenAt || 0).getTime();
    const tb = new Date(b.lastSeenAt || 0).getTime();
    return tb - ta;
  });
}

function normalizeBotPayload(query) {
  const now = new Date();
  const lastSeenAt = now.toISOString();
  const id = toText(query.id, '0');
  const bot = toText(query.bot, 'demo');
  const symbol = toText(query.symbol, 'UNKNOWN');
  const botKey = getBotKey(id, bot, symbol);
  const dailyFilename = `${botKey}_${todayDDMMYYYY(now)}.json`;

  return {
    botKey,
    id,
    bot,
    symbol,
    status: toText(query.status, 'UNKNOWN'),
    timeMode: toText(query.timeMode, ''),
    action: toText(query.action, ''),
    hedge: toText(query.hedge, ''),
    balance: parseNumber(query.balance),
    equity: parseNumber(query.equity),
    realProfit: parseNumber(query.realProfit),
    realPct: parseNumber(query.realPct),
    dayTotal: parseNumber(query.dayTotal),
    dd: parseNumber(query.dd),
    floating: parseNumber(query.floating),
    target: parseNumber(query.target),
    remain: parseNumber(query.remain),
    orders: parseNumber(query.orders),
    dayOrders: parseNumber(query.dayOrders),
    buy: parseNumber(query.buy),
    sell: parseNumber(query.sell),
    sigm5: parseNumber(query.sigm5),
    sigm1: parseNumber(query.sigm1),
    sigall: parseNumber(query.sigall),
    targetHit: parseNumber(query.targetHit),
    ts: parseNumber(query.ts, Math.floor(Date.now() / 1000)),
    lastSeenAt,
    dailyFilename,
    source: 'ea_heartbeat',
  };
}

function saveBotFiles(botRecord) {
  const botFile = path.join(BOTS_DIR, `${botRecord.botKey}.json`);
  const dayFile = path.join(DAILY_DIR, botRecord.dailyFilename);

  const existingDaily = readJson(dayFile, {
    botKey: botRecord.botKey,
    id: botRecord.id,
    bot: botRecord.bot,
    symbol: botRecord.symbol,
    firstSeenAt: botRecord.lastSeenAt,
    lastSeenAt: botRecord.lastSeenAt,
    heartbeatCount: 0,
    latest: {},
  });

  existingDaily.lastSeenAt = botRecord.lastSeenAt;
  existingDaily.heartbeatCount = Number(existingDaily.heartbeatCount || 0) + 1;
  existingDaily.latest = botRecord;
  existingDaily.currentStatus = botRecord.status;
  existingDaily.currentAction = botRecord.action;
  existingDaily.currentHedge = botRecord.hedge;

  writeJsonAtomic(botFile, botRecord);
  writeJsonAtomic(dayFile, existingDaily);
}

app.get('/health', (_req, res) => {
  const state = readJson(STATE_FILE, { bots: {}, commands: {} });
  res.json({
    ok: true,
    bots: Object.keys(state.bots || {}).length,
    updatedAt: state.meta?.updatedAt || null,
  });
});

app.get('/ea/heartbeat', requireEa, (req, res) => {
  const botRecord = normalizeBotPayload(req.query);

  updateState((state) => {
    state.bots = state.bots || {};
    state.commands = state.commands || {};

    const old = state.bots[botRecord.botKey] || {};
    state.bots[botRecord.botKey] = {
      ...old,
      ...botRecord,
      firstSeenAt: old.firstSeenAt || botRecord.lastSeenAt,
    };

    if (!state.commands[botRecord.botKey]) {
      state.commands[botRecord.botKey] = [];
    }
  });

  saveBotFiles(botRecord);

  res.json({
    ok: true,
    botKey: botRecord.botKey,
    saved: true,
    month_file: botRecord.dailyFilename,
    server_time: new Date().toISOString(),
  });
});

app.get('/ea/next', requireEa, (req, res) => {
  const botKey = getBotKey(req.query.id, req.query.bot, req.query.symbol);
  const state = readJson(STATE_FILE, { bots: {}, commands: {} });
  const queue = (state.commands && state.commands[botKey]) || [];
  const cmd = queue.find((item) => item.status === 'pending');

  if (!cmd) {
    return res.json({ ok: true, idle: true });
  }

  cmd.status = 'sent';
  cmd.sentAt = new Date().toISOString();
  writeJsonAtomic(STATE_FILE, state);

  res.json({
    ok: true,
    nonce: cmd.nonce,
    cmd: cmd.cmd,
    createdAt: cmd.createdAt,
    sentAt: cmd.sentAt,
  });
});

app.get('/ea/ack', requireEa, (req, res) => {
  const botKey = getBotKey(req.query.id, req.query.bot, req.query.symbol);
  const nonce = toText(req.query.nonce, '');
  const result = toText(req.query.result, '');

  let found = false;
  updateState((state) => {
    const queue = (state.commands && state.commands[botKey]) || [];
    const item = queue.find((q) => q.nonce === nonce);
    if (!item) return;
    item.status = 'done';
    item.ackAt = new Date().toISOString();
    item.result = result;
    found = true;
  });

  res.json({ ok: true, found, nonce, result });
});

app.post('/api/admin/login', (req, res) => {
  const pin = String(req.body?.pin || '');
  if (pin !== ADMIN_PIN) {
    return res.status(401).json({ ok: false, error: 'wrong_pin' });
  }
  const token = makeAdminSession();
  res.json({ ok: true, token });
});

app.get('/api/state', (req, res) => {
  const state = readJson(STATE_FILE, { bots: {}, commands: {}, meta: {} });
  const bots = listBotsSorted(state).map((bot) => {
    const queue = (state.commands && state.commands[bot.botKey]) || [];
    const pendingCount = queue.filter((q) => q.status === 'pending' || q.status === 'sent').length;
    const latestCommand = [...queue].reverse().find(Boolean) || null;
    return {
      ...bot,
      pendingCount,
      latestCommand,
      isOnline: Date.now() - new Date(bot.lastSeenAt || 0).getTime() <= 15000,
    };
  });

  res.json({
    ok: true,
    meta: state.meta || {},
    bots,
    files: {
      stateFile: 'data/state.json',
      botsDir: 'data/bots',
      dailyDir: 'data/daily',
    },
  });
});

app.get('/api/bot/:botKey', (req, res) => {
  const botKey = safeName(req.params.botKey);
  const botFile = path.join(BOTS_DIR, `${botKey}.json`);
  if (!fs.existsSync(botFile)) {
    return res.status(404).json({ ok: false, error: 'bot_not_found' });
  }
  res.json({ ok: true, bot: readJson(botFile, {}) });
});

app.get('/api/files', requireAdmin, (_req, res) => {
  const bots = fs.readdirSync(BOTS_DIR).filter((f) => f.endsWith('.json')).sort();
  const daily = fs.readdirSync(DAILY_DIR).filter((f) => f.endsWith('.json')).sort().reverse();
  res.json({ ok: true, bots, daily });
});

app.post('/api/command', requireAdmin, (req, res) => {
  const botKey = safeName(req.body?.botKey);
  const cmd = String(req.body?.cmd || '').trim().toLowerCase();
  const allowed = new Set(['close_all', 'close_buy', 'close_sell', 'close_loss', 'pause', 'resume']);

  if (!botKey || !cmd || !allowed.has(cmd)) {
    return res.status(400).json({ ok: false, error: 'invalid_command' });
  }

  const state = readJson(STATE_FILE, { bots: {}, commands: {}, meta: {} });
  if (!state.bots?.[botKey]) {
    return res.status(404).json({ ok: false, error: 'bot_not_found' });
  }

  const item = {
    nonce: crypto.randomUUID(),
    cmd,
    status: 'pending',
    createdAt: new Date().toISOString(),
    createdBy: 'admin',
  };

  state.commands = state.commands || {};
  state.commands[botKey] = state.commands[botKey] || [];
  state.commands[botKey].push(item);
  state.commands[botKey] = state.commands[botKey].slice(-COMMAND_LIMIT_PER_BOT);
  state.meta = state.meta || {};
  state.meta.updatedAt = new Date().toISOString();
  writeJsonAtomic(STATE_FILE, state);

  res.json({ ok: true, item });
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`EA Dashboard running on port ${PORT}`);
  console.log(`DATA_DIR=${DATA_DIR}`);
  console.log(`STATE_FILE=${STATE_FILE}`);
});
