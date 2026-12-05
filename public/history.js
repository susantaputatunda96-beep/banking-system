requireSession();

const PAGE_SIZE = 20;
const list = document.getElementById('list');
const moreBtn = document.getElementById('more');
const msg = document.getElementById('msg');
const filtersEl = document.getElementById('filters');

const filters = [
  ['all', 'All'],
  ['deposit', 'Deposits'],
  ['withdrawal', 'Withdrawals'],
  ['transfer', 'Transfers'],
];

let activeType = 'all';
let loaded = 0;

function renderFilters() {
  filtersEl.innerHTML = '';
  filters.forEach(([type, label]) => {
    const btn = document.createElement('button');
    btn.className = 'tab' + (type === activeType ? ' active' : '');
    btn.textContent = label;
    btn.addEventListener('click', () => {
      activeType = type;
      renderFilters();
      load(true);
    });
    filtersEl.appendChild(btn);
  });
}

async function load(reset) {
  if (reset) loaded = 0;
  try {
    const data = await api(`/api/transactions?type=${activeType}&limit=${PAGE_SIZE}&offset=${loaded}`);
    renderTransactions(list, data.transactions, !reset);
    loaded += data.transactions.length;
    moreBtn.hidden = loaded >= data.total;
    showMessage(msg, '');
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
}

moreBtn.addEventListener('click', () => load(false));

// Download the CSV file. We use fetch so the login token is sent.
document.getElementById('export').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/transactions/export', {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) throw new Error('Could not download the statement.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'statement.csv';
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
});

renderFilters();
load(true);
