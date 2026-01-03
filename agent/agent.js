#!/usr/bin/env node
const express = require('express');
const { exec } = require('child_process');
const cors = require('cors');
const fetch = require('node-fetch');
const os = require('os');

const PORT = process.env.AGENT_PORT ? Number(process.env.AGENT_PORT) : 41000;
const PUSH_URL = process.env.AGENT_PUSH_URL || null; // e.g. https://example.com/client/:id/now
const PUSH_INTERVAL_MS = process.env.AGENT_PUSH_INTERVAL ? Number(process.env.AGENT_PUSH_INTERVAL) : 5000;
const CLIENT_ID = process.env.AGENT_CLIENT_ID || require('crypto').randomBytes(8).toString('hex');
const PUSH_TOKEN = process.env.AGENT_PUSH_TOKEN || null;

const app = express();
app.use(cors({ origin: true }));
app.use(express.json());

function fetchMetadata(cb) {
  const fmt = '{{title}}||{{artist}}||{{mpris:artUrl}}||{{position}}||{{mpris:length}}';
  exec(`playerctl metadata --format "${fmt}"`, { timeout: 2000 }, (err, stdout) => {
    if (err) return cb(err);
    const out = (stdout || '').trim();
    if (!out) return cb(new Error('no output'));
    const parts = out.split('||');
    cb(null, {
      title: parts[0] || null,
      artist: parts[1] || null,
      art: parts[2] || null,
      pos: Number(parts[3]) || 0,
      len: Number(parts[4]) || 0,
    });
  });
}

app.get('/now', (req, res) => {
  fetchMetadata((err, meta) => {
    if (err) return res.status(500).json({ error: 'no player' });
    res.json(meta);
  });
});

// optional push to server
async function pushLoop() {
  if (!PUSH_URL) return;
  setInterval(async () => {
    fetchMetadata(async (err, meta) => {
      if (err) return; // nothing playing
      try {
        const url = PUSH_URL.replace(':id', CLIENT_ID);
        const headers = { 'Content-Type': 'application/json' };
        if (PUSH_TOKEN) headers['x-share-token'] = PUSH_TOKEN;
        await fetch(url, { method: 'POST', headers, body: JSON.stringify(meta), timeout: 4000 });
      } catch (e) { console.warn('push failed', e.message); }
    });
  }, PUSH_INTERVAL_MS);
}

app.listen(PORT, () => {
  console.log(`Agent listening on http://localhost:${PORT}  client=${CLIENT_ID}`);
  if (PUSH_URL) console.log(`Pushing to ${PUSH_URL} every ${PUSH_INTERVAL_MS}ms`);
  pushLoop();
});

module.exports = app;