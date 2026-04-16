const state = {
  token: localStorage.getItem('ea_admin_token') || '',
  bots: [],
  search: '',
};

const botList = document.getElementById('botList');
const template = document.getElementById('botCardTemplate');
const searchInput = document.getElementById('searchInput');
const refreshBtn = document.getElementById('refreshBtn');
const adminToggle = document.getElementById('adminToggle');
const loginModal = document.getElementById('loginModal');
const pinInput = document.getElementById('pinInput');
const submitLogin = document.getElementById('submitLogin');
const cancelLogin = document.getElementById('cancelLogin');
const loginMsg = document.getElementById('loginMsg');

const statBots = document.getElementById('statBots');
const statRunning = document.getElementById('statRunning');
const statPaused = document.getElementById('statPaused');
const statBalance = document.getElementById('statBalance');
const statEquity = document.getElementById('statEquity');
const updatedAt = document.getElementById('updatedAt');

function fmtMoney(value) {
  const n = Number(value || 0);
  return n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}

function ago(iso) {
  if (!iso) return 'Chưa có';
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.max(0, Math.floor(diff / 1000));
  if (sec < 60) return `${sec}s trước`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m trước`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h trước`;
  return `${Math.floor(hrs / 24)}d trước`;
}

function sigText(value) {
  const v = Number(value || 0);
  if (v === 1) return 'BUY';
  if (v === -1) return 'SELL';
  return 'WAIT';
}

function toneClass(text) {
  const t = String(text || '').toLowerCase();
  if (t.includes('run') || t.includes('buy') || t.includes('resume') || t.includes('on')) return 'green';
  if (t.includes('pause') || t.includes('loss') || t.includes('sell') || t.includes('close')) return 'yellow';
  if (t.includes('wait') || t.includes('idle')) return 'blue';
  return '';
}

function statusClass(bot) {
  if (bot.isOnline && String(bot.status).toUpperCase() === 'RUNNING') return 'green';
  if (String(bot.status).toUpperCase() === 'PAUSED') return 'yellow';
  return 'red';
}

async function fetchState() {
  const res = await fetch('/api/state');
  const data = await res.json();
  if (!data.ok) throw new Error('state_load_failed');
  state.bots = data.bots || [];
  renderStats();
  renderBots();
  updatedAt.textContent = `Cập nhật ${new Date().toLocaleTimeString('vi-VN')}`;
}

function renderStats() {
  const bots = state.bots;
  statBots.textContent = bots.length;
  statRunning.textContent = bots.filter((b) => String(b.status).toUpperCase() === 'RUNNING').length;
  statPaused.textContent = bots.filter((b) => String(b.status).toUpperCase() === 'PAUSED').length;
  statBalance.textContent = fmtMoney(bots.reduce((sum, b) => sum + Number(b.balance || 0), 0));
  statEquity.textContent = fmtMoney(bots.reduce((sum, b) => sum + Number(b.equity || 0), 0));
}

function renderBots() {
  const q = state.search.trim().toLowerCase();
  const bots = state.bots.filter((bot) => {
    if (!q) return true;
    return [bot.bot, bot.symbol, bot.id, bot.botKey].join(' ').toLowerCase().includes(q);
  });

  botList.innerHTML = '';
  if (!bots.length) {
    botList.innerHTML = '<div class="storage-card"><strong>Không có bot phù hợp.</strong></div>';
    return;
  }

  for (const bot of bots) {
    const node = template.content.firstElementChild.cloneNode(true);
    node.querySelector('.bot-name').textContent = bot.bot;
    node.querySelector('.bot-sub').textContent = `${bot.symbol} • ID ${bot.id} • ${bot.botKey}`;

    const statusChip = node.querySelector('.status-chip');
    statusChip.textContent = bot.status || 'UNKNOWN';
    statusChip.classList.add(statusClass(bot));

    const dot = node.querySelector('.online-dot');
    if (bot.isOnline) dot.classList.add('live');

    node.querySelector('.balance').textContent = fmtMoney(bot.balance);
    node.querySelector('.equity').textContent = fmtMoney(bot.equity);

    const profit = node.querySelector('.profit');
    profit.textContent = `${fmtMoney(bot.realProfit)} (${fmtMoney(bot.realPct)}%)`;
    profit.classList.add(Number(bot.realProfit) >= 0 ? 'green' : 'red');

    const dd = node.querySelector('.dd');
    dd.textContent = `${fmtMoney(bot.dd)}%`;
    dd.classList.add(Number(bot.dd) > 0 ? 'yellow' : 'green');

    node.querySelector('.orders').textContent = `${bot.orders} | B${bot.buy}/S${bot.sell}`;
    node.querySelector('.remain').textContent = fmtMoney(bot.remain);

    const sigM5 = node.querySelector('.sigm5');
    const sigM1 = node.querySelector('.sigm1');
    const sigAll = node.querySelector('.sigall');
    sigM5.textContent = `M5: ${sigText(bot.sigm5)}`;
    sigM1.textContent = `M1: ${sigText(bot.sigm1)}`;
    sigAll.textContent = `ALL: ${sigText(bot.sigall)}`;
    [sigM5, sigM1, sigAll].forEach((el) => el.classList.add(toneClass(el.textContent)));

    const action = node.querySelector('.action');
    action.textContent = bot.action || '-';
    action.classList.add(toneClass(bot.action));

    node.querySelector('.hedge').textContent = bot.hedge || '-';
    node.querySelector('.dailyFile').textContent = bot.dailyFilename || '-';
    node.querySelector('.seen').textContent = ago(bot.lastSeenAt);

    const adminPanel = node.querySelector('.admin-panel');
    const cmdState = node.querySelector('.cmd-state');
    if (state.token) adminPanel.classList.remove('hidden');

    if (bot.latestCommand) {
      const last = bot.latestCommand;
      cmdState.textContent = `Lệnh gần nhất: ${last.cmd} • ${last.status}${last.result ? ` • ${last.result}` : ''}`;
    } else {
      cmdState.textContent = 'Chưa gửi lệnh admin';
    }

    node.querySelectorAll('[data-cmd]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        cmdState.textContent = 'Đang gửi lệnh...';
        try {
          await sendCommand(bot.botKey, btn.dataset.cmd);
          cmdState.textContent = `Đã xếp lệnh ${btn.dataset.cmd}`;
          await fetchState();
        } catch (error) {
          if (error.message === 'unauthorized') {
            logoutAdmin();
            cmdState.textContent = 'Hết phiên admin, đăng nhập lại.';
          } else {
            cmdState.textContent = 'Gửi lệnh thất bại.';
          }
        } finally {
          btn.disabled = false;
        }
      });
    });

    botList.appendChild(node);
  }
}

async function sendCommand(botKey, cmd) {
  const res = await fetch('/api/command', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${state.token}`,
    },
    body: JSON.stringify({ botKey, cmd }),
  });
  if (res.status === 401) throw new Error('unauthorized');
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'command_failed');
}

async function loginAdmin() {
  loginMsg.textContent = 'Đang kiểm tra...';
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: pinInput.value.trim() }),
  });
  const data = await res.json();
  if (!data.ok) {
    loginMsg.textContent = 'Sai PIN.';
    return;
  }
  state.token = data.token;
  localStorage.setItem('ea_admin_token', data.token);
  loginModal.classList.add('hidden');
  pinInput.value = '';
  loginMsg.textContent = '';
  adminToggle.textContent = 'Admin ON';
  renderBots();
}

function logoutAdmin() {
  state.token = '';
  localStorage.removeItem('ea_admin_token');
  adminToggle.textContent = 'Admin';
  renderBots();
}

searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderBots();
});

refreshBtn.addEventListener('click', fetchState);
adminToggle.addEventListener('click', () => {
  if (state.token) {
    logoutAdmin();
    return;
  }
  loginModal.classList.remove('hidden');
  pinInput.focus();
});
submitLogin.addEventListener('click', loginAdmin);
cancelLogin.addEventListener('click', () => loginModal.classList.add('hidden'));
pinInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loginAdmin();
});

if (state.token) adminToggle.textContent = 'Admin ON';
fetchState();
setInterval(fetchState, 3000);
