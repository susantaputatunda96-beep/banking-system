function goHome(user) {
  window.location.href = user.role === 'admin' ? 'admin.html' : 'dashboard.html';
}

if (getToken() && getUser()) goHome(getUser());

let mode = 'login'; // or 'signup'

const heading = document.getElementById('heading');
const nameField = document.getElementById('name-field');
const submitBtn = document.getElementById('submit');
const switchBtn = document.getElementById('switch');
const switchText = document.getElementById('switch-text');
const errorEl = document.getElementById('error');

switchBtn.addEventListener('click', () => {
  mode = mode === 'login' ? 'signup' : 'login';
  const isLogin = mode === 'login';
  heading.textContent = isLogin ? 'Log in' : 'Open an account';
  nameField.hidden = isLogin;
  submitBtn.textContent = isLogin ? 'Log in' : 'Create account';
  switchText.textContent = isLogin ? 'New customer?' : 'Already a customer?';
  switchBtn.textContent = isLogin ? 'Open an account' : 'Log in';
  errorEl.textContent = '';
});

submitBtn.addEventListener('click', async () => {
  errorEl.textContent = '';
  const body = {
    name: document.getElementById('name').value,
    email: document.getElementById('email').value,
    password: document.getElementById('password').value,
  };

  try {
    submitBtn.disabled = true;
    const res = await fetch(`/api/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();

    if (!res.ok) {
      errorEl.textContent = data.error;
      return;
    }

    saveSession(data.token, data.user);
    goHome(data.user);
  } catch (err) {
    errorEl.textContent = 'Could not reach the server. Try again.';
  } finally {
    submitBtn.disabled = false;
  }
});
