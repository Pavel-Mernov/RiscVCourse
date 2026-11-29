import axios from "axios";
import type { NextFunction, Request, Response } from "express";
import { CLIENT_ID, CLIENT_SECRET, KEYCLOAK_URL, REALM } from "./env";

export type CourseRole = "student" | "teacher";

export interface AuthenticatedUser {
  id: string;
  username: string;
  email?: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      authenticatedUser?: AuthenticatedUser;
    }
  }
}

export const getAdminAccessToken = async (): Promise<string> => {
  const response = await axios.post(
    `${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/token`,
    new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "client_credentials",
    }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } },
  );

  return response.data.access_token as string;
};

const decodePayload = (token: string): Record<string, any> => {
  const payload = token.split(".")[1];
  if (!payload) throw new Error("Invalid access token");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
};

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  const match = header?.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: "Bearer access token is required" });
    return;
  }

  try {
    const token = match[1]!;
    const [userinfoResponse, payload] = await Promise.all([
      axios.get(`${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/userinfo`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      Promise.resolve(decodePayload(token)),
    ]);
    const info = userinfoResponse.data;
    req.authenticatedUser = {
      id: info.sub,
      username: info.preferred_username,
      email: info.email,
      roles: Array.isArray(payload.realm_access?.roles) ? payload.realm_access.roles : [],
    };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired access token" });
  }
};

export const requireTeacher = (req: Request, res: Response, next: NextFunction) => {
  if (!req.authenticatedUser?.roles.includes("teacher")) {
    res.status(403).json({ error: "Teacher role is required" });
    return;
  }
  next();
};

export const keycloakAdminHeaders = (token: string) => ({
  headers: { Authorization: `Bearer ${token}` },
});
