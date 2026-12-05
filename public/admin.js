requireSession();
if (!getUser() || getUser().role !== 'admin') window.location.href = 'dashboard.html';

const rows = document.getElementById('rows');
const msg = document.getElementById('msg');

async function load() {
  try {
    const data = await api('/api/admin/accounts');

    document.getElementById('s-customers').textContent = data.stats.customers;
    document.getElementById('s-balance').textContent = rupees(data.stats.totalBalance);
    document.getElementById('s-tx').textContent = data.stats.transactions;

    rows.innerHTML = '';
    data.accounts.forEach((acct) => {
      const tr = document.createElement('tr');

      const who = document.createElement('td');
      who.textContent = `${acct.name} (${acct.email})`;

      const num = document.createElement('td');
      num.textContent = acct.account_number;

      const bal = document.createElement('td');
      bal.textContent = rupees(acct.balance);

      const status = document.createElement('td');
      status.textContent = acct.status === 'active' ? 'Active' : 'Frozen';

      const action = document.createElement('td');
      const btn = document.createElement('button');
      const freezing = acct.status === 'active';
      btn.textContent = freezing ? 'Freeze' : 'Unfreeze';
      if (freezing) btn.className = 'danger';
      btn.addEventListener('click', async () => {
        if (!confirm(`${btn.textContent} the account of ${acct.name}?`)) return;
        try {
          await api(`/api/admin/accounts/${acct.id}/status`, {
            method: 'POST',
            body: JSON.stringify({ status: freezing ? 'frozen' : 'active' }),
          });
          load();
        } catch (err) {
          showMessage(msg, err.message, 'err');
        }
      });
      action.appendChild(btn);

      tr.append(who, num, bal, status, action);
      rows.appendChild(tr);
    });
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
}

load();
