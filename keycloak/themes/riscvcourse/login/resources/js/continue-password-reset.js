const link = document.getElementById('proceedWithAction');

if (link && window.parent !== window && document.referrer) {
  const parent = new URL(document.referrer);
  const next = new URL(link.href);

  if (parent.origin === 'https://confirm.riscvcourse.ru' &&
      next.origin === window.location.origin &&
      next.pathname === '/realms/riscvcourse/login-actions/action-token') {
    document.body.hidden = true;
    window.location.replace(next.href);
  }
}

const completion = document.getElementById('backToApplication');
if (window.parent !== window && document.querySelector('[data-account-updated]')) {
  // Some execute-actions sessions render Keycloak's generic success page.
  window.location.replace('https://confirm.riscvcourse.ru/?status=password-reset-success');
} else if (completion && window.parent !== window) {
  const next = new URL(completion.href);
  if (next.origin === 'https://confirm.riscvcourse.ru' && next.pathname === '/' &&
      next.searchParams.get('status') === 'password-reset-success') {
    window.location.replace(next.href);
  }
}
