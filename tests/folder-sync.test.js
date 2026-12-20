const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createFolderSync } = require("../folder-sync");

test("imports every export before pruning all but the newest file", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-folder-sync-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const watchFolder = path.join(root, "exports");
    const statePath = path.join(root, "data", "folder-sync.json");
    await fs.mkdir(watchFolder, { recursive: true });

    const olderFile = path.join(watchFolder, "family-chat.txt");
    const newerFile = path.join(watchFolder, "school-chat.txt");
    await fs.writeFile(olderFile, "12/15/2026, 10:34 - Alex: Dinner on 6/4/2027", "utf8");
    await fs.writeFile(newerFile, "12/15/2026, 10:35 - Sam: Let's meet tomorrow", "utf8");
    await fs.utimes(olderFile, new Date("2026-12-15T10:00:00Z"), new Date("2026-12-15T10:00:00Z"));
    await fs.utimes(newerFile, new Date("2026-12-15T11:00:00Z"), new Date("2026-12-15T11:00:00Z"));

    const folderSync = createFolderSync({
        folderPath: watchFolder,
        statePath,
        intervalMs: 120 * 60 * 1000,
        keepNewest: 1
    });

    const firstScan = await folderSync.poll();
    assert.equal(firstScan.status.lastError, null);
    assert.equal(firstScan.status.importedCount, 2);
    assert.deepEqual(
        firstScan.events.map(({ date, source }) => ({ date, source })).sort((a, b) => a.source.localeCompare(b.source)),
        [
            { date: "2027-06-04", source: "family-chat" },
            { date: "2026-12-16", source: "school-chat" }
        ]
    );
    assert.deepEqual(await fs.readdir(watchFolder), ["school-chat.txt"]);

    const secondScan = await folderSync.poll();
    assert.equal(secondScan.status.importedCount, 0);
    assert.equal(secondScan.events.length, 2);

    const restartedSync = createFolderSync({
        folderPath: watchFolder,
        statePath,
        intervalMs: 120 * 60 * 1000,
        keepNewest: 1
    });
    const restored = await restartedSync.poll();
    assert.equal(restored.status.lastError, null);
    assert.deepEqual(restored.events.map(({ date, source }) => ({ date, source })).sort((a, b) => a.source.localeCompare(b.source)), [
        { date: "2027-06-04", source: "family-chat" },
        { date: "2026-12-16", source: "school-chat" }
    ]);
});

test("imports updates to the retained export without duplicating existing plans", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-folder-update-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const watchFolder = path.join(root, "exports");
    await fs.mkdir(watchFolder, { recursive: true });
    const exportPath = path.join(watchFolder, "group.txt");
    await fs.writeFile(exportPath, "12/15/2026, 10:34 - Alex: Dinner on 18 December", "utf8");

    const folderSync = createFolderSync({
        folderPath: watchFolder,
        statePath: path.join(root, "data", "folder-sync.json"),
        intervalMs: 120 * 60 * 1000,
        keepNewest: 1
    });

    await folderSync.poll();
    await fs.appendFile(exportPath, "\n12/15/2026, 10:35 - Alex: Let's meet tomorrow", "utf8");
    const updatedScan = await folderSync.poll();

    assert.equal(updatedScan.status.importedCount, 1);
    assert.deepEqual(updatedScan.events.map((event) => event.date).sort(), ["2026-12-16", "2026-12-18"]);
});

test("keeps plan edits and deletions when an export is scanned again", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-folder-edits-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const watchFolder = path.join(root, "exports");
    await fs.mkdir(watchFolder, { recursive: true });
    const exportPath = path.join(watchFolder, "group.txt");
    await fs.writeFile(exportPath, "12/15/2026, 10:34 - Alex: Dinner on 18 December", "utf8");

    const folderSync = createFolderSync({
        folderPath: watchFolder,
        statePath: path.join(root, "data", "folder-sync.json"),
        intervalMs: 120 * 60 * 1000,
        keepNewest: 1
    });
    const [original] = (await folderSync.poll()).events;
    await folderSync.updateEvent(original.id, {
        title: "Dinner with Alex",
        date: "2026-12-19",
        source: "group"
    });

    await fs.appendFile(exportPath, "\n12/15/2026, 10:35 - Alex: Let's meet tomorrow", "utf8");
    const updatedScan = await folderSync.poll();
    assert.deepEqual(updatedScan.events.map((event) => event.title).sort(), ["Dinner with Alex", "Let's meet"]);

    await folderSync.deleteEvent(original.id);
    await fs.appendFile(exportPath, "\n12/15/2026, 10:36 - Alex: Another meeting tomorrow", "utf8");
    const deletedScan = await folderSync.poll();
    assert.equal(deletedScan.events.some((event) => event.id === original.id), false);
    assert.deepEqual(deletedScan.events.map((event) => event.title).sort(), ["Another meeting", "Let's meet"]);
});

test("stores admin-submitted plans with stable IDs and deduplicates deleted plans", async (context) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gather-manual-import-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const folderSync = createFolderSync({
        folderPath: path.join(root, "exports"),
        statePath: path.join(root, "data", "folder-sync.json"),
        intervalMs: 120 * 60 * 1000,
        keepNewest: 1
    });
    await folderSync.initialize();
    const plannedEvent = {
        title: "Coffee with Alex",
        date: "2026-12-22",
        source: "friends",
        host: "Alex",
        time: "7:00 PM",
        links: ["https://example.com/coffee"]
    };

    const [imported] = await folderSync.importEvents([plannedEvent]);
    assert.match(imported.id, /^folder-manual-/);
    assert.equal(imported.host, "Alex");
    assert.equal(imported.time, "7:00 PM");
    assert.deepEqual(imported.links, ["https://example.com/coffee"]);
    assert.deepEqual(await folderSync.importEvents([plannedEvent]), []);
    assert.equal(folderSync.getSnapshot().events[0].title, plannedEvent.title);

    await folderSync.deleteEvent(imported.id);
    assert.deepEqual(await folderSync.importEvents([plannedEvent]), []);
    await assert.rejects(folderSync.importEvents([{ ...plannedEvent, links: ["javascript:alert(1)"] }]), {
        statusCode: 400
    });
    await assert.rejects(folderSync.importEvents([{ ...plannedEvent, date: "not-a-date" }]), {
        message: "The chat import contains an invalid plan."
    });
});
