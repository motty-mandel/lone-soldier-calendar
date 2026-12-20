const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createAdminAuth } = require("../admin-auth");

test("generates a one-time password, stores only its hash, and validates admin sessions", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-admin-auth-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const credentialsPath = path.join(root, "admin-auth.json");
    const auth = createAdminAuth({ credentialsPath, sessionTtlMs: 500 });

    const password = await auth.initialize();
    assert.equal(typeof password, "string");
    assert.equal(password.length, 32);
    assert.equal(await auth.initialize(), null);

    const credentials = await fs.readFile(credentialsPath, "utf8");
    assert.equal(credentials.includes(password), false);
    assert.equal(await auth.login("not-the-password"), null);

    const session = await auth.login(password);
    assert.ok(session);
    assert.equal(auth.validateSession(session.token), true);
    assert.equal(auth.getSessionExpiry(session.token), session.expiresAt);
    assert.equal(auth.hasActiveSessions(), true);

    auth.logout(session.token);
    assert.equal(auth.validateSession(session.token), false);
    assert.equal(auth.hasActiveSessions(), false);
});

test("requires reauthentication when an admin session expires", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-admin-expiry-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const auth = createAdminAuth({
        credentialsPath: path.join(root, "admin-auth.json"),
        sessionTtlMs: 30
    });
    const password = await auth.initialize();
    const session = await auth.login(password);
    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(auth.validateSession(session.token), false);
    assert.equal(auth.hasActiveSessions(), false);
});
