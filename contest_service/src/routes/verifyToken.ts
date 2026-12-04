import jwt, { type JwtPayload } from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';

const realm = process.env.KEYCLOAK_REALM ?? 'riscvcourse';
const internalUrl = process.env.KEYCLOAK_URL ?? 'http://keycloak:8080';
const issuer = process.env.KEYCLOAK_ISSUER ?? `https://auth.riscvcourse.ru/realms/${realm}`;
const client = jwksClient({ jwksUri: `${internalUrl}/realms/${realm}/protocol/openid-connect/certs`, cache: true, rateLimit: true });

export function verifyToken(token: string, { failOnKeyLookupError = false } = {}): Promise<JwtPayload | null> {
  return new Promise((resolve, reject) => {
    jwt.verify(token, (header, callback) => {
      if (!header.kid) return callback(new Error('Token has no key id'));
      client.getSigningKey(header.kid, (error, key) => {
        if (failOnKeyLookupError && error && error.name !== 'SigningKeyNotFoundError') reject(error);
        callback(error, key?.getPublicKey());
      });
    }, { algorithms: ['RS256'], issuer }, (error, payload) => {
      resolve(!error && payload && typeof payload !== 'string' ? payload : null);
    });
  });
}
