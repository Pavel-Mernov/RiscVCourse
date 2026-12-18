import axios from "axios";
import userController from "../../controllers/userController";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

const mockResponse = () => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
};

describe("forgotPassword (unit)", () => {
  beforeEach(() => jest.resetAllMocks());

  it("asks Keycloak to email an UPDATE_PASSWORD action", async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { access_token: "service-token" } });
    mockedAxios.get.mockResolvedValueOnce({ data: [{ id: "user-id" }] });
    mockedAxios.put.mockResolvedValueOnce({ data: {} });
    const res = mockResponse();

    await userController.forgotPassword({ body: { email: " User@Example.com " } } as any, res, jest.fn());

    expect(mockedAxios.put).toHaveBeenCalledWith(
      expect.stringContaining("/users/user-id/execute-actions-email"),
      ["UPDATE_PASSWORD"],
      expect.objectContaining({
        params: expect.objectContaining({ redirect_uri: expect.stringContaining("status=password-reset-success") }),
      }),
    );
    expect(res.status).toHaveBeenCalledWith(204);
  });

  it("returns the same success response for an unknown email", async () => {
    mockedAxios.post.mockResolvedValueOnce({ data: { access_token: "service-token" } });
    mockedAxios.get.mockResolvedValueOnce({ data: [] });
    const res = mockResponse();

    await userController.forgotPassword({ body: { email: "missing@example.com" } } as any, res, jest.fn());

    expect(mockedAxios.put).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(204);
  });
});
