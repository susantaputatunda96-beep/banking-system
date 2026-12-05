requireSession();
if (getUser() && getUser().role === 'admin') window.location.href = 'admin.html';

const msg = document.getElementById('msg');
let accountNumber = '';

async function refresh() {
  try {
    const me = await api('/api/me');
    const account = me.account;

    document.getElementById('welcome').textContent = `Hello, ${me.user.name.split(' ')[0]}`;
    document.getElementById('balance').textContent = rupees(account.balance);
    document.getElementById('acct-number').textContent = account.account_number;
    accountNumber = account.account_number;

    const status = document.getElementById('status');
    status.textContent = account.status === 'active' ? 'Active' : 'Frozen';
    status.className = 'status' + (account.status === 'frozen' ? ' frozen' : '');
    document.getElementById('frozen-banner').hidden = account.status !== 'frozen';

    const data = await api('/api/transactions?limit=5');
    renderTransactions(document.getElementById('recent'), data.transactions);
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
}

// ----- Tabs -----
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.panel').forEach((p) => (p.hidden = true));
    document.getElementById(`${tab.dataset.tab}-form`).hidden = false;
    showMessage(msg, '');
  });
});

// ----- Sending money requests -----
async function send(url, body, form) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api(url, { method: 'POST', body: JSON.stringify(body) });
    showMessage(msg, `Done. New balance: ${rupees(result.balance)}`, 'ok');
    form.reset();
    await refresh();
  } catch (err) {
    showMessage(msg, err.message, 'err');
  } finally {
    button.disabled = false;
  }
}

document.getElementById('deposit-form').addEventListener('submit', (e) => {
  e.preventDefault();
  send('/api/deposit', { amount: document.getElementById('deposit-amount').value }, e.target);
});

document.getElementById('withdraw-form').addEventListener('submit', (e) => {
  e.preventDefault();
  send('/api/withdraw', { amount: document.getElementById('withdraw-amount').value }, e.target);
});

document.getElementById('transfer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const toAccount = document.getElementById('to-account').value.trim();
  const amount = document.getElementById('transfer-amount').value.trim();
  const note = document.getElementById('transfer-note').value;

  try {
    // Step 1: find out who owns the account, so the user can double-check
    const recipient = await api(`/api/accounts/lookup/${encodeURIComponent(toAccount)}`);
    if (!confirm(`Send ₹${amount} to ${recipient.name} (account ${toAccount})?`)) return;
    // Step 2: do the transfer
    await send('/api/transfer', { toAccount, amount, note }, form);
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
});

document.getElementById('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(accountNumber);
    showMessage(msg, 'Account number copied.', 'ok');
  } catch (err) {
    showMessage(msg, 'Could not copy. Select the number and copy it manually.', 'err');
  }
});

refresh();
