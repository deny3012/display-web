const express = require('express');
const { exec } = require('child_process');
const path = require('path');

const app = express();
const PORT = 5000;

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.get('/info', (req, res) => {
    // Mantenemos playerName para saber qué icono usar si falla la carátula
    const format = '{{playerName}}||{{title}}||{{artist}}||{{mpris:artUrl}}||{{position}}||{{mpris:length}}';
    exec(`playerctl metadata --format "${format}"`, (err, stdout) => {
        if (err || !stdout.trim()) return res.send("none||---||---||||0||0");
        res.send(stdout);
    });
});

app.get('/control/:cmd', (req, res) => {
    exec(`playerctl ${req.params.cmd}`);
    res.end("ok");
});

app.listen(PORT, () => console.log(`🚀 Servidor en http://localhost:${PORT}`));