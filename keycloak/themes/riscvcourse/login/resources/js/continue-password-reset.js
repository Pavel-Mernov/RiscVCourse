const link = document.getElementById('proceedWithAction');

if (link && window.parent !== window && document.referrer) {
  const parent = new URL(document.referrer);
  const next = new URL(link.href);

  if (parent.origin === 'https://confirm.riscvcourse.ru' &&
      next.origin === window.location.origin &&
      next.pathname === '/realms/riscvcourse/login-actions/action-token') {
    window.location.replace(next.href);
  }
}
