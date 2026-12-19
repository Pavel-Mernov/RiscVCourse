#!/bin/sh
set -eu

KCADM=/opt/keycloak/bin/kcadm.sh

until "$KCADM" config credentials \
  --server http://keycloak:8080 \
  --realm master \
  --user "$KEYCLOAK_ADMIN" \
  --password "$KEYCLOAK_ADMIN_PASSWORD" >/dev/null 2>&1; do
  echo "Waiting for Keycloak..."
  sleep 3
done

"$KCADM" update realms/riscvcourse \
  -s emailTheme=riscvcourse \
  -s loginTheme=riscvcourse \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["ru"]' \
  -s defaultLocale=ru \
  -s smtpServer.fromDisplayName=riscvcourse.ru \
  -s "browserSecurityHeaders.contentSecurityPolicy=frame-src 'self'; frame-ancestors 'self' https://confirm.riscvcourse.ru; object-src 'none';"

if [ -n "${KC_SMTP_FROM:-}" ]; then
  "$KCADM" update realms/riscvcourse -s "smtpServer.from=$KC_SMTP_FROM"
fi

client_id="$($KCADM get clients -r riscvcourse -q clientId=riscvcourse-auth-service --fields id \
  | tr -d '\n' \
  | sed -n 's/.*"id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"

if [ -z "$client_id" ]; then
  echo "Could not find riscvcourse-auth-service client" >&2
  exit 1
fi

"$KCADM" update "clients/$client_id" -r riscvcourse \
  -s 'redirectUris=["https://confirm.riscvcourse.ru/*","https://login.riscvcourse.ru/*"]'

echo "RiscVCourse confirmation theme and redirect URI configured."
