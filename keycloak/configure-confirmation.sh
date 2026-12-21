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

# Realm import only initializes new installations. Reconcile this client's
# access-token audience on existing installations without replacing other mappers.
mappers="clients/$client_id/protocol-mappers/models"
rows="$("$KCADM" get "$mappers" -r riscvcourse --fields id,name --format csv --noquotes)"
mapper_id="$(printf '%s\n' "$rows" | sed -n 's/^\([a-zA-Z0-9_-][a-zA-Z0-9_-]*\),riscvcourse-agent-audience$/\1/p')"
if [ -n "$mapper_id" ]; then
  set -- update "$mappers/$mapper_id" -n -s "id=$mapper_id"
else
  set -- create "$mappers"
fi
"$KCADM" "$@" -r riscvcourse \
  -s name=riscvcourse-agent-audience \
  -s protocol=openid-connect \
  -s protocolMapper=oidc-audience-mapper \
  -s 'config={"included.custom.audience":"riscvcourse-agent","access.token.claim":"true","id.token.claim":"false"}'

# Keycloak supplies sub through the built-in basic client scope.
scopes="$("$KCADM" get client-scopes -r riscvcourse --fields id,name --format csv --noquotes)"
basic_scope_id="$(printf '%s\n' "$scopes" | sed -n 's/^\([a-zA-Z0-9_-][a-zA-Z0-9_-]*\),basic$/\1/p')"
if [ -z "$basic_scope_id" ]; then
  echo "Could not find the built-in Keycloak basic client scope" >&2
  exit 1
fi
"$KCADM" update "clients/$client_id/default-client-scopes/$basic_scope_id" -r riscvcourse -n

echo "RiscVCourse confirmation, redirect URIs, Agent Service audience and basic scope configured."
