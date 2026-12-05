// Shared by every page: session helpers, API calls, header, formatting.

function getToken() {
  return localStorage.getItem('token');
}

function getUser() {
  try {
    return JSON.parse(localStorage.getItem('user'));
  } catch (err) {
    return null;
  }
}

function saveSession(token, user) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'index.html';
}

function requireSession() {
  if (!getToken()) window.location.href = 'index.html';
}

// Paise (integer) -> "₹1,234.50"
function rupees(paise) {
  return '₹' + (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// SQLite stores UTC like "2026-11-16 10:30:00"
function formatDate(text) {
  return new Date(text.replace(' ', 'T') + 'Z').toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function showMessage(el, text, type) {
  el.textContent = text;
  el.className = 'msg ' + (type || '');
}

// Calls the API and attaches the login token
async function api(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
    },
  });

  if (res.status === 401) {
    logout();
    throw new Error('Please log in again.');
  }

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---------- Header ----------
function renderHeader() {
  const header = document.getElementById('header');
  if (!header) return;

  const user = getUser();
  const page = location.pathname.split('/').pop() || 'index.html';
  const links = [];

  if (user && user.role === 'admin') {
    links.push(['admin.html', 'Admin']);
  } else if (user) {
    links.push(['dashboard.html', 'Dashboard'], ['history.html', 'History'], ['settings.html', 'Settings']);
  }

  const nav = document.createElement('nav');
  links.forEach(([href, label]) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = label;
    if (href === page) a.className = 'current';
    nav.appendChild(a);
  });

  if (user) {
    const out = document.createElement('a');
    out.href = '#';
    out.textContent = 'Log out';
    out.addEventListener('click', (e) => {
      e.preventDefault();
      logout();
    });
    nav.appendChild(out);
  }

  const bar = document.createElement('div');
  bar.className = 'bar';
  bar.innerHTML = '<a class="brand" href="index.html">Meridian Bank</a>';
  bar.appendChild(nav);
  header.appendChild(bar);
}

// ---------- Transaction list (used on dashboard and history) ----------
function describe(tx) {
  if (tx.type === 'deposit') return 'Cash deposit';
  if (tx.type === 'withdrawal') return 'Cash withdrawal';
  if (tx.type === 'transfer_out') return `Transfer to ${tx.counterparty}`;
  return `Transfer from ${tx.counterparty}`;
}

function renderTransactions(container, transactions, append = false) {
  if (!append) container.innerHTML = '';

  if (transactions.length === 0 && !append) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = 'No transactions yet.';
    container.appendChild(empty);
    return;
  }

  transactions.forEach((tx) => {
    const credit = tx.type === 'deposit' || tx.type === 'transfer_in';

    const row = document.createElement('div');
    row.className = 'tx';

    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = describe(tx);
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = formatDate(tx.created_at) + (tx.note ? ` · ${tx.note}` : '');
    left.append(title, meta);

    const right = document.createElement('div');
    right.className = 'right';
    const amount = document.createElement('div');
    amount.className = 'amount ' + (credit ? 'credit' : 'debit');
    amount.textContent = (credit ? '+' : '−') + rupees(tx.amount);
    const bal = document.createElement('div');
    bal.className = 'meta';
    bal.textContent = 'Balance ' + rupees(tx.balance_after);
    right.append(amount, bal);

    row.append(left, right);
    container.appendChild(row);
  });
}

renderHeader();
