'use strict';

(() => {
  const { api } = window.Meridian;
  const form = document.getElementById('admin-login-form');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const toggleBtn = document.getElementById('toggle-password');
  const errorEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit');

  // If already logged in as admin, go straight to dashboard
  api('/api/auth/me')
    .then((res) => {
      if (res.authenticated) {
        window.location.replace('/admin');
      }
    })
    .catch(() => {});

  toggleBtn.addEventListener('click', () => {
    const isHidden = passwordInput.type === 'password';
    passwordInput.type = isHidden ? 'text' : 'password';
    toggleBtn.textContent = isHidden ? 'Hide' : 'Show';
    toggleBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.classList.remove('is-visible');
    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username || !password) {
      errorEl.textContent = 'Please enter both username and password.';
      errorEl.classList.add('is-visible');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in…';
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      window.location.href = '/admin';
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.classList.add('is-visible');
      passwordInput.select();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In to Newsroom';
    }
  });
})();
