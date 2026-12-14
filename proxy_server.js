const http = require('http');
const https = require('https');
const url = require('url');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 3010;
const requestedPort = Number.parseInt(process.env.PORT || process.env.LANGTUTOR_PORT || process.argv[2] || DEFAULT_PORT, 10);
const START_PORT = Number.isFinite(requestedPort) ? requestedPort : DEFAULT_PORT;

const parseModelList = (value, fallbackModels) => {
    if (!value) return fallbackModels;

    return value
        .split(',')
        .map(entry => entry.trim())
        .filter(Boolean)
        .map(entry => {
            const [modelValue, modelLabel] = entry.split('|').map(part => part.trim());
            return { value: modelValue, label: modelLabel || modelValue };
        });
};

const trimTrailingSlash = (value) => (value || '').replace(/\/+$/, '');

const createProviderConfig = (config) => ({
    ...config,
    baseUrl: trimTrailingSlash(config.baseUrl),
    requiresAuth: config.requiresAuth !== false,
    enabled: config.enabled !== false && Boolean(config.baseUrl && config.defaultModel)
});

const PROVIDERS = {
    hf: createProviderConfig({
        id: 'hf',
        label: 'Hugging Face ALIA 40B',
        baseUrl: process.env.LANGTUTOR_HF_ENDPOINT_URL ||
            process.env.HF_ENDPOINT_URL ||
            'https://rqv90yi4b91uoxa1.us-east-2.aws.endpoints.huggingface.cloud/v1',
        token: process.env.LANGTUTOR_HF_TOKEN ||
            process.env.HF_API_TOKEN ||
            process.env.HUGGINGFACE_API_TOKEN ||
            '',
        defaultModel: process.env.LANGTUTOR_HF_MODEL || 'BSC-LT/ALIA-40b-fc-2607',
        models: parseModelList(process.env.LANGTUTOR_HF_MODELS, [
            { value: 'BSC-LT/ALIA-40b-fc-2607', label: 'ALIA 40B FC 2607' }
        ])
    }),
    gepeto: createProviderConfig({
        id: 'gepeto',
        label: 'Gepeto ALIA 40B',
        baseUrl: process.env.LANGTUTOR_GEPETO_ENDPOINT_URL ||
            process.env.GEPETO_ENDPOINT_URL ||
            'https://gepeto.bsc.es/api/v1',
        token: process.env.LANGTUTOR_GEPETO_TOKEN ||
            process.env.GEPETO_API_TOKEN ||
            '',
        defaultModel: process.env.LANGTUTOR_GEPETO_MODEL || 'ALIA-40b-instruct-2512-Q8_0:latest',
        models: parseModelList(process.env.LANGTUTOR_GEPETO_MODELS, [
            { value: 'ALIA-40b-instruct-2512-Q8_0:latest', label: 'ALIA 40B Instruct 2512 Q8' },
            { value: 'ALIA-40b-fc-2606-Q8_0:latest', label: 'ALIA 40B FC 2606 Q8' }
        ])
    }),
    local: createProviderConfig({
        id: 'local',
        label: 'Local OpenAI-compatible',
        baseUrl: process.env.LANGTUTOR_LOCAL_ENDPOINT_URL || '',
        token: process.env.LANGTUTOR_LOCAL_TOKEN || '',
        defaultModel: process.env.LANGTUTOR_LOCAL_MODEL || '',
        models: parseModelList(process.env.LANGTUTOR_LOCAL_MODELS, []),
        requiresAuth: Boolean(process.env.LANGTUTOR_LOCAL_TOKEN)
    })
};

const getEnabledProviders = () => Object.values(PROVIDERS).filter(provider => provider.enabled);

const getPublicProviderConfig = (provider) => ({
    id: provider.id,
    label: provider.label,
    defaultModel: provider.defaultModel,
    models: provider.models,
    configured: !provider.requiresAuth || Boolean(provider.token)
});

const sendJson = (res, statusCode, payload) => {
    setCorsHeaders(res);
    res.writeHead(statusCode, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
};

// MIME types for static file serving
const MIME_TYPES = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// Helper to handle CORS
const setCorsHeaders = (res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-target-url, x-provider, x-scale-up-timeout');
};

const server = http.createServer((req, res) => {
    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
        setCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.method === 'GET' && req.url === '/proxy/providers') {
        sendJson(res, 200, {
            providers: getEnabledProviders().map(getPublicProviderConfig)
        });
        return;
    }

    if (req.method === 'POST' && req.url === '/proxy/chat/completions') {
        setCorsHeaders(res);

        let body = '';
        req.on('data', chunk => {
            body += chunk;
        });

        req.on('end', () => {
            try {
                const payload = JSON.parse(body);
                const upstreamPayload = { ...payload };
                const providerId = String(req.headers['x-provider'] || payload.provider || '').trim();
                let provider = null;
                let targetUrlStr = req.headers['x-target-url'];

                delete upstreamPayload.provider;

                if (providerId) {
                    provider = PROVIDERS[providerId];
                    if (!provider || !provider.enabled) {
                        sendJson(res, 400, { error: { message: `Unknown or disabled provider: ${providerId}` } });
                        return;
                    }

                    upstreamPayload.model = upstreamPayload.model || provider.defaultModel;

                    const allowedModel = provider.models.some(model => model.value === upstreamPayload.model);
                    if (provider.models.length > 0 && !allowedModel) {
                        sendJson(res, 400, { error: { message: `Model is not enabled for provider: ${provider.label}` } });
                        return;
                    }

                    targetUrlStr = `${provider.baseUrl}/chat/completions`;
                }

                if (!targetUrlStr) {
                    throw new Error("Missing x-target-url header");
                }

                const targetUrl = new URL(targetUrlStr);
                const isHttps = targetUrl.protocol === 'https:';
                const clientLib = isHttps ? https : http;

                const headers = {
                    'Content-Type': 'application/json',
                };

                if (provider && provider.requiresAuth) {
                    if (!provider.token) {
                        sendJson(res, 401, { error: { message: `${provider.label} is missing a server-side API token.` } });
                        return;
                    }
                    headers['Authorization'] = `Bearer ${provider.token}`;
                } else if (provider && provider.token) {
                    headers['Authorization'] = `Bearer ${provider.token}`;
                } else if (req.headers['authorization']) {
                    headers['Authorization'] = req.headers['authorization'];
                }

                if (req.headers['x-scale-up-timeout']) {
                    headers['X-Scale-Up-Timeout'] = req.headers['x-scale-up-timeout'];
                }

                const proxyReq = clientLib.request(targetUrl, {
                    method: 'POST',
                    headers: headers
                }, (proxyRes) => {
                    console.log(`[Proxy] Upstream responded: ${proxyRes.statusCode}`);

                    // Merge upstream headers but ENFORCE CORS
                    const finalHeaders = { ...proxyRes.headers };
                    finalHeaders['Access-Control-Allow-Origin'] = '*';
                    finalHeaders['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
                    finalHeaders['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, x-target-url, x-provider, x-scale-up-timeout';

                    res.writeHead(proxyRes.statusCode, finalHeaders);
                    proxyRes.pipe(res);
                });

                proxyReq.on('error', (e) => {
                    console.error("[Proxy] Upstream Error:", e);
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: e.message }));
                });

                // Check if we need to modify the body (e.g. ensure stream is true if not set)
                // The UI sends functionality correct body.
                console.log(`[Proxy] Forwarding request to: ${targetUrl}`);
                proxyReq.write(JSON.stringify(upstreamPayload));
                proxyReq.end();

            } catch (e) {
                console.error("[Proxy] Request Parsing Error:", e);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid request" }));
            }
        });
        return;
    }

    // Proxy for OpenAI Audio API (Whisper transcription)
    if (req.method === 'POST' && req.url === '/proxy/audio/transcriptions') {
        setCorsHeaders(res);

        const chunks = [];
        req.on('data', chunk => {
            chunks.push(chunk);
        });

        req.on('end', () => {
            try {
                const body = Buffer.concat(chunks);
                const targetUrl = 'https://api.openai.com/v1/audio/transcriptions';

                const proxyReq = https.request(targetUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': req.headers['content-type'],
                        'Content-Length': body.length,
                        'Authorization': req.headers['authorization']
                    }
                }, (proxyRes) => {
                    console.log(`[Proxy Audio] Whisper responded: ${proxyRes.statusCode}`);

                    const finalHeaders = { ...proxyRes.headers };
                    finalHeaders['Access-Control-Allow-Origin'] = '*';

                    res.writeHead(proxyRes.statusCode, finalHeaders);
                    proxyRes.pipe(res);
                });

                proxyReq.on('error', (e) => {
                    console.error("[Proxy Audio] Whisper Error:", e);
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: e.message }));
                });

                console.log(`[Proxy Audio] Forwarding to Whisper API`);
                proxyReq.write(body);
                proxyReq.end();

            } catch (e) {
                console.error("[Proxy Audio] Error:", e);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid request" }));
            }
        });
        return;
    }

    // Proxy for OpenAI TTS API
    if (req.method === 'POST' && req.url === '/proxy/audio/speech') {
        setCorsHeaders(res);

        let body = '';
        req.on('data', chunk => {
            body += chunk;
        });

        req.on('end', () => {
            try {
                const targetUrl = 'https://api.openai.com/v1/audio/speech';

                const proxyReq = https.request(targetUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': req.headers['authorization']
                    }
                }, (proxyRes) => {
                    console.log(`[Proxy Audio] TTS responded: ${proxyRes.statusCode}`);

                    const finalHeaders = { ...proxyRes.headers };
                    finalHeaders['Access-Control-Allow-Origin'] = '*';

                    res.writeHead(proxyRes.statusCode, finalHeaders);
                    proxyRes.pipe(res);
                });

                proxyReq.on('error', (e) => {
                    console.error("[Proxy Audio] TTS Error:", e);
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: e.message }));
                });

                console.log(`[Proxy Audio] Forwarding to TTS API`);
                proxyReq.write(body);
                proxyReq.end();

            } catch (e) {
                console.error("[Proxy Audio] Error:", e);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid request" }));
            }
        });
        return;
    }

    // Proxy for Local Whisper (CORS bypass)
    if (req.method === 'POST' && req.url.startsWith('/proxy/local-whisper')) {
        setCorsHeaders(res);

        const chunks = [];
        req.on('data', chunk => {
            chunks.push(chunk);
        });

        req.on('end', () => {
            try {
                const body = Buffer.concat(chunks);
                console.log(`[Proxy Local Whisper] Received body size: ${body.length} bytes`);

                // Extract query params from the request URL
                const queryString = req.url.split('?')[1] || '';
                const targetUrl = `http://localhost:9001/asr?${queryString}`;

                const proxyReq = http.request(targetUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': req.headers['content-type'],
                        'Content-Length': body.length
                    }
                }, (proxyRes) => {
                    console.log(`[Proxy Local Whisper] responded: ${proxyRes.statusCode}`);

                    const finalHeaders = { ...proxyRes.headers };
                    finalHeaders['Access-Control-Allow-Origin'] = '*';

                    res.writeHead(proxyRes.statusCode, finalHeaders);
                    proxyRes.pipe(res);
                });

                proxyReq.on('error', (e) => {
                    console.error("[Proxy Local Whisper] Error:", e);
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: e.message }));
                });

                console.log(`[Proxy Local Whisper] Forwarding to: ${targetUrl}`);
                proxyReq.write(body);
                proxyReq.end();

            } catch (e) {
                console.error("[Proxy Local Whisper] Error:", e);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid request" }));
            }
        });
        return;
    }

    // Proxy for Matxa TTS (OpenAI-compatible)
    if (req.method === 'POST' && req.url === '/proxy/matxa-tts') {
        setCorsHeaders(res);

        let body = '';
        req.on('data', chunk => {
            body += chunk;
        });

        req.on('end', () => {
            try {
                const targetUrl = 'http://localhost:8000/v1/audio/speech';

                const proxyReq = http.request(targetUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    }
                }, (proxyRes) => {
                    console.log(`[Proxy Matxa TTS] responded: ${proxyRes.statusCode}`);
                    const finalHeaders = { ...proxyRes.headers };
                    finalHeaders['Access-Control-Allow-Origin'] = '*';
                    res.writeHead(proxyRes.statusCode, finalHeaders);
                    proxyRes.pipe(res);
                });

                proxyReq.on('error', (e) => {
                    console.error("[Proxy Matxa TTS] Error:", e);
                    res.writeHead(502, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: e.message }));
                });

                console.log(`[Proxy Matxa TTS] Forwarding to: ${targetUrl}`);
                proxyReq.write(body);
                proxyReq.end();

            } catch (e) {
                console.error("[Proxy Matxa TTS] Error:", e);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Invalid request" }));
            }
        });
        return;
    }
    // Serve static files for GET requests
    if (req.method === 'GET') {
        let filePath = req.url === '/' ? '/LangTutor.html' : req.url;
        filePath = path.join(__dirname, filePath);

        const ext = path.extname(filePath).toLowerCase();
        const mimeType = MIME_TYPES[ext] || 'application/octet-stream';

        fs.readFile(filePath, (err, data) => {
            if (err) {
                console.log(`[Static] 404 for ${req.url}`);
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end('Not Found');
                return;
            }
            setCorsHeaders(res);
            res.writeHead(200, { 'Content-Type': mimeType });
            res.end(data);
        });
        return;
    }

    console.log(`[Proxy] 404 for ${req.url}`);
    res.writeHead(404);
    res.end("Not Found");
});

function listenOnAvailablePort(port, attemptsLeft = 20) {
    server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
            const nextPort = port + 1;
            console.warn(`Port ${port} is in use, trying ${nextPort}...`);
            listenOnAvailablePort(nextPort, attemptsLeft - 1);
            return;
        }

        throw err;
    });

    server.listen(port, '0.0.0.0', () => {
        console.log(`Proxy server running on http://localhost:${port}`);
        console.log(`Network URL: http://0.0.0.0:${port}`);
        console.log(`Open http://localhost:${port}/LangTutor.html`);
    });
}

listenOnAvailablePort(START_PORT);
