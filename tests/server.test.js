const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { test } = require("node:test");

const appDirectory = path.resolve(__dirname, "..");

async function findAvailablePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = server.address();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    return port;
}

async function waitForServer(child, url, getOutput) {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (child.exitCode !== null) {
            throw new Error(`Test server exited early: ${getOutput()}`);
        }
        try {
            const response = await fetch(url);
            if (response.ok) return;
        } catch (error) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }
    throw new Error(`Test server did not start: ${getOutput()}`);
}

test("Render API exposes shared events publicly and protects event changes with admin sessions", async (context) => {
    const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "gather-render-api-"));
    const port = await findAvailablePort();
    const origin = "https://motty-mandel.github.io";
    const baseUrl = `http://127.0.0.1:${port}`;
    const password = "test-fixed-admin-password";
    let output = "";
    const child = spawn(process.execPath, ["server.js"], {
        cwd: appDirectory,
        env: {
            ...process.env,
            PORT: String(port),
            HOST: "",
            ALLOWED_ORIGINS: "",
            GEMINI_API_KEY: "",
            ADMIN_PASSWORD: password,
            GATHER_DATA_DIR: dataDirectory,
            WATCH_FOLDER: path.join(dataDirectory, "chat-exports")
        },
        stdio: ["ignore", "pipe", "pipe"]
    });
    child.stdout.on("data", (chunk) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk) => { output += chunk.toString(); });

    context.after(async () => {
        if (child.exitCode === null) {
            child.kill();
            await new Promise((resolve) => child.once("exit", resolve));
        }
        await fs.rm(dataDirectory, { recursive: true, force: true });
    });

    await waitForServer(child, `${baseUrl}/api/health`, () => output);
    assert.match(output, new RegExp(`Gather is listening on 0\\.0\\.0\\.0:${port}`));
    assert.match(output, /using the configured ADMIN_PASSWORD/);
    assert.equal(output.includes(password), false, "server should not print its configured password");

    const healthResponse = await fetch(`${baseUrl}/api/health`, { headers: { Origin: origin } });
    assert.equal(healthResponse.headers.get("access-control-allow-origin"), origin);

    for (const [filename, expectedSize] of [["icon-180.png", 180], ["icon-192.png", 192], ["icon-512.png", 512]]) {
        const iconResponse = await fetch(`${baseUrl}/${filename}`, { headers: { Origin: origin } });
        assert.equal(iconResponse.status, 200);
        assert.match(iconResponse.headers.get("content-type"), /^image\/png/);
        const icon = Buffer.from(await iconResponse.arrayBuffer());
        assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
        assert.equal(icon.readUInt32BE(16), expectedSize);
        assert.equal(icon.readUInt32BE(20), expectedSize);
    }

    const preflightResponse = await fetch(`${baseUrl}/api/admin/login`, {
        method: "OPTIONS",
        headers: {
            Origin: origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type"
        }
    });
    assert.equal(preflightResponse.status, 204);
    assert.match(preflightResponse.headers.get("access-control-allow-headers"), /Authorization/i);

    const blockedResponse = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: "https://untrusted.example" }
    });
    assert.equal(blockedResponse.status, 403);

    const publicEventsResponse = await fetch(`${baseUrl}/api/events`, { headers: { Origin: origin } });
    assert.equal(publicEventsResponse.status, 200);
    assert.deepEqual((await publicEventsResponse.json()).events, []);

    const blockedImportResponse = await fetch(`${baseUrl}/api/admin/import`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ events: [] })
    });
    assert.equal(blockedImportResponse.status, 401);

    const loginResponse = await fetch(`${baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ password })
    });
    assert.equal(loginResponse.status, 200);
    const session = await loginResponse.json();
    assert.equal(typeof session.token, "string");

    const eventsResponse = await fetch(`${baseUrl}/api/events`, {
        headers: { Origin: origin, Authorization: `Bearer ${session.token}` }
    });
    assert.equal(eventsResponse.status, 200);
    assert.deepEqual((await eventsResponse.json()).events, []);

    const analysisRequest = {
        chats: [{ name: "Family chat", text: "Dinner on June 4" }],
        images: [],
        referenceDate: "2026-12-20",
        timeZone: "Europe/Helsinki"
    };
    const consentResponse = await fetch(`${baseUrl}/api/admin/analyze`, {
        method: "POST",
        headers: {
            Origin: origin,
            Authorization: `Bearer ${session.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(analysisRequest)
    });
    assert.equal(consentResponse.status, 400);
    assert.match((await consentResponse.json()).error, /Confirm that selected files/);

    const analysisResponse = await fetch(`${baseUrl}/api/admin/analyze`, {
        method: "POST",
        headers: {
            Origin: origin,
            Authorization: `Bearer ${session.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ ...analysisRequest, consent: true })
    });
    assert.equal(analysisResponse.status, 503);
    assert.match((await analysisResponse.json()).error, /GEMINI_API_KEY/);

    const importResponse = await fetch(`${baseUrl}/api/admin/import`, {
        method: "POST",
        headers: {
            Origin: origin,
            Authorization: `Bearer ${session.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            events: [{
                title: "Test dinner",
                date: "2026-12-24",
                source: "Family chat",
                host: "Alex",
                time: "7:00 PM",
                links: ["https://example.com/dinner"]
            }]
        })
    });
    assert.equal(importResponse.status, 200);
    assert.equal((await importResponse.json()).importedCount, 1);

    const savedEventsResponse = await fetch(`${baseUrl}/api/events`, {
        headers: { Origin: origin, Authorization: `Bearer ${session.token}` }
    });
    const savedEvents = await savedEventsResponse.json();
    assert.deepEqual(savedEvents.events[0], {
        id: savedEvents.events[0].id,
        title: "Test dinner",
        date: "2026-12-24",
        source: "Family chat",
        host: "Alex",
        time: "7:00 PM",
        links: ["https://example.com/dinner"]
    });
    const publicSavedEventsResponse = await fetch(`${baseUrl}/api/events`, { headers: { Origin: origin } });
    assert.deepEqual((await publicSavedEventsResponse.json()).events, savedEvents.events);
});
