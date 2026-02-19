const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const { createClient } = require('redis');

const router = express.Router();
const STORAGE_FILE = path.join(__dirname, '..', '..', 'data', 'saved.json');
const REDIS_KEY = 'newsly:saved';

// Create Redis client (use REDIS_URL env if provided)
const redisUrl = process.env.REDIS_URL || process.env.REDIS || 'redis://localhost:6379';
const redisClient = createClient({ url: redisUrl });
let redisReady = false;

redisClient.on('error', (err) => {
    console.warn('Redis client error:', err && err.message ? err.message : err);
    redisReady = false;
});

async function initRedis() {
    try {
        if (!redisClient.isOpen) await redisClient.connect();
        redisReady = true;
        console.log('Redis connected for saved-items at', redisUrl);
    } catch (err) {
        redisReady = false;
        console.warn('Redis connect failed, falling back to file storage:', err && err.message ? err.message : err);
    }
}

initRedis();

async function ensureFileStorage() {
    try {
        await fs.access(STORAGE_FILE);
    } catch (err) {
        await fs.mkdir(path.dirname(STORAGE_FILE), { recursive: true });
        await fs.writeFile(STORAGE_FILE, '[]', 'utf8');
    }
}

async function readAllFile() {
    await ensureFileStorage();
    const txt = await fs.readFile(STORAGE_FILE, 'utf8');
    try {
        return JSON.parse(txt || '[]');
    } catch (e) {
        return [];
    }
}

async function writeAllFile(items) {
    await ensureFileStorage();
    await fs.writeFile(STORAGE_FILE, JSON.stringify(items, null, 2), 'utf8');
}

// Helper: read all saved items (prefer Redis, fallback to file)
async function readAll() {
    if (redisReady) {
        try {
            const entries = await redisClient.hVals(REDIS_KEY);
            return entries.map(v => JSON.parse(v));
        } catch (err) {
            console.warn('Redis readAll failed, using file fallback', err && err.message ? err.message : err);
            return readAllFile();
        }
    }
    return readAllFile();
}

// Helper: write single item (to Redis or file)
async function writeItem(item) {
    if (redisReady) {
        try {
            await redisClient.hSet(REDIS_KEY, item.id, JSON.stringify(item));
            return;
        } catch (err) {
            console.warn('Redis writeItem failed, falling back to file', err && err.message ? err.message : err);
        }
    }

    // file fallback: read all, upsert, write all
    const items = await readAllFile();
    const idx = items.findIndex(i => i.id === item.id);
    if (idx >= 0) items[idx] = item; else items.push(item);
    await writeAllFile(items);
}

// Helper: delete single item
async function deleteItem(id) {
    if (redisReady) {
        try {
            await redisClient.hDel(REDIS_KEY, id);
            return;
        } catch (err) {
            console.warn('Redis deleteItem failed, falling back to file', err && err.message ? err.message : err);
        }
    }
    const items = await readAllFile();
    const filtered = items.filter(i => i.id !== id);
    await writeAllFile(filtered);
}

// GET /saved - list saved items
router.get('/', async (req, res) => {
    try {
        const items = await readAll();
        res.json(items);
    } catch (err) {
        console.error('GET /saved error', err);
        res.status(500).json({ error: 'Failed to read saved items' });
    }
});

// POST /saved - add or replace a saved item (id field required)
router.post('/', async (req, res) => {
    try {
        const item = req.body;
        if (!item || !item.id) return res.status(400).json({ error: 'Item with id required' });
        await writeItem(item);
        res.json({ ok: true, id: item.id });
    } catch (err) {
        console.error('POST /saved error', err);
        res.status(500).json({ error: 'Failed to save item' });
    }
});

// DELETE /saved/:id - remove saved item
router.delete('/:id', async (req, res) => {
    try {
        const id = decodeURIComponent(req.params.id);
        if (!id) return res.status(400).json({ error: 'id required' });
        await deleteItem(id);
        res.json({ ok: true });
    } catch (err) {
        console.error('DELETE /saved/:id error', err);
        res.status(500).json({ error: 'Failed to delete item' });
    }
});

module.exports = router;
