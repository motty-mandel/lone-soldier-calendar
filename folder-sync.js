const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { isWhatsAppExport, parseChatText } = require("./chat-parser");

function hash(value) {
    return createHash("sha256").update(value).digest("hex");
}

function eventKey(event) {
    return `${event.source}|${event.date}|${event.title.toLowerCase()}`;
}

function emptyState() {
    return { version: 1, events: [], fileHashes: {}, ignoredEventIds: [] };
}

function isValidDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return false;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.getFullYear() === Number(match[1]) &&
        date.getMonth() === Number(match[2]) - 1 &&
        date.getDate() === Number(match[3]);
}

function normalizeEventDetails(values) {
    const host = values.host === undefined ? "" : values.host;
    const time = values.time === undefined ? "" : values.time;
    const links = values.links === undefined ? [] : values.links;
    if (typeof host !== "string" || host.trim().length > 80 ||
        typeof time !== "string" || time.trim().length > 40 ||
        !Array.isArray(links) || links.length > 10) {
        const error = new Error("The event host, time, or links are invalid.");
        error.statusCode = 400;
        throw error;
    }

    const normalizedLinks = links.map((value) => {
        if (typeof value !== "string" || !value.trim() || value.trim().length > 2048) {
            const error = new Error("Each event link must be a valid HTTP or HTTPS URL.");
            error.statusCode = 400;
            throw error;
        }
        let url;
        try {
            url = new URL(value.trim());
        } catch (error) {
            const invalidUrl = new Error("Each event link must be a valid HTTP or HTTPS URL.");
            invalidUrl.statusCode = 400;
            throw invalidUrl;
        }
        if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
            const error = new Error("Each event link must be a valid HTTP or HTTPS URL.");
            error.statusCode = 400;
            throw error;
        }
        return url.href;
    });

    return {
        host: host.trim(),
        time: time.trim(),
        links: Array.from(new Set(normalizedLinks))
    };
}

function createFolderSync(options) {
    const folderPath = path.resolve(options.folderPath);
    const statePath = path.resolve(options.statePath);
    const intervalMs = options.intervalMs;
    const keepNewest = options.keepNewest || 1;
    let state = emptyState();
    let initialized = false;
    let activePoll = null;
    let timer = null;
    const status = {
        folderName: path.basename(folderPath) || folderPath,
        intervalMs,
        keepNewest,
        lastChecked: null,
        lastSuccess: null,
        lastError: null,
        importedCount: 0,
        filesFound: 0
    };

    async function initialize() {
        if (initialized) return;
        await fs.mkdir(folderPath, { recursive: true });
        await fs.mkdir(path.dirname(statePath), { recursive: true });
        try {
            const saved = JSON.parse(await fs.readFile(statePath, "utf8"));
            if (!saved || saved.version !== 1 || !Array.isArray(saved.events) ||
                !saved.fileHashes || typeof saved.fileHashes !== "object") {
                throw new Error("Saved folder-sync data has an unsupported format.");
            }
            state = {
                ...saved,
                ignoredEventIds: Array.isArray(saved.ignoredEventIds) ? saved.ignoredEventIds : []
            };
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            await persist(state);
        }
        initialized = true;
    }

    async function persist(nextState) {
        const temporaryPath = `${statePath}.${process.pid}.tmp`;
        await fs.mkdir(path.dirname(statePath), { recursive: true });
        await fs.writeFile(temporaryPath, JSON.stringify(nextState, null, 2), "utf8");
        await fs.rename(temporaryPath, statePath);
    }

    async function poll() {
        if (activePoll) return activePoll;
        activePoll = (async () => {
            status.lastChecked = new Date().toISOString();
            status.importedCount = 0;
            try {
                await initialize();
                const entries = await fs.readdir(folderPath, { withFileTypes: true });
                const files = [];
                for (const entry of entries) {
                    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".txt")) continue;
                    const filePath = path.join(folderPath, entry.name);
                    const fileStat = await fs.stat(filePath);
                    files.push({ name: entry.name, filePath, modifiedAt: fileStat.mtimeMs });
                }
                files.sort((first, second) =>
                    second.modifiedAt - first.modifiedAt || first.name.localeCompare(second.name)
                );
                status.filesFound = files.length;

                const nextState = {
                    version: 1,
                    events: state.events.slice(),
                    fileHashes: { ...state.fileHashes },
                    ignoredEventIds: state.ignoredEventIds.slice()
                };
                const knownEvents = new Set(nextState.events.map(eventKey));
                const knownIds = new Set(nextState.events.map((event) => event.id));
                const ignoredIds = new Set(nextState.ignoredEventIds);
                let stateChanged = false;

                for (const file of files) {
                    const before = await fs.stat(file.filePath);
                    const content = await fs.readFile(file.filePath);
                    const after = await fs.stat(file.filePath);
                    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
                        throw new Error(`Export "${file.name}" changed while it was being read.`);
                    }

                    const text = content.toString("utf8");
                    if (!isWhatsAppExport(text)) {
                        throw new Error(`"${file.name}" does not look like a supported WhatsApp text export.`);
                    }
                    const contentHash = hash(content);
                    if (nextState.fileHashes[file.name] === contentHash) continue;

                    const source = path.basename(file.name, path.extname(file.name));
                    const imported = parseChatText(text, source, {
                        idFactory: (event) => `folder-${hash(eventKey(event)).slice(0, 32)}`
                    });
                    for (const event of imported) {
                        const key = eventKey(event);
                        if (knownIds.has(event.id) || ignoredIds.has(event.id) || knownEvents.has(key)) continue;
                        knownEvents.add(key);
                        knownIds.add(event.id);
                        nextState.events.push(event);
                        status.importedCount += 1;
                    }
                    nextState.fileHashes[file.name] = contentHash;
                    stateChanged = true;
                }

                if (stateChanged) {
                    await persist(nextState);
                    state = nextState;
                }

                for (const file of files.slice(keepNewest)) {
                    await fs.unlink(file.filePath);
                    delete nextState.fileHashes[file.name];
                    stateChanged = true;
                }
                if (stateChanged) {
                    await persist(nextState);
                    state = nextState;
                }

                status.lastSuccess = new Date().toISOString();
                status.lastError = null;
                return getSnapshot();
            } catch (error) {
                console.error("Scheduled chat-export import failed.", error);
                status.lastError = error.code === "ENOENT"
                    ? "The watched folder or sync data is missing. Check server-config.json."
                    : "Could not read or clean up the watched folder. Check file permissions and the server log.";
                return getSnapshot();
            } finally {
                activePoll = null;
            }
        })();
        return activePoll;
    }

    function getSnapshot() {
        return {
            events: state.events.map((event) => ({ ...event })),
            status: { ...status }
        };
    }

    async function updateEvent(id, values) {
        const existing = state.events.find((event) => event.id === id);
        if (!existing) return null;
        if (!values || typeof values.title !== "string" || typeof values.date !== "string" ||
            typeof values.source !== "string" || !values.title.trim() ||
            values.title.trim().length > 120 || values.source.trim().length > 80 ||
            !isValidDate(values.date)) {
            throw new Error("The updated plan is invalid.");
        }
        const details = normalizeEventDetails({
            host: values.host === undefined ? existing.host || "" : values.host,
            time: values.time === undefined ? existing.time || "" : values.time,
            links: values.links === undefined ? existing.links || [] : values.links
        });
        const updatedEvent = {
            ...existing,
            title: values.title.trim(),
            date: values.date,
            source: values.source.trim(),
            ...details
        };
        const nextState = {
            ...state,
            events: state.events.map((event) => event.id === id ? updatedEvent : event)
        };
        await persist(nextState);
        state = nextState;
        return { ...updatedEvent };
    }

    async function importEvents(importedEvents) {
        if (!Array.isArray(importedEvents) || importedEvents.length > 5000) {
            const error = new Error("The chat import must contain no more than 5,000 plans.");
            error.statusCode = 400;
            throw error;
        }
        const nextState = {
            ...state,
            events: state.events.slice(),
            ignoredEventIds: state.ignoredEventIds.slice()
        };
        const knownEvents = new Set(nextState.events.map(eventKey));
        const knownIds = new Set(nextState.events.map((event) => event.id));
        const ignoredIds = new Set(nextState.ignoredEventIds);
        const added = [];

        for (const item of importedEvents) {
            if (!item || typeof item.title !== "string" || typeof item.date !== "string" ||
                typeof item.source !== "string" || !item.title.trim() ||
                item.title.trim().length > 120 || item.source.trim().length > 80 ||
                !isValidDate(item.date)) {
                const error = new Error("The chat import contains an invalid plan.");
                error.statusCode = 400;
                throw error;
            }
            const details = normalizeEventDetails(item);
            const event = {
                id: `folder-manual-${hash(eventKey({
                    title: item.title.trim(),
                    date: item.date,
                    source: item.source.trim()
                })).slice(0, 32)}`,
                title: item.title.trim(),
                date: item.date,
                source: item.source.trim(),
                ...details
            };
            const key = eventKey(event);
            if (knownIds.has(event.id) || ignoredIds.has(event.id) || knownEvents.has(key)) continue;
            knownEvents.add(key);
            knownIds.add(event.id);
            nextState.events.push(event);
            added.push({ ...event });
        }

        if (added.length) {
            await persist(nextState);
            state = nextState;
        }
        return added;
    }

    async function deleteEvent(id) {
        if (!state.events.some((event) => event.id === id)) return false;
        const nextState = {
            ...state,
            events: state.events.filter((event) => event.id !== id),
            ignoredEventIds: Array.from(new Set([...state.ignoredEventIds, id]))
        };
        await persist(nextState);
        state = nextState;
        return true;
    }

    async function start() {
        await initialize();
        await poll();
        if (!timer) {
            timer = setInterval(() => void poll(), intervalMs);
        }
        return getSnapshot();
    }

    function stop() {
        if (timer) clearInterval(timer);
        timer = null;
    }

    return { initialize, poll, start, stop, getSnapshot, updateEvent, importEvents, deleteEvent };
}

module.exports = { createFolderSync };
