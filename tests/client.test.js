const request = require('supertest');
const app = require('../server');

describe('client push endpoints', () => {
  test('POST /client/:id/now without token blocked when SHARE_TOKEN set', async () => {
    process.env.SHARE_TOKEN = 'secret';
    const res = await request(app).post('/client/foo/now').send({ title: 'a' });
    expect(res.statusCode).toBe(403);
    delete process.env.SHARE_TOKEN;
  });

  test('POST and GET flow', async () => {
    const id = 'test123';
    const meta = { title: 'X', artist: 'Y', art: 'https://x/y.jpg', pos: 10, len: 100 };
    const post = await request(app).post(`/client/${id}/now`).send(meta);
    expect(post.statusCode).toBe(200);
    const get = await request(app).get(`/client/${id}/now`);
    expect(get.statusCode).toBe(200);
    expect(get.body.title).toBe('X');
  });
});