const request = require('supertest');
const child = require('child_process');
const app = require('../server');

describe('playerctl related endpoints', () => {
  beforeEach(() => {
    // prevent accidental real playerctl calls
    jest.spyOn(child, 'exec').mockImplementation((cmd, cb) => cb(null, '', ''));
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('/control/play-pause calls execFile and returns 200', async () => {
    const spy = jest.spyOn(child, 'execFile').mockImplementation((cmd, args, cb) => cb(null, '', ''));
    const res = await request(app).get('/control/play-pause');
    expect(res.statusCode).toBe(200);
    expect(spy).toHaveBeenCalledWith('playerctl', ['play-pause'], expect.any(Function));
  });

  test('/info on exec error -> 502', async () => {
    jest.spyOn(child, 'exec').mockImplementation((cmd, cb) => cb(new Error('fail'), '', 'stderr'));
    const res = await request(app).get('/info');
    expect(res.statusCode).toBe(502);
    expect(res.text).toContain('none');
  });

  test('/info empty stdout -> 204', async () => {
    jest.spyOn(child, 'exec').mockImplementation((cmd, cb) => cb(null, '', ''));
    const res = await request(app).get('/info');
    expect(res.statusCode).toBe(204);
  });

  test('/info valid stdout -> 200 and returns body', async () => {
    const fake = 'player||title||artist||file:///tmp/a.jpg||10||100';
    jest.spyOn(child, 'exec').mockImplementation((cmd, cb) => cb(null, fake, ''));
    const res = await request(app).get('/info');
    expect(res.statusCode).toBe(200);
    expect(res.text).toBe(fake);
  });
});