const request = require('supertest');
const child = require('child_process');
const app = require('../server');

describe('server endpoints', () => {
  beforeEach(() => {
    // prevent real playerctl calls from failing tests
    jest.spyOn(child, 'exec').mockImplementation((cmd, cb) => cb(null, '', ''));
  });
  afterEach(() => jest.restoreAllMocks());

  test('/art missing src -> 400', async () => {
    const res = await request(app).get('/art');
    expect(res.statusCode).toBe(400);
  });

  test('/art unsupported protocol -> 400', async () => {
    const res = await request(app).get('/art').query({ src: 'ftp://example.com/a.jpg' });
    expect(res.statusCode).toBe(400);
  });

  test('/art disallowed host -> 403', async () => {
    // set whitelist so example.com is disallowed
    process.env.ART_ALLOWED_HOSTS = 'upload.wikimedia.org';
    const axios = require('axios');
    const spy = jest.spyOn(axios, 'get');
    const res = await request(app).get('/art').query({ src: 'https://example.com/a.jpg' });
    expect(res.statusCode).toBe(403);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    delete process.env.ART_ALLOWED_HOSTS;
  });

  test('/control invalid -> 400', async () => {
    const res = await request(app).get('/control/invalid');
    expect(res.statusCode).toBe(400);
  });

  test('/info returns handled status (<500)', async () => {
    const res = await request(app).get('/info');
    expect(res.statusCode).toBeLessThan(500);
  });
});