import controller from '../../controllers/controller';
import axios from 'axios';

const { login } = controller;

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

const mockResponse = () => {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.cookie = jest.fn();
  return res;
};

describe('login (unit)', () => {

  it('should return 400 if login is empty', async () => {
    const req: any = { body: { login: '', password: '123' } };
    const res = mockResponse();

    await login(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('should return 400 if password is empty', async () => {
    const req: any = { body: { login: 'user', password: '' } };
    const res = mockResponse();

    await login(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('should return accessToken on success', async () => {
    mockedAxios.post.mockResolvedValue({
      data: {
        access_token: 'access',
        refresh_token: 'refresh'
      }
    });

    const req: any = { body: { login: 'user', password: '123' } };
    const res = mockResponse();

    await login(req, res);

    expect(res.cookie).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ accessToken: 'access' });
  });

  it.each([
    [400, 'invalid_grant', 'Invalid user credentials', 401],
    [400, 'invalid_grant', 'Account is not fully set up', 403],
    [401, 'invalid_client', 'Invalid client credentials', 502],
    [503, undefined, undefined, 502],
  ])('maps Keycloak status %s (%s, %s) to %s', async (status, error, error_description, expected) => {
    mockedAxios.isAxiosError.mockReturnValueOnce(true);
    mockedAxios.post.mockRejectedValueOnce({ response: { status, data: { error, error_description } } });

    const req: any = { body: { login: 'user', password: '123' } };
    const res = mockResponse();

    await login(req, res);

    expect(res.status).toHaveBeenCalledWith(expected);
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('returns 502 if Keycloak cannot be reached', async () => {
    mockedAxios.post.mockRejectedValueOnce(new Error('Connection refused'));
    const res = mockResponse();

    await login({ body: { login: 'user', password: '123' }, cookies: {} }, res);

    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith({ error: 'Authentication service unavailable' });
  });
});
