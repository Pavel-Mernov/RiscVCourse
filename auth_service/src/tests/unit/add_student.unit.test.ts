import axios from "axios";
import userController from "../../controllers/userController";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

const mockResponse = () => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe("addStudent (unit)", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("stores the authenticated teacher email as the added_by Keycloak attribute", async () => {
    mockedAxios.post
      .mockResolvedValueOnce({ data: { access_token: "service-token" } })
      .mockResolvedValueOnce({ headers: { location: "http://keycloak/users/student-id" } })
      .mockResolvedValueOnce({ data: {} });
    mockedAxios.get
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: { id: "student-role", name: "student" } });
    mockedAxios.put.mockResolvedValueOnce({ data: {} });

    const req: any = {
      body: {
        email: "Student@edu.hse.ru",
        password: "password123",
        firstName: "Ivan",
        lastName: "Ivanov",
      },
      authenticatedUser: {
        email: "Teacher@edu.hse.ru",
        roles: ["teacher"],
      },
    };
    const res = mockResponse();

    await userController.addStudent(req, res, jest.fn());

    expect(mockedAxios.post).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("/admin/realms/"),
      expect.objectContaining({
        email: "student@edu.hse.ru",
        attributes: { added_by: ["teacher@edu.hse.ru"] },
      }),
      expect.anything(),
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      email: "student@edu.hse.ru",
      role: "student",
      added_by: "teacher@edu.hse.ru",
    }));
  });

  it("blocks self-registration for an existing email before creating a user", async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { access_token: "service-token" } });
    mockedAxios.get.mockResolvedValueOnce({ data: [{ id: "existing-user" }] });
    const req: any = { body: { email: " Existing@Example.com ", password: "password123", role: "student" } };
    const res = mockResponse();

    await userController.register(req, res, jest.fn());

    expect(mockedAxios.get).toHaveBeenCalledWith(expect.stringContaining("/users"), expect.objectContaining({
      params: { email: "existing@example.com", exact: true, max: 1 },
    }));
    expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(409);
  });

  it("does not create a student when the teacher token has no email", async () => {
    const req: any = {
      body: { email: "student@edu.hse.ru", password: "password123" },
      authenticatedUser: { roles: ["teacher"] },
    };
    const res = mockResponse();

    await userController.addStudent(req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: "Authenticated teacher email is required" });
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });
});
