// Language Tutor server: serves the static UI and forwards chat requests to the
// ALIA 40B Hugging Face endpoint. The API token stays on the server.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const PUBLIC_DIR = path.resolve(process.env.PUBLIC_DIR || path.join(__dirname, 'public'));
const ENDPOINT_URL = (process.env.LANGTUTOR_HF_ENDPOINT_URL ||
    'https://rqv90yi4b91uoxa1.us-east-2.aws.endpoints.huggingface.cloud/v1').replace(/\/+$/, '');
const MODEL = process.env.LANGTUTOR_HF_MODEL || 'BSC-LT/ALIA-40b-fc-2607';
const MODEL_LABEL = process.env.LANGTUTOR_HF_MODEL_LABEL || 'ALIA 40B';
const TOKEN_FILE = process.env.LANGTUTOR_HF_TOKEN_FILE || '/run/secrets/langtutor_hf_token';
const UPSTREAM_TIMEOUT_MS = 330 * 1000;
const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 80;
const MAX_TOTAL_CHARS = 60000;
const MAX_TOKENS_CAP = 1024;
const RATE_LIMIT_PER_MINUTE = Number.parseInt(process.env.LANGTUTOR_RATE_LIMIT || '40', 10);

const readToken = () => {
    try {
        const fromFile = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
        if (fromFile) return fromFile;
    } catch (e) {
        // No secret file mounted; fall back to the environment.
    }
    return (process.env.LANGTUTOR_HF_TOKEN || '').trim();
};
const TOKEN = readToken();

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon'
};

const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
};

const sendJson = (res, status, payload) => {
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
};

const sendError = (res, status, message) => sendJson(res, status, { error: { message } });

// Simple fixed-window rate limit per client IP.
const rateWindows = new Map();
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
const isRateLimited = (ip) => {
    const now = Date.now();
    const window = rateWindows.get(ip);
    if (!window || now - window.start > 60000) {
        rateWindows.set(ip, { start: now, count: 1 });
        return false;
    }
    window.count += 1;
    return window.count > RATE_LIMIT_PER_MINUTE;
};
setInterval(() => {
    const cutoff = Date.now() - 60000;
    for (const [ip, window] of rateWindows) if (window.start < cutoff) rateWindows.delete(ip);
}, 60000).unref();

const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
            reject(Object.assign(new Error('Request too large'), { status: 413 }));
            req.destroy();
            return;
        }
        chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
});

const validateMessages = (messages) => {
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return false;
    let total = 0;
    for (const message of messages) {
        if (!message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') return false;
        total += message.content.length;
    }
    return total <= MAX_TOTAL_CHARS;
};

const handleChat = async (req, res) => {
    if (isRateLimited(clientIp(req))) {
        sendError(res, 429, 'Too many requests. Wait a minute and try again.');
        return;
    }
    if (!TOKEN) {
        sendError(res, 503, 'The server has no Hugging Face token configured.');
        return;
    }

    let payload;
    try {
        payload = JSON.parse(await readBody(req));
    } catch (e) {
        sendError(res, e.status || 400, e.status ? e.message : 'Invalid JSON body.');
        return;
    }
    if (!validateMessages(payload.messages)) {
        sendError(res, 400, 'Invalid messages.');
        return;
    }

    const stream = payload.stream === true;
    const maxTokens = Math.min(Math.max(Number.parseInt(payload.max_tokens, 10) || 512, 16), MAX_TOKENS_CAP);
    const upstreamBody = JSON.stringify({
        model: MODEL,
        messages: payload.messages.map(({ role, content }) => ({ role, content })),
        max_tokens: maxTokens,
        temperature: typeof payload.temperature === 'number' ? Math.min(Math.max(payload.temperature, 0), 1.5) : 0.7,
        stream,
        chat_template_kwargs: { enable_thinking: false }
    });

    const target = new URL(`${ENDPOINT_URL}/chat/completions`);
    const client = target.protocol === 'https:' ? https : http;
    const started = Date.now();

    const upstream = client.request(target, {
        method: 'POST',
        timeout: UPSTREAM_TIMEOUT_MS,
        headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(upstreamBody),
            'Authorization': `Bearer ${TOKEN}`,
            'X-Scale-Up-Timeout': '300'
        }
    }, (upstreamRes) => {
        console.log(`[chat] upstream ${upstreamRes.statusCode} stream=${stream} ${Date.now() - started}ms`);
        if (upstreamRes.statusCode >= 400) {
            const chunks = [];
            upstreamRes.on('data', chunk => chunks.push(chunk));
            upstreamRes.on('end', () => {
                const detail = Buffer.concat(chunks).toString('utf8').slice(0, 300);
                console.error(`[chat] upstream error body: ${detail}`);
                const message = upstreamRes.statusCode === 401 || upstreamRes.statusCode === 403
                    ? 'The model endpoint rejected the server token.'
                    : upstreamRes.statusCode === 503
                        ? 'The model is starting up. Try again in a minute.'
                        : `The model endpoint returned an error (${upstreamRes.statusCode}).`;
                sendError(res, 502, message);
            });
            return;
        }
        res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': upstreamRes.headers['content-type'] || (stream ? 'text/event-stream' : 'application/json'),
            'Cache-Control': 'no-store',
            'X-Accel-Buffering': 'no'
        });
        upstreamRes.pipe(res);
    });

    upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout')));
    upstream.on('error', (e) => {
        console.error(`[chat] upstream failure: ${e.message}`);
        if (!res.headersSent) sendError(res, 504, 'The model endpoint did not respond in time.');
        else res.end();
    });
    req.on('close', () => {
        if (!res.writableEnded) upstream.destroy();
    });

    upstream.end(upstreamBody);
};

const serveStatic = (req, res) => {
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch (e) {
        sendError(res, 400, 'Bad path.');
        return;
    }
    if (pathname === '/') pathname = '/index.html';
    const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
        res.writeHead(404, SECURITY_HEADERS);
        res.end('Not found');
        return;
    }
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
        }
        res.writeHead(200, {
            ...SECURITY_HEADERS,
            'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': 'no-cache'
        });
        res.end(data);
    });
};

const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
        sendJson(res, 200, { ok: true });
        return;
    }
    if (req.method === 'GET' && req.url === '/api/config') {
        sendJson(res, 200, { model: MODEL_LABEL, configured: Boolean(TOKEN) });
        return;
    }
    if (req.method === 'POST' && req.url === '/api/chat') {
        handleChat(req, res).catch(e => {
            console.error(`[chat] ${e.message}`);
            if (!res.headersSent) sendError(res, 500, 'Internal error.');
        });
        return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
        serveStatic(req, res);
        return;
    }
    res.writeHead(405, SECURITY_HEADERS);
    res.end('Method not allowed');
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Language Tutor on :${PORT} → ${ENDPOINT_URL} (${MODEL}), token ${TOKEN ? 'loaded' : 'MISSING'}`);
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
