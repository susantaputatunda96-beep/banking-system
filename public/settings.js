requireSession();

const msg = document.getElementById('msg');

async function init() {
  try {
    const me = await api('/api/me');
    document.getElementById('name').textContent = me.user.name;
    document.getElementById('email').textContent = me.user.email;
    document.getElementById('acct').textContent = me.account ? me.account.account_number : 'None';
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
}

document.getElementById('pw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('current').value,
        newPassword: document.getElementById('new').value,
      }),
    });
    showMessage(msg, 'Password updated.', 'ok');
    e.target.reset();
  } catch (err) {
    showMessage(msg, err.message, 'err');
  }
});

init();
