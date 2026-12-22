const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createAdminAuth } = require("../admin-auth");

test("uses a configured password, stores only its hash, and validates admin sessions", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-admin-auth-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const credentialsPath = path.join(root, "admin-auth.json");
    const password = "fixed-test-password";
    const auth = createAdminAuth({ credentialsPath, password, sessionTtlMs: 500 });

    assert.equal(await auth.initialize(), null);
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
        password: "fixed-test-password",
        sessionTtlMs: 30
    });
    await auth.initialize();
    const password = "fixed-test-password";
    const session = await auth.login(password);
    await new Promise((resolve) => setTimeout(resolve, 50));

    assert.equal(auth.validateSession(session.token), false);
    assert.equal(auth.hasActiveSessions(), false);
});

test("uses a configured password across restarts without storing it in credentials", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-admin-fixed-password-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const credentialsPath = path.join(root, "admin-auth.json");
    const password = "fixed-test-password";

    const firstAuth = createAdminAuth({ credentialsPath, password });
    assert.equal(await firstAuth.initialize(), null);
    assert.ok(await firstAuth.login(password));
    assert.equal(await firstAuth.login("not-the-password"), null);

    const credentials = await fs.readFile(credentialsPath, "utf8");
    assert.equal(credentials.includes(password), false);
    const restartedAuth = createAdminAuth({ credentialsPath, password });
    await restartedAuth.initialize();
    assert.ok(await restartedAuth.login(password));
});

test("refuses to start without a configured password", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-admin-missing-password-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const auth = createAdminAuth({ credentialsPath: path.join(root, "admin-auth.json") });

    await assert.rejects(auth.initialize(), /ADMIN_PASSWORD must be configured/);
});
