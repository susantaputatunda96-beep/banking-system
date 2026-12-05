const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const MAX_AMOUNT = 10000000; // Rs 1,00,000 per transaction, in paise

app.disable('x-powered-by');
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =====================================================================
// Helpers
// =====================================================================

class BankError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// Wraps a route so any error becomes a clean JSON response.
function safe(handler) {
  return (req, res) => {
    try {
      handler(req, res);
    } catch (err) {
      if (err instanceof BankError) return res.status(err.status).json({ error: err.message });
      console.error(err);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };
}

// Runs several database steps as ONE unit: all succeed, or none are saved.
function inTransaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// "250.50" -> 25050 paise. Returns null if invalid.
function toPaise(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(parseFloat(text) * 100);
  if (paise <= 0 || paise > MAX_AMOUNT) return null;
  return paise;
}

const AMOUNT_ERROR = 'Enter a valid amount (up to Rs 1,00,000, at most 2 decimal places).';

function cleanNote(note) {
  return String(note || '').trim().slice(0, 100) || null;
}

function generateAccountNumber() {
  while (true) {
    const number = '10' + String(crypto.randomInt(0, 100000000)).padStart(8, '0');
    const taken = db.prepare('SELECT id FROM accounts WHERE account_number = ?').get(number);
    if (!taken) return number;
  }
}

function insertTransaction(accountId, type, amount, balanceAfter, counterparty, note) {
  db.prepare(
    `INSERT INTO transactions (account_id, type, amount, balance_after, counterparty, note)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(accountId, type, amount, balanceAfter, counterparty, note);
}

function getAccountById(id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
}

function makeToken(user) {
  return jwt.sign({ id: user.id }, SECRET, { expiresIn: '2h' });
}

// =====================================================================
// Middleware
// =====================================================================

function requireLogin(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in.' });

  let user = null;
  try {
    const payload = jwt.verify(token, SECRET);
    user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(payload.id);
  } catch (err) {
    user = null;
  }
  if (!user) return res.status(401).json({ error: 'Session expired. Please log in again.' });

  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admins only.' });
  next();
}

function loadAccount(req, res, next) {
  const account = db.prepare('SELECT * FROM accounts WHERE user_id = ?').get(req.user.id);
  if (!account) return res.status(404).json({ error: 'No bank account found.' });
  req.account = account;
  next();
}

// =====================================================================
// Login protection: 5 wrong passwords locks that email+device for 15 minutes
// =====================================================================

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 5;
const attempts = new Map();

function isLockedOut(key) {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILS;
}

function recordFailure(key) {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) {
    attempts.set(key, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
}

// =====================================================================
// Auth routes
// =====================================================================

app.post('/api/signup', safe((req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (name.length < 2 || name.length > 60) throw new BankError('Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BankError('Enter a valid email.');
  if (password.length < 8) throw new BankError('Password must be at least 8 characters.');

  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    throw new BankError('That email is already registered.');
  }

  const user = inTransaction(() => {
    const result = db
      .prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'customer')")
      .run(name, email, bcrypt.hashSync(password, 10));
    const id = Number(result.lastInsertRowid);
    db.prepare('INSERT INTO accounts (user_id, account_number) VALUES (?, ?)').run(
      id,
      generateAccountNumber()
    );
    return { id, name, email, role: 'customer' };
  });

  res.status(201).json({ token: makeToken(user), user: { name, email, role: user.role } });
}));

app.post('/api/login', safe((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = `${email}|${req.ip}`;

  if (isLockedOut(key)) {
    throw new BankError('Too many failed attempts. Try again in 15 minutes.', 429);
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    recordFailure(key);
    throw new BankError('Wrong email or password.', 401);
  }

  attempts.delete(key);
  res.json({ token: makeToken(user), user: { name: user.name, email: user.email, role: user.role } });
}));

app.post('/api/change-password', requireLogin, safe((req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(current, user.password)) {
    throw new BankError('Current password is wrong.');
  }
  if (next.length < 8) throw new BankError('New password must be at least 8 characters.');

  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), user.id);
  res.json({ ok: true });
}));

// =====================================================================
// Account routes (customer)
// =====================================================================

app.get('/api/me', requireLogin, safe((req, res) => {
  const account = db
    .prepare('SELECT account_number, balance, status FROM accounts WHERE user_id = ?')
    .get(req.user.id);
  res.json({ user: req.user, account: account || null });
}));

// Lets the sender confirm WHO they are paying (name is partly hidden).
app.get('/api/accounts/lookup/:number', requireLogin, safe((req, res) => {
  const number = req.params.number;
  if (!/^\d{10}$/.test(number)) throw new BankError('Account numbers have 10 digits.');

  const row = db
    .prepare(
      `SELECT users.name FROM accounts JOIN users ON users.id = accounts.user_id
       WHERE accounts.account_number = ?`
    )
    .get(number);
  if (!row) throw new BankError('No account found with that number.', 404);

  const masked = row.name
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0] + '*'.repeat(Math.max(w.length - 1, 1)))
    .join(' ');
  res.json({ name: masked });
}));

app.post('/api/deposit', requireLogin, loadAccount, safe((req, res) => {
  const amount = toPaise(req.body.amount);
  if (!amount) throw new BankError(AMOUNT_ERROR);
  const note = cleanNote(req.body.note);

  const balance = inTransaction(() => {
    const account = getAccountById(req.account.id);
    if (account.status !== 'active') throw new BankError('Your account is frozen. Contact the bank.');

    const newBalance = account.balance + amount;
    db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(newBalance, account.id);
    insertTransaction(account.id, 'deposit', amount, newBalance, null, note);
    return newBalance;
  });

  res.json({ balance });
}));

app.post('/api/withdraw', requireLogin, loadAccount, safe((req, res) => {
  const amount = toPaise(req.body.amount);
  if (!amount) throw new BankError(AMOUNT_ERROR);
  const note = cleanNote(req.body.note);

  const balance = inTransaction(() => {
    const account = getAccountById(req.account.id);
    if (account.status !== 'active') throw new BankError('Your account is frozen. Contact the bank.');
    if (account.balance < amount) throw new BankError('Insufficient funds.');

    const newBalance = account.balance - amount;
    db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(newBalance, account.id);
    insertTransaction(account.id, 'withdrawal', amount, newBalance, null, note);
    return newBalance;
  });

  res.json({ balance });
}));

app.post('/api/transfer', requireLogin, loadAccount, safe((req, res) => {
  const amount = toPaise(req.body.amount);
  if (!amount) throw new BankError(AMOUNT_ERROR);
  const toNumber = String(req.body.toAccount || '').trim();
  const note = cleanNote(req.body.note);

  const balance = inTransaction(() => {
    const from = getAccountById(req.account.id);
    const to = db.prepare('SELECT * FROM accounts WHERE account_number = ?').get(toNumber);

    if (!to) throw new BankError('Recipient account not found.');
    if (to.id === from.id) throw new BankError("You can't transfer to your own account.");
    if (from.status !== 'active') throw new BankError('Your account is frozen. Contact the bank.');
    if (to.status !== 'active') throw new BankError('That account cannot receive transfers right now.');
    if (from.balance < amount) throw new BankError('Insufficient funds.');

    const fromBalance = from.balance - amount;
    const toBalance = to.balance + amount;

    db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(fromBalance, from.id);
    db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(toBalance, to.id);

    insertTransaction(from.id, 'transfer_out', amount, fromBalance, to.account_number, note);
    insertTransaction(to.id, 'transfer_in', amount, toBalance, from.account_number, note);
    return fromBalance;
  });

  res.json({ balance });
}));

app.get('/api/transactions', requireLogin, loadAccount, safe((req, res) => {
  const type = String(req.query.type || 'all');
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);

  let where = 'account_id = ?';
  const params = [req.account.id];
  if (type === 'deposit' || type === 'withdrawal') {
    where += ' AND type = ?';
    params.push(type);
  } else if (type === 'transfer') {
    where += " AND type IN ('transfer_in', 'transfer_out')";
  }

  const total = db.prepare(`SELECT COUNT(*) AS n FROM transactions WHERE ${where}`).get(...params).n;
  const transactions = db
    .prepare(
      `SELECT id, type, amount, balance_after, counterparty, note, created_at
       FROM transactions WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({ transactions, total });
}));

// Download full statement as a CSV file (opens in Excel)
app.get('/api/transactions/export', requireLogin, loadAccount, safe((req, res) => {
  const rows = db
    .prepare(
      `SELECT type, amount, balance_after, counterparty, note, created_at
       FROM transactions WHERE account_id = ? ORDER BY id ASC`
    )
    .all(req.account.id);

  // Text cells starting with = + - @ can run as formulas in Excel, so we neutralise them.
  const text = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };

  const lines = ['Date (UTC),Type,Amount (INR),Balance (INR),Other account,Note'];
  for (const r of rows) {
    const credit = r.type === 'deposit' || r.type === 'transfer_in';
    const signed = ((credit ? 1 : -1) * r.amount) / 100;
    lines.push(
      [text(r.created_at), text(r.type), signed.toFixed(2), (r.balance_after / 100).toFixed(2),
       text(r.counterparty), text(r.note)].join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="statement.csv"');
  res.send(lines.join('\n'));
}));

// =====================================================================
// Admin routes
// =====================================================================

app.get('/api/admin/accounts', requireLogin, requireAdmin, safe((req, res) => {
  const accounts = db
    .prepare(
      `SELECT accounts.id, accounts.account_number, accounts.balance, accounts.status,
              accounts.created_at, users.name, users.email
       FROM accounts JOIN users ON users.id = accounts.user_id
       ORDER BY accounts.id DESC`
    )
    .all();

  const stats = {
    customers: accounts.length,
    totalBalance: accounts.reduce((sum, a) => sum + a.balance, 0),
    transactions: db.prepare('SELECT COUNT(*) AS n FROM transactions').get().n,
  };
  res.json({ stats, accounts });
}));

app.post('/api/admin/accounts/:id/status', requireLogin, requireAdmin, safe((req, res) => {
  const status = req.body.status;
  if (status !== 'active' && status !== 'frozen') throw new BankError('Invalid status.');

  const result = db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(status, req.params.id);
  if (result.changes === 0) throw new BankError('Account not found.', 404);
  res.json({ ok: true });
}));

app.listen(PORT, () => console.log(`Bank running at http://localhost:${PORT}`));
