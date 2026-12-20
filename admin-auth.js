const fs = require("node:fs/promises");
const path = require("node:path");
const { promisify } = require("node:util");
const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SALT_BYTES = 16;
const HASH_BYTES = 64;
const scryptAsync = promisify(scrypt);

function decodeBase64Url(value, expectedLength) {
    if (typeof value !== "string") return null;
    const decoded = Buffer.from(value, "base64url");
    return decoded.length === expectedLength ? decoded : null;
}

function createAdminAuth(options) {
    const credentialsPath = path.resolve(options.credentialsPath);
    const sessionTtlMs = options.sessionTtlMs || SESSION_TTL_MS;
    const fixedPassword = options.password;
    const sessions = new Map();
    let credentials = null;
    let initialized = false;

    async function initialize() {
        if (initialized) return null;
        await fs.mkdir(path.dirname(credentialsPath), { recursive: true });
        if (typeof fixedPassword === "string" && fixedPassword.length > 0) {
            const salt = randomBytes(SALT_BYTES);
            const passwordHash = await scryptAsync(fixedPassword, salt, HASH_BYTES);
            const saved = {
                version: 1,
                salt: salt.toString("base64url"),
                passwordHash: passwordHash.toString("base64url")
            };
            const temporaryPath = `${credentialsPath}.${process.pid}.tmp`;
            await fs.writeFile(temporaryPath, JSON.stringify(saved, null, 2), { encoding: "utf8", mode: 0o600 });
            await fs.rename(temporaryPath, credentialsPath);
            credentials = { salt, passwordHash };
            initialized = true;
            return null;
        }
        try {
            const saved = JSON.parse(await fs.readFile(credentialsPath, "utf8"));
            const salt = saved && saved.version === 1 ? decodeBase64Url(saved.salt, SALT_BYTES) : null;
            const passwordHash = saved && saved.version === 1 ? decodeBase64Url(saved.passwordHash, HASH_BYTES) : null;
            if (!salt || !passwordHash) {
                throw new Error("Saved admin credentials have an unsupported format.");
            }
            credentials = { salt, passwordHash };
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            const password = randomBytes(24).toString("base64url");
            const salt = randomBytes(SALT_BYTES);
            const passwordHash = await scryptAsync(password, salt, HASH_BYTES);
            const saved = {
                version: 1,
                salt: salt.toString("base64url"),
                passwordHash: passwordHash.toString("base64url")
            };
            const temporaryPath = `${credentialsPath}.${process.pid}.tmp`;
            await fs.writeFile(temporaryPath, JSON.stringify(saved, null, 2), { encoding: "utf8", mode: 0o600 });
            await fs.rename(temporaryPath, credentialsPath);
            credentials = { salt, passwordHash };
            initialized = true;
            return password;
        }
        initialized = true;
        return null;
    }

    async function login(password) {
        if (!initialized) throw new Error("Admin authentication has not been initialized.");
        if (typeof password !== "string") return null;
        const attemptedHash = await scryptAsync(password, credentials.salt, HASH_BYTES);
        if (!timingSafeEqual(attemptedHash, credentials.passwordHash)) return null;
        const token = randomBytes(32).toString("hex");
        const expiresAt = Date.now() + sessionTtlMs;
        sessions.set(token, expiresAt);
        return { token, expiresAt };
    }

    function validateSession(token) {
        if (typeof token !== "string") return false;
        const expiresAt = sessions.get(token);
        if (!expiresAt) return false;
        if (expiresAt <= Date.now()) {
            sessions.delete(token);
            return false;
        }
        return true;
    }

    function getSessionExpiry(token) {
        return validateSession(token) ? sessions.get(token) : null;
    }

    function logout(token) {
        if (typeof token === "string") sessions.delete(token);
    }

    function hasActiveSessions() {
        for (const [token, expiresAt] of sessions) {
            if (expiresAt <= Date.now()) sessions.delete(token);
        }
        return sessions.size > 0;
    }

    return { initialize, login, validateSession, getSessionExpiry, logout, hasActiveSessions };
}

module.exports = { createAdminAuth, SESSION_TTL_MS };
