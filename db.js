// Database setup. Money is stored as whole PAISE (integers), never decimals,
// because decimals like 0.1 + 0.2 cause rounding errors. 100 paise = Rs 1.
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const db = new DatabaseSync('bank.db');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',      -- 'customer' or 'admin'
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE NOT NULL,
    account_number TEXT UNIQUE NOT NULL,
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),  -- safety net: can never go negative
    status TEXT NOT NULL DEFAULT 'active',      -- 'active' or 'frozen'
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    type TEXT NOT NULL,            -- deposit, withdrawal, transfer_in, transfer_out
    amount INTEGER NOT NULL,       -- in paise, always positive
    balance_after INTEGER NOT NULL,
    counterparty TEXT,             -- the other account number for transfers
    note TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (account_id) REFERENCES accounts(id)
  );

  CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions (account_id, id DESC);
`);

// Create a demo admin the first time the app runs.
const hasAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin'").get();
if (!hasAdmin) {
  const password = process.env.ADMIN_PASSWORD || 'admin12345';
  db.prepare("INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, 'admin')").run(
    'Bank Admin',
    'admin@bank.com',
    bcrypt.hashSync(password, 10)
  );
  console.log('Created admin login: admin@bank.com');
}

module.exports = db;
