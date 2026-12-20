const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createFolderSync } = require("./folder-sync");
const { createAdminAuth, SESSION_TTL_MS } = require("./admin-auth");
const { createGeminiEventExtractor } = require("./gemini-extractor");

const APP_DIR = __dirname;
const config = JSON.parse(require("node:fs").readFileSync(path.join(APP_DIR, "server-config.json"), "utf8"));
const port = Number(process.env.PORT || config.port || 8765);
const host = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const allowedOrigins = new Set([
    "https://motty-mandel.github.io",
    ...(process.env.ALLOWED_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean)
]);
const intervalMinutes = Number(config.pollIntervalMinutes || 120);
const keepNewest = Number(config.keepNewest || 1);
const watchFolder = path.resolve(process.env.WATCH_FOLDER || path.join(APP_DIR, config.watchFolder || "./chat-exports"));
const dataFolder = path.resolve(process.env.GATHER_DATA_DIR || path.join(os.homedir(), ".gather-calendar"));
const aiExtractor = createGeminiEventExtractor();
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const adminAuth = createAdminAuth({
    credentialsPath: path.join(dataFolder, "admin-auth.json"),
    password: process.env.ADMIN_PASSWORD,
    sessionTtlMs: SESSION_TTL_MS
});
const sync = createFolderSync({
    folderPath: watchFolder,
    statePath: path.join(dataFolder, "folder-sync.json"),
    intervalMs: intervalMinutes * 60 * 1000,
    keepNewest
});
const publicFiles = new Set([
    "index.html",
    "upload.html",
    "style.css",
    "chat-parser.js",
    "app.js",
    "api-config.js",
    "api-client.js",
    "upload.js",
    "manifest.json",
    "icon.svg",
    "sw.js"
]);
const mimeTypes = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".wasm": "application/wasm"
};
function sendJson(response, statusCode, value, headers = {}) {
    response.writeHead(statusCode, {
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        ...headers
    });
    response.end(JSON.stringify(value));
}

function getAdminToken(request) {
    const match = /^Bearer ([a-f0-9]+)$/i.exec(request.headers.authorization || "");
    return match ? match[1] : null;
}

function hasAdminSession(request) {
    return adminAuth.validateSession(getAdminToken(request));
}

function isSameOrigin(request) {
    const origin = request.headers.origin;
    if (!origin) return true;
    if (allowedOrigins.has(origin)) return true;
    try {
        const forwardedProtocol = String(request.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
        return new URL(origin).origin === `${forwardedProtocol}://${request.headers.host}`;
    } catch (error) {
        return false;
    }
}

function applyCors(request, response) {
    const origin = request.headers.origin;
    if (origin && !isSameOrigin(request)) {
        sendJson(response, 403, { error: "This site is not allowed to use the calendar API." });
        return false;
    }

    if (origin) {
        response.setHeader("Access-Control-Allow-Origin", origin);
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        response.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
        response.setHeader("Access-Control-Max-Age", "600");
        response.setHeader("Vary", "Origin");
    }

    if (request.method === "OPTIONS") {
        response.writeHead(204);
        response.end();
        return false;
    }
    return true;
}

function stopSyncIfNoAdminSessions() {
    if (!adminAuth.hasActiveSessions()) sync.stop();
}

async function readJsonBody(request, maximumSize = 4096) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > maximumSize) {
            const error = new Error("Request body is too large.");
            error.statusCode = 413;
            throw error;
        }
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function getSourceLabel(value) {
    if (typeof value !== "string") {
        const error = new Error("Every selected file needs a name.");
        error.statusCode = 400;
        throw error;
    }
    const name = path.basename(value).replace(/[\u0000-\u001f]/g, "").trim();
    const label = name.replace(/\.[^.]+$/, "").slice(0, 80).trim();
    if (!label) {
        const error = new Error("A selected file has an invalid name.");
        error.statusCode = 400;
        throw error;
    }
    return label;
}

function validateAnalysisRequest(body) {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        !Array.isArray(body.chats) || !Array.isArray(body.images)) {
        const error = new Error("Select at least one .txt chat or image file.");
        error.statusCode = 400;
        throw error;
    }
    if (body.consent !== true) {
        const error = new Error("Confirm that selected files may be sent to Gemini for analysis.");
        error.statusCode = 400;
        throw error;
    }

    if (body.chats.length + body.images.length < 1 ||
        body.chats.length + body.images.length > 10 || body.images.length > 4) {
        const error = new Error("Select between 1 and 10 files, including no more than 4 images.");
        error.statusCode = 400;
        throw error;
    }

    let chatBytes = 0;
    const chats = body.chats.map((chat) => {
        if (!chat || typeof chat.text !== "string" || !chat.text.trim()) {
            const error = new Error("A selected chat export is empty or invalid.");
            error.statusCode = 400;
            throw error;
        }
        chatBytes += Buffer.byteLength(chat.text, "utf8");
        return { name: getSourceLabel(chat.name), text: chat.text };
    });
    if (chatBytes > 750_000) {
        const error = new Error("Chat exports are too large for one analysis. Select fewer or smaller files.");
        error.statusCode = 413;
        throw error;
    }

    let imageBytes = 0;
    const images = body.images.map((image) => {
        if (!image || typeof image.data !== "string" || !allowedImageTypes.has(image.mediaType) ||
            !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(image.data)) {
            const error = new Error("An image file has an unsupported format or invalid data.");
            error.statusCode = 400;
            throw error;
        }
        const bytes = Buffer.from(image.data, "base64");
        if (!bytes.length || bytes.toString("base64") !== image.data || bytes.length > 4 * 1024 * 1024) {
            const error = new Error("Each image must be smaller than 4 MB.");
            error.statusCode = 413;
            throw error;
        }
        imageBytes += bytes.length;
        return { name: getSourceLabel(image.name), mediaType: image.mediaType, data: image.data };
    });
    if (imageBytes > 8 * 1024 * 1024) {
        const error = new Error("Selected images must total no more than 8 MB.");
        error.statusCode = 413;
        throw error;
    }

    const dateParts = typeof body.referenceDate === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(body.referenceDate);
    const referenceDate = dateParts
        ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))
        : null;
    if (!referenceDate || referenceDate.getFullYear() !== Number(dateParts[1]) ||
        referenceDate.getMonth() !== Number(dateParts[2]) - 1 ||
        referenceDate.getDate() !== Number(dateParts[3]) ||
        typeof body.timeZone !== "string" || body.timeZone.length > 100) {
        const error = new Error("The browser did not provide a valid date and time zone.");
        error.statusCode = 400;
        throw error;
    }

    return { chats, images, referenceDate: body.referenceDate, timeZone: body.timeZone };
}

async function handleRequest(request, response) {
    if (!applyCors(request, response)) return;

    let pathname;
    try {
        pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    } catch (error) {
        sendJson(response, 400, { error: "Invalid request path." });
        return;
    }

    if (pathname === "/api/health") {
        if (request.method !== "GET") {
            sendJson(response, 405, { error: "Only GET requests are supported." });
            return;
        }
        sendJson(response, 200, { ok: true });
        return;
    }

    if (pathname === "/api/admin/session") {
        if (request.method !== "GET") {
            sendJson(response, 405, { error: "Only GET requests are supported." });
            return;
        }
        const token = getAdminToken(request);
        const authenticated = hasAdminSession(request);
        stopSyncIfNoAdminSessions();
        sendJson(response, 200, {
            authenticated,
            expiresAt: authenticated ? adminAuth.getSessionExpiry(token) : null
        });
        return;
    }
    if (pathname === "/api/admin/analyze") {
        if (request.method !== "POST") {
            sendJson(response, 405, { error: "Use POST to analyze chat exports and images." });
            return;
        }
        if (!isSameOrigin(request)) {
            sendJson(response, 403, { error: "AI analysis requests must come from this app." });
            return;
        }
        if (!hasAdminSession(request)) {
            sendJson(response, 401, { error: "Admin sign-in is required to analyze chat files." });
            return;
        }
        try {
            const body = await readJsonBody(request, 16 * 1024 * 1024);
            const input = validateAnalysisRequest(body);
            const events = await aiExtractor.analyze(input);
            sendJson(response, 200, { events });
        } catch (error) {
            const statusCode = error.statusCode || (error instanceof SyntaxError ? 400 : 502);
            console.error("Could not analyze selected chat files.", error.message);
            sendJson(response, statusCode, { error: error.message || "Could not analyze selected files." });
        }
        return;
    }
    if (pathname === "/api/admin/import") {
        if (request.method !== "POST") {
            sendJson(response, 405, { error: "Use POST to import chat plans." });
            return;
        }
        if (!isSameOrigin(request)) {
            sendJson(response, 403, { error: "Chat imports must come from this app." });
            return;
        }
        if (!hasAdminSession(request)) {
            stopSyncIfNoAdminSessions();
            sendJson(response, 401, { error: "Admin sign-in is required to import chats." });
            return;
        }
        try {
            const body = await readJsonBody(request, 1024 * 1024);
            const imported = await sync.importEvents(body && body.events);
            sendJson(response, 200, { events: imported, importedCount: imported.length });
        } catch (error) {
            const statusCode = error.statusCode || (error instanceof SyntaxError ? 400 : 500);
            if (statusCode >= 500) console.error("Could not save imported chat plans.", error);
            sendJson(response, statusCode, {
                error: statusCode >= 500 ? "Could not import chat plans." : error.message
            });
        }
        return;
    }
    if (pathname === "/api/admin/login") {
        if (request.method !== "POST") {
            sendJson(response, 405, { error: "Use POST to sign in as an admin." });
            return;
        }
        if (!isSameOrigin(request)) {
            sendJson(response, 403, { error: "Admin sign-in requests must come from this app." });
            return;
        }
        let session = null;
        try {
            const body = await readJsonBody(request);
            session = await adminAuth.login(body && body.password);
            if (!session) {
                sendJson(response, 401, { error: "That admin password is not correct." });
                return;
            }
            await sync.start();
            sendJson(response, 200, {
                authenticated: true,
                expiresAt: session.expiresAt,
                token: session.token
            });
        } catch (error) {
            if (session) {
                adminAuth.logout(session.token);
                stopSyncIfNoAdminSessions();
            }
            console.error("Could not start authorized chat importing.", error);
            const statusCode = error.statusCode || (error instanceof SyntaxError ? 400 : 500);
            sendJson(response, statusCode, { error: "Could not enable chat importing." });
        }
        return;
    }
    if (pathname === "/api/admin/logout") {
        if (request.method !== "POST") {
            sendJson(response, 405, { error: "Use POST to sign out as an admin." });
            return;
        }
        if (!isSameOrigin(request)) {
            sendJson(response, 403, { error: "Admin sign-out requests must come from this app." });
            return;
        }
        adminAuth.logout(getAdminToken(request));
        stopSyncIfNoAdminSessions();
        sendJson(response, 200, { authenticated: false });
        return;
    }
    if (pathname.startsWith("/api/admin/")) {
        sendJson(response, 404, { error: "Not found." });
        return;
    }

    if (pathname === "/api/status") {
        if (request.method !== "GET") {
            sendJson(response, 405, { error: "Only GET requests are supported." });
            return;
        }
        sendJson(response, 200, sync.getSnapshot().status);
        return;
    }
    if (pathname === "/api/events") {
        if (request.method !== "GET") {
            sendJson(response, 405, { error: "Use GET to list events." });
            return;
        }
        sendJson(response, 200, { events: sync.getSnapshot().events });
        return;
    }
    const eventMatch = /^\/api\/events\/([^/]+)$/.exec(pathname);
    if (eventMatch) {
        if (request.method === "DELETE" || request.method === "PUT") {
            if (!isSameOrigin(request)) {
                sendJson(response, 403, { error: "Plan changes must come from this app." });
                return;
            }
            if (!hasAdminSession(request)) {
                stopSyncIfNoAdminSessions();
                sendJson(response, 401, { error: "Admin sign-in is required to change imported plans." });
                return;
            }
        }
        if (request.method === "DELETE") {
            try {
                const deleted = await sync.deleteEvent(eventMatch[1]);
                sendJson(response, deleted ? 200 : 404, deleted ? { ok: true } : { error: "Plan not found." });
            } catch (error) {
                console.error("Could not delete a scheduled plan.", error);
                sendJson(response, 500, { error: "Could not save the plan change." });
            }
            return;
        }
        if (request.method === "PUT") {
            try {
                const values = await readJsonBody(request);
                const updated = await sync.updateEvent(eventMatch[1], values);
                sendJson(response, updated ? 200 : 404, updated || { error: "Plan not found." });
            } catch (error) {
                const statusCode = error.statusCode || 400;
                sendJson(response, statusCode, { error: error.message || "Invalid plan update." });
            }
            return;
        }
        sendJson(response, 405, { error: "Use PUT or DELETE to update a plan." });
        return;
    }
    if (pathname.startsWith("/api/")) {
        sendJson(response, 404, { error: "Not found." });
        return;
    }
    if (request.method !== "GET") {
        response.writeHead(405, { Allow: "GET", "Content-Type": "text/plain; charset=utf-8" });
        response.end("Only GET requests are supported.");
        return;
    }

    const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const filePath = path.resolve(APP_DIR, relativePath);
    const relativeToApp = path.relative(APP_DIR, filePath);
    if (relativeToApp.startsWith("..") || path.isAbsolute(relativeToApp) || !publicFiles.has(relativeToApp)) {
        response.writeHead(404);
        response.end();
        return;
    }

    try {
        const content = await fs.readFile(filePath);
        response.writeHead(200, {
            "Cache-Control": "no-cache",
            "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
            "X-Content-Type-Options": "nosniff"
        });
        response.end(content);
    } catch (error) {
        if (error.code === "ENOENT" || error.code === "EISDIR") {
            response.writeHead(404);
            response.end();
            return;
        }
        console.error("Could not serve the app file.", error);
        response.writeHead(500);
        response.end();
    }
}

async function startServer() {
    if (!Number.isInteger(port) || port < 1 || port > 65535 ||
        !Number.isFinite(intervalMinutes) || intervalMinutes < 1 ||
        !Number.isInteger(keepNewest) || keepNewest < 1) {
        throw new Error("Check port, pollIntervalMinutes, and keepNewest in server-config.json.");
    }

    const generatedPassword = await adminAuth.initialize();
    if (generatedPassword) {
        console.log("Generated one-time Gather admin password. Save it now; it will not be shown again:");
        console.log(generatedPassword);
        console.log(`Credential hash saved at ${path.join(dataFolder, "admin-auth.json")}.`);
    } else if (process.env.ADMIN_PASSWORD) {
        console.log("Gather admin authentication is using the configured ADMIN_PASSWORD.");
    }
    await sync.initialize();
    const server = http.createServer((request, response) => {
        void handleRequest(request, response);
    });
    server.listen(port, host, () => {
        console.log(`Gather is listening on ${host}:${port}`);
        console.log(`Chat importing is paused until an admin signs in; scheduled scans run every ${intervalMinutes} minutes while an admin session is active.`);
        console.log(`Watching ${watchFolder}; keeping ${keepNewest} newest .txt file(s) after each successful scan.`);
    });

    const sessionSweepTimer = setInterval(stopSyncIfNoAdminSessions, 60 * 1000);
    const shutdown = () => {
        clearInterval(sessionSweepTimer);
        sync.stop();
        server.close(() => process.exit(0));
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

startServer().catch((error) => {
    console.error("Could not start Gather server.", error);
    process.exitCode = 1;
});
