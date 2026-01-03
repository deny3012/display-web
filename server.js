const express = require('express');
const child = require('child_process');
const path = require('path');

const app = express();
const PORT = 5000;

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.get('/info', (req, res) => {
    // Mantenemos playerName para saber qué icono usar si falla la carátula
    const format = '{{playerName}}||{{title}}||{{artist}}||{{mpris:artUrl}}||{{position}}||{{mpris:length}}';
    child.exec(`playerctl metadata --format "${format}"`, (err, stdout, stderr) => {
        if (err) {
            console.error('playerctl metadata error:', err, stderr);
            return res.status(502).send("none||---||---||||0||0");
        }
        const out = stdout ? stdout.trim() : '';
        if (!out) {
            console.warn('playerctl returned empty metadata');
            return res.status(204).send("none||---||---||||0||0");
        }
        res.send(out);
    });
});

const allowedControls = new Set(['previous', 'play-pause', 'next']);
app.get('/control/:cmd', (req, res) => {
    const cmd = req.params.cmd;
    if (!allowedControls.has(cmd)) return res.status(400).send('invalid command');

    child.execFile('playerctl', [cmd], (err, stdout, stderr) => {
        if (err) {
            console.error('playerctl error:', err, stderr);
            return res.status(500).send('error executing command');
        }
        res.send('ok');
    });
});

// Simple rate limiter for /art
const artRateMap = new Map(); // ip -> timestamps[]
const ART_RATE_WINDOW_MS = 60 * 1000; // 1 minute
const ART_RATE_MAX = 10; // max requests per IP per window
const MAX_ART_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_ALLOWED_HOSTS = []; // empty by default; require env var for hosts
const ALLOWED_IMAGE_CONTENT_TYPES = ['image/jpeg','image/png','image/webp','image/svg+xml','image/gif'];

// Simple in-memory LRU cache for image buffers
const artCache = new Map(); // url -> { buffer, contentType, size, ts }
const ART_CACHE_MAX_ITEMS = 50;
const ART_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function cacheGet(url) {
    const entry = artCache.get(url);
    if (!entry) return null;
    if (Date.now() - entry.ts > ART_CACHE_TTL_MS) { artCache.delete(url); return null; }
    // bump LRU
    artCache.delete(url);
    artCache.set(url, entry);
    return entry;
}
function cacheSet(url, entry) {
    if (artCache.size >= ART_CACHE_MAX_ITEMS) {
        // evict oldest
        const firstKey = artCache.keys().next().value;
        artCache.delete(firstKey);
    }
    artCache.set(url, entry);
}

// ========== Client push / client metadata store ==========
const clientStore = new Map(); // clientId -> { meta, ts }
const CLIENT_TTL_MS = 5 * 60 * 1000; // 5 minutes

function authShare(req) {
    const token = process.env.SHARE_TOKEN;
    if (!token) return true; // auth disabled
    const provided = req.query.token || req.headers['x-share-token'];
    return provided === token;
}

// POST client's current metadata: { title, artist, art, pos, len }
app.post('/client/:id/now', express.json({ limit: '10kb' }), (req, res) => {
    if (!authShare(req)) return res.status(403).send('forbidden');
    const id = req.params.id;
    const body = req.body;
    if (!body || typeof body !== 'object') return res.status(400).send('invalid body');
    const meta = {
        title: body.title || null,
        artist: body.artist || null,
        art: body.art || null,
        pos: Number(body.pos) || 0,
        len: Number(body.len) || 0,
    };
    clientStore.set(id, { meta, ts: Date.now() });
    // notify SSE subscribers if any
    const sset = clientSSE.get(id);
    if (sset) {
        const dataStr = JSON.stringify(meta);
        for (const resObj of sset) {
            try { resObj.write(`data: ${dataStr}\n\n`); } catch (e) { /* ignore */ }
        }
    }
    res.send('ok');
});

// GET latest metadata for a client
app.get('/client/:id/now', (req, res) => {
    if (!authShare(req)) return res.status(403).send('forbidden');
    const id = req.params.id;
    const entry = clientStore.get(id);
    if (!entry || (Date.now() - entry.ts) > CLIENT_TTL_MS) return res.status(404).send('not found');
    res.json(entry.meta);
});

// SSE for client updates
const clientSSE = new Map(); // clientId -> Set(res)
app.get('/client/:id/stream', (req, res) => {
    if (!authShare(req)) return res.status(403).send('forbidden');
    const id = req.params.id;
    req.socket.setKeepAlive(true);
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('\n');
    const set = clientSSE.get(id) || new Set();
    set.add(res);
    clientSSE.set(id, set);
    // send current if present
    const entry = clientStore.get(id);
    if (entry) res.write(`data: ${JSON.stringify(entry.meta)}\n\n`);
    req.on('close', () => {
        set.delete(res);
        if (set.size === 0) clientSSE.delete(id);
    });
});

// Background cleanup of stale client entries
if (!process.env.JEST_WORKER_ID) {
    setInterval(() => {
        const now = Date.now();
        for (const [id, entry] of clientStore.entries()) {
            if ((now - entry.ts) > CLIENT_TTL_MS) clientStore.delete(id);
        }
    }, 60 * 1000);
}


// ===== existing /art handler continues below (unchanged) =====
app.get('/art', async (req, res) => {
    const src = req.query.src;
    if (!src) return res.status(400).send('missing src');
    res.set('Access-Control-Allow-Origin', '*');

    // rate limit
    try {
        const ip = req.ip || req.connection.remoteAddress || 'unknown';
        const now = Date.now();
        const arr = artRateMap.get(ip) || [];
        // remove old timestamps
        while (arr.length && (now - arr[0]) > ART_RATE_WINDOW_MS) arr.shift();
        if (arr.length >= ART_RATE_MAX) return res.status(429).send('rate limit');
        arr.push(now);
        artRateMap.set(ip, arr);
    } catch (e) {
        console.warn('rate limit check failed:', e);
    }

    try {
        const url = new URL(src);
        const allowedHostsEnv = process.env.ART_ALLOWED_HOSTS;
        const allowedHosts = allowedHostsEnv ? allowedHostsEnv.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_ALLOWED_HOSTS;

        // Check cache first for http(s)
        if (url.protocol === 'http:' || url.protocol === 'https:') {
            const cached = cacheGet(src);
            if (cached) {
                res.set('Content-Type', cached.contentType || 'image/*');
                return res.send(cached.buffer);
            }
        }

        if (url.protocol === 'file:') {
            const localPath = url.pathname;
            const resolved = path.resolve(localPath);
            const userHome = require('os').homedir();
            // Only allow files inside user's home
            if (!resolved.startsWith(userHome)) return res.status(403).send('forbidden');

            // Check size
            const fs = require('fs').promises;
            try {
                const st = await fs.stat(resolved);
                if (st.size > MAX_ART_BYTES) return res.status(413).send('file too large');
            } catch (e) {
                console.error('stat error on file:', e);
                return res.status(404).send('not found');
            }

            // serve file directly (no caching for files)
            return res.sendFile(resolved, (err) => {
                if (err) {
                    console.error('sendFile error:', err);
                    res.status(404).end();
                }
            });

        } else if (url.protocol === 'http:' || url.protocol === 'https:') {
            // host whitelist if provided
            if (allowedHosts.length && !allowedHosts.some(h => url.hostname === h || url.hostname.endsWith('.' + h))) {
                console.warn('art request to non-whitelisted host:', url.hostname);
                return res.status(403).send('host not allowed');
            }

            const axios = require('axios');
            const response = await axios.get(src, { responseType: 'stream', timeout: 5000, maxRedirects: 3 });

            // Check content-type
            const contentType = (response.headers['content-type'] || '').split(';')[0].trim();
            if (!contentType.startsWith('image/') || (ALLOWED_IMAGE_CONTENT_TYPES.length && !ALLOWED_IMAGE_CONTENT_TYPES.includes(contentType))) {
                response.data.destroy();
                return res.status(415).send('unsupported media type');
            }

            // Check content-length header
            const contentLength = parseInt(response.headers['content-length'], 10);
            if (contentLength && contentLength > MAX_ART_BYTES) {
                response.data.destroy();
                return res.status(413).send('image too large');
            }

            res.set('Content-Type', contentType || 'image/*');

            // Stream while enforcing size limit and buffer for caching
            let transferred = 0;
            const chunks = [];
            const stream = response.data;
            let aborted = false;
            stream.on('data', (chunk) => {
                transferred += chunk.length;
                if (transferred > MAX_ART_BYTES) {
                    aborted = true;
                    console.warn('aborting large image from', url.hostname);
                    stream.destroy();
                    try { res.status(413).end(); } catch (e) {}
                    return;
                }
                chunks.push(chunk);
            });
            stream.on('error', (err) => {
                console.error('stream error:', err);
                try { if (!res.headersSent) res.status(502).end(); } catch (e) {}
            });
            stream.on('end', () => {
                if (!aborted) {
                    const buffer = Buffer.concat(chunks);
                    // add to cache
                    try { cacheSet(src, { buffer, contentType, size: buffer.length, ts: Date.now() }); } catch (e) { console.warn('cache set failed', e); }
                }
            });

            stream.pipe(res);
        } else {
            return res.status(400).send('unsupported protocol');
        }
    } catch (e) {
        console.error('art proxy error:', e);
        return res.status(500).send('error');
    }
});

if (require.main === module) {
    app.listen(PORT, () => console.log(`🚀 Servidor en http://localhost:${PORT}`));
}

module.exports = app;