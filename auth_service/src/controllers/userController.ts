import axios from "axios";
import type { RequestHandler } from "express";
import { CLIENT_ID, CONFIRM_APP_URL, EMAIL_VERIFICATION_ENABLED, KEYCLOAK_URL, REALM } from "../env";
import { getAdminAccessToken, keycloakAdminHeaders, type CourseRole } from "../keycloak";

interface KeycloakUser {
  email?: string | null;
  attributes?: Record<string, string[] | string | undefined>;
  [key: string]: unknown;
}

const getStringAttribute = (user: KeycloakUser, name: string): string | undefined => {
  const value = user.attributes?.[name];
  return Array.isArray(value) ? value[0] : value;
};

const getStudents: RequestHandler = async (req, res) => {
  if (!req.headers.authorization?.trim()) {
    res.status(401).json({ error: "Authorization header is required" });
    return;
  }
  try {
    const adminAccessToken = await getAdminAccessToken();
    const response = await axios.get(
      `${KEYCLOAK_URL}/admin/realms/${REALM}/roles/student/users`,
      { ...keycloakAdminHeaders(adminAccessToken), params: { first: 0, max: 1000 } },
    );
    const users = Array.isArray(response.data) ? (response.data as KeycloakUser[]) : [];
    const students = users.map((user: any) => {
      const addedBy = getStringAttribute(user, "added_by");
      return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        ...(addedBy ? { added_by: addedBy } : {}),
      };
    });

    res.json(students);
  } catch (error) {
    const details = axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error);

    console.log(JSON.stringify(details))

    res.status(500).json({
      error: "Failed to load students from Keycloak",
      details,
    });
  }
};

const getUserByEmail: RequestHandler = async (req, res) => {
  const email = String(req.params.email);
  if (!req.headers.authorization?.trim()) {
    res.status(401).json({ error: "Authorization header is required" });
    return;
  }
  const caller = req.authenticatedUser;
  if (caller && !caller.roles.includes("teacher") && caller.email?.toLowerCase() !== email.toLowerCase()) {
    res.status(403).json({ error: "You can only access your own profile" });
    return;
  }

  try {
    const adminAccessToken = await getAdminAccessToken();

    const response = await axios.get(
      `${KEYCLOAK_URL}/admin/realms/${REALM}/users`,
      {
        headers: {
          Authorization: `Bearer ${adminAccessToken}`,
        },
        params: {
          email,
        },
      }
    );

    const [user] = Array.isArray(response.data) ? response.data : [];

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(user);
  } catch (error) {
    const details = axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error);

    console.log(JSON.stringify(details))

    res.status(500).json({
      error: "Failed to load user from Keycloak",
      details,
    });
  }
};

interface CreateUserBody {
  email?: string;
  password?: string;
  firstName?: string;
  lastName?: string;
  role?: CourseRole;
}

const createUser = async (body: CreateUserBody, forcedRole?: CourseRole, addedBy?: string) => {
  const email = body.email?.trim().toLowerCase();
  const password = body.password;
  const role = forcedRole ?? body.role;
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) return { status: 400, error: "Valid email is required" };
  if (!password || password.length < 8) return { status: 400, error: "Password must contain at least 8 characters" };
  if (role !== "student" && role !== "teacher") return { status: 400, error: "Role must be student or teacher" };

  const adminToken = await getAdminAccessToken();
  const headers = keycloakAdminHeaders(adminToken);
  const existing = await axios.get(`${KEYCLOAK_URL}/admin/realms/${REALM}/users`, {
    ...headers,
    params: { email, exact: true, max: 1 },
  });
  if (!Array.isArray(existing.data)) throw new Error("Invalid Keycloak user lookup response");
  if (existing.data.length > 0) return { status: 409, error: "Этот email уже зарегистрирован." };

  const createResponse = await axios.post(
    `${KEYCLOAK_URL}/admin/realms/${REALM}/users`,
    {
      username: email,
      email,
      firstName: body.firstName?.trim(),
      lastName: body.lastName?.trim(),
      enabled: true,
      emailVerified: !EMAIL_VERIFICATION_ENABLED,
      requiredActions: EMAIL_VERIFICATION_ENABLED ? ["VERIFY_EMAIL"] : [],
      credentials: [{ type: "password", value: password, temporary: forcedRole === "student" }],
      ...(addedBy ? { attributes: { added_by: [addedBy] } } : {}),
    },
    headers,
  );
  const location = createResponse.headers.location as string | undefined;
  let userId = location?.split("/").pop();
  if (!userId) {
    const lookup = await axios.get(`${KEYCLOAK_URL}/admin/realms/${REALM}/users`, {
      ...headers,
      params: { email, exact: true },
    });
    userId = lookup.data?.[0]?.id;
  }
  if (!userId) throw new Error("Keycloak did not return the created user id");

  const userUrl = `${KEYCLOAK_URL}/admin/realms/${REALM}/users/${userId}`;
  try {
    const roleResponse = await axios.get(
      `${KEYCLOAK_URL}/admin/realms/${REALM}/roles/${role}`,
      headers,
    );
    await axios.post(`${userUrl}/role-mappings/realm`, [roleResponse.data], headers);
    const actions = [
      ...(EMAIL_VERIFICATION_ENABLED ? ["VERIFY_EMAIL"] : []),
      ...(forcedRole ? ["UPDATE_PASSWORD"] : []),
    ];
    if (actions.length) {
      await axios.put(`${userUrl}/execute-actions-email`, actions, {
        ...headers,
        params: {
          lifespan: 86400,
          client_id: CLIENT_ID,
          redirect_uri: `${CONFIRM_APP_URL}/?status=success`,
        },
      });
    }
  } catch (error) {
    try {
      await axios.delete(userUrl, headers);
    } catch {
      console.error("Could not remove incomplete Keycloak registration", userId);
    }
    throw error;
  }
  return {
    status: 201,
    user: {
      id: userId,
      email,
      firstName: body.firstName?.trim(),
      lastName: body.lastName?.trim(),
      role,
      emailVerificationRequired: EMAIL_VERIFICATION_ENABLED,
      ...(addedBy ? { added_by: addedBy } : {}),
    },
  };
};

const respondWithCreatedUser: RequestHandler = async (req, res) => {
  try {
    const result = await createUser(req.body);
    if ("error" in result) return void res.status(result.status).json({ error: result.error });
    res.status(201).json(result.user);
  } catch (error) {
    const details = axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error);
    console.error("Keycloak registration failed", details);
    const status = axios.isAxiosError(error) && error.response?.status === 409 ? 409 : 502;
    res.status(status).json({ error: status === 409 ? "Этот email уже зарегистрирован." : "Failed to create user in Keycloak" });
  }
};

const forgotPassword: RequestHandler = async (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
    res.status(400).json({ error: "Valid email is required" });
    return;
  }

  try {
    const headers = keycloakAdminHeaders(await getAdminAccessToken());
    const lookup = await axios.get(`${KEYCLOAK_URL}/admin/realms/${REALM}/users`, {
      ...headers,
      params: { email, exact: true, max: 1 },
    });
    if (!Array.isArray(lookup.data)) throw new Error("Invalid Keycloak user lookup response");
    const userId = lookup.data[0]?.id;
    if (userId) {
      await axios.put(
        `${KEYCLOAK_URL}/admin/realms/${REALM}/users/${userId}/execute-actions-email`,
        ["UPDATE_PASSWORD"],
        {
          ...headers,
          params: {
            lifespan: 3600,
            client_id: CLIENT_ID,
            redirect_uri: `${CONFIRM_APP_URL}/?status=password-reset-success`,
          },
        },
      );
    }
    // The same response for known and unknown addresses prevents account discovery.
    res.status(204).send();
  } catch (error) {
    const details = axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error);
    console.error("Keycloak password reset request failed", details);
    res.status(502).json({ error: "Failed to send password reset email" });
  }
};

const addStudent: RequestHandler = async (req, res) => {
  try {
    const teacherEmail = req.authenticatedUser?.email?.trim().toLowerCase();
    if (!teacherEmail) return void res.status(400).json({ error: "Authenticated teacher email is required" });
    const result = await createUser(req.body, "student", teacherEmail);
    if ("error" in result) return void res.status(result.status).json({ error: result.error });
    res.status(201).json(result.user);
  } catch (error) {
    const details = axios.isAxiosError(error) ? error.response?.data ?? error.message : String(error);
    console.error("Keycloak student creation failed", details);
    const status = axios.isAxiosError(error) && error.response?.status === 409 ? 409 : 502;
    res.status(status).json({ error: status === 409 ? "Этот email уже зарегистрирован." : "Failed to add student" });
  }
};


const listAccounts: RequestHandler = async (req, res) => {
  const role = req.query.role;
  if (role !== undefined && role !== "teacher") {
    res.status(400).json({ error: "Unsupported account role" });
    return;
  }
  try {
    const headers = keycloakAdminHeaders(await getAdminAccessToken());
    const path = role === "teacher" ? "roles/teacher/users" : "users";
    const accounts = new Map<string, { email: string; firstName: unknown; lastName: unknown }>();
    const pageSize = 100;
    for (let first = 0; ; first += pageSize) {
      const { data } = await axios.get<KeycloakUser[]>(`${KEYCLOAK_URL}/admin/realms/${REALM}/${path}`, {
        ...headers, params: { first, max: pageSize },
      });
      if (!Array.isArray(data)) throw new Error("Invalid account directory");
      for (const user of data) {
        const email = user.email?.trim().toLowerCase();
        if (email && user.enabled !== false && !user.serviceAccountClientId) {
          accounts.set(email, { email, firstName: user.firstName, lastName: user.lastName });
        }
      }
      if (data.length < pageSize) break;
    }
    res.json([...accounts.values()]);
  } catch {
    res.status(502).json({ error: "Не удалось загрузить список аккаунтов." });
  }
};

export default {
  listAccounts,
  getStudents,
  getUserByEmail,
  register: respondWithCreatedUser,
  forgotPassword,
  addStudent,
};
