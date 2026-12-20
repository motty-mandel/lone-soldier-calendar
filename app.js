const STORAGE_KEY = "gather-calendar-events-v1";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const calendarGrid = document.querySelector("#calendar-grid");
const monthLabel = document.querySelector("#month-label");
const dayEvents = document.querySelector("#day-events");
const dayEmpty = document.querySelector("#day-empty");
const selectedDateTitle = document.querySelector("#selected-date-title");
const dayCount = document.querySelector("#day-count");
const eventTotal = document.querySelector("#event-total");
const notice = document.querySelector("#notice");
const folderSyncStatus = document.querySelector("#folder-sync-status");
const adminButton = document.querySelector("#admin-access-button");
const adminDialog = document.querySelector("#admin-dialog");
const adminForm = document.querySelector("#admin-form");
const adminPassword = document.querySelector("#admin-password");
const adminNotice = document.querySelector("#admin-notice");
const importTopButton = document.querySelector("#import-trigger");
const importBannerButton = document.querySelector("#import-banner-button");
const adminImportHint = document.querySelector("#admin-import-hint");
const importInstructions = document.querySelector("#import-instructions");
const fileInput = document.querySelector("#chat-files");
const dialog = document.querySelector("#event-dialog");
const eventForm = document.querySelector("#event-form");

const today = dateOnly(new Date());
let visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let selectedDate = new Date(today);
let editingId = null;
let checkingFolderSync = false;
let isAdmin = false;
let events = loadEvents();

function dateOnly(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function createId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        const values = new Uint32Array(2);
        crypto.getRandomValues(values);
        return `${Date.now().toString(36)}-${values[0].toString(36)}${values[1].toString(36)}`;
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function parseDateKey(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return dateKey(date) === value ? date : null;
}

function loadEvents() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (!saved) return [];
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed)) throw new Error("Saved calendar data is not an event list.");
        return parsed.filter((item) =>
            item && typeof item.id === "string" && typeof item.title === "string" &&
            typeof item.date === "string" && parseDateKey(item.date)
        );
    } catch (error) {
        console.error("Could not read the saved calendar.", error);
        notice.textContent = "The saved calendar could not be read. You can still import chats or add plans.";
        return [];
    }
}

function saveEvents(nextEvents = events) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextEvents));
        events = nextEvents;
        return true;
    } catch (error) {
        console.error("Could not save calendar events on this device.", error);
        notice.textContent = "Could not save changes on this device. Check available browser storage.";
        return false;
    }
}

function formatLongDate(date) {
    return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(date);
}

function eventsOn(date) {
    return events.filter((item) => item.date === dateKey(date));
}

function renderCalendar() {
    calendarGrid.replaceChildren();
    const weekdayRow = document.createDocumentFragment();
    WEEKDAYS.forEach((day) => {
        const heading = document.createElement("span");
        heading.className = "weekday";
        heading.setAttribute("role", "columnheader");
        heading.textContent = day;
        weekdayRow.append(heading);
    });
    calendarGrid.append(weekdayRow);

    const firstOfMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    const firstVisible = new Date(firstOfMonth);
    firstVisible.setDate(firstVisible.getDate() - firstVisible.getDay());
    monthLabel.textContent = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(visibleMonth);

    for (let index = 0; index < 42; index += 1) {
        const date = new Date(firstVisible);
        date.setDate(firstVisible.getDate() + index);
        const dayEventsForDate = eventsOn(date);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "day-cell";
        button.setAttribute("role", "gridcell");
        button.setAttribute("aria-label", `${formatLongDate(date)}${dayEventsForDate.length ? `, ${dayEventsForDate.length} ${dayEventsForDate.length === 1 ? "plan" : "plans"}` : ""}`);
        if (date.getMonth() !== visibleMonth.getMonth()) button.classList.add("outside-month");
        if (dateKey(date) === dateKey(today)) button.classList.add("today");
        if (dateKey(date) === dateKey(selectedDate)) button.classList.add("selected");
        const number = document.createElement("span");
        number.className = "day-number";
        number.textContent = String(date.getDate());
        button.append(number);

        const dots = document.createElement("span");
        dots.className = "day-dots";
        dots.setAttribute("aria-hidden", "true");
        dayEventsForDate.slice(0, 3).forEach((item) => {
            const dot = document.createElement("span");
            dot.className = item.source ? "event-dot" : "event-dot manual";
            dots.append(dot);
        });
        if (dayEventsForDate.length > 3) {
            const more = document.createElement("span");
            more.className = "more-dot";
            more.textContent = `+${dayEventsForDate.length - 3}`;
            dots.append(more);
        }
        button.append(dots);
        button.addEventListener("click", () => {
            selectedDate = dateOnly(date);
            if (date.getMonth() !== visibleMonth.getMonth()) visibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
            render();
        });
        calendarGrid.append(button);
    }
}

function renderDay() {
    selectedDateTitle.textContent = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(selectedDate);
    const matching = eventsOn(selectedDate).sort((a, b) => a.title.localeCompare(b.title));
    dayCount.textContent = String(matching.length);
    dayEvents.replaceChildren();
    dayEmpty.hidden = matching.length > 0;
    matching.forEach((item) => {
        const article = document.createElement("article");
        article.className = `event-item${item.source ? "" : " manual-event"}`;
        const title = document.createElement("span");
        title.className = "event-title";
        title.textContent = item.title;
        const meta = document.createElement("span");
        meta.className = "event-meta";
        meta.textContent = item.source ? `From ${item.source}` : "Added by you";

        article.append(title, meta);
        if (!item.id.startsWith("folder-") || isAdmin) {
            const actions = document.createElement("div");
            actions.className = "event-actions";
            const edit = document.createElement("button");
            edit.className = "event-action";
            edit.type = "button";
            edit.title = "Edit plan";
            edit.setAttribute("aria-label", `Edit ${item.title}`);
            edit.textContent = "✎";
            edit.addEventListener("click", () => openEventDialog(item));
            const remove = document.createElement("button");
            remove.className = "event-action delete";
            remove.type = "button";
            remove.title = "Delete plan";
            remove.setAttribute("aria-label", `Delete ${item.title}`);
            remove.textContent = "×";
            remove.addEventListener("click", () => deleteEvent(item.id));
            actions.append(edit, remove);
            article.append(actions);
        }
        dayEvents.append(article);
    });
}

function render() {
    eventTotal.textContent = `${events.length} ${events.length === 1 ? "plan" : "plans"}`;
    renderCalendar();
    renderDay();
}

function eventKey(item) {
    return `${item.date}|${item.title.toLowerCase()}|${item.source || ""}`;
}

function setAdminAccess(authenticated) {
    const changed = isAdmin !== authenticated;
    isAdmin = authenticated;
    adminButton.textContent = isAdmin ? "Admin · sign out" : "Admin sign in";
    adminButton.setAttribute("aria-label", isAdmin ? "Sign out of admin access" : "Sign in as an admin");
    importTopButton.hidden = !isAdmin;
    importBannerButton.hidden = !isAdmin;
    adminImportHint.hidden = isAdmin;
    importInstructions.hidden = !isAdmin;
    if (changed) render();
}

async function refreshFolderSync() {
    if (checkingFolderSync) return;
    checkingFolderSync = true;
    try {
        const [statusResponse, eventsResponse, sessionResponse] = await Promise.all([
            fetch("/api/status", { cache: "no-store" }),
            fetch("/api/events", { cache: "no-store" }),
            fetch("/api/admin/session", { cache: "no-store" })
        ]);
        if (!statusResponse.ok || !eventsResponse.ok || !sessionResponse.ok) {
            throw new Error("The folder-sync server returned an error.");
        }
        const [status, payload, session] = await Promise.all([
            statusResponse.json(),
            eventsResponse.json(),
            sessionResponse.json()
        ]);
        if (!Array.isArray(payload.events) || typeof session.authenticated !== "boolean") {
            throw new Error("The folder-sync server returned invalid calendar data.");
        }
        setAdminAccess(session.authenticated);
        if (!isAdmin) {
            folderSyncStatus.dataset.state = "checking";
            folderSyncStatus.textContent = "Scheduled folder imports are paused until an admin signs in.";
        } else if (status.lastError) {
            folderSyncStatus.dataset.state = "error";
            folderSyncStatus.textContent = `Folder sync issue: ${status.lastError}`;
        } else {
            folderSyncStatus.dataset.state = "ready";
            folderSyncStatus.textContent = `Auto-importing from ${status.folderName} every 2 hours · deletes older .txt files`;
        }

        const serverEvents = payload.events.filter((item) =>
            item && typeof item.id === "string" && typeof item.title === "string" &&
            typeof item.date === "string" && parseDateKey(item.date) && item.id.startsWith("folder-")
        );
        const serverKeys = new Set(serverEvents.map(eventKey));
        const localEvents = events.filter((item) =>
            !item.id.startsWith("folder-") && !serverKeys.has(eventKey(item))
        );
        const mergedEvents = localEvents.concat(serverEvents);
        const changed = mergedEvents.length !== events.length || mergedEvents.some((item, index) =>
            !events[index] || item.id !== events[index].id || item.title !== events[index].title ||
            item.date !== events[index].date || item.source !== events[index].source
        );
        if (changed && saveEvents(mergedEvents)) {
            render();
        }
    } catch (error) {
        setAdminAccess(false);
        if (folderSyncStatus.dataset.state !== "error") {
            console.error("Could not connect to the scheduled folder importer.", error);
        }
        folderSyncStatus.dataset.state = "error";
        folderSyncStatus.textContent = "Folder sync is unavailable. Start the local server with npm start.";
    } finally {
        checkingFolderSync = false;
    }
}

async function verifyAdminAccess() {
    try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not verify admin access.");
        const session = await response.json();
        if (typeof session.authenticated !== "boolean") {
            throw new Error("The server returned invalid admin-session data.");
        }
        setAdminAccess(session.authenticated);
        return isAdmin;
    } catch (error) {
        console.error("Could not verify admin access.", error);
        setAdminAccess(false);
        notice.textContent = "Could not verify admin access. Check that the local server is running.";
        return false;
    }
}

function openAdminDialog() {
    adminNotice.textContent = "";
    adminPassword.value = "";
    if (typeof adminDialog.showModal === "function") adminDialog.showModal();
    else adminDialog.setAttribute("open", "");
    adminPassword.focus();
}

function closeAdminDialog() {
    if (typeof adminDialog.close === "function") adminDialog.close();
    else adminDialog.removeAttribute("open");
}

async function signOutAdmin() {
    try {
        const response = await fetch("/api/admin/logout", { method: "POST" });
        if (!response.ok) throw new Error("The server could not end admin access.");
        setAdminAccess(false);
        notice.textContent = "Admin signed out. Scheduled imports are paused until an admin signs in again.";
        await refreshFolderSync();
    } catch (error) {
        console.error("Could not sign out of admin access.", error);
        notice.textContent = "Could not sign out. Check that the local server is running.";
    }
}

adminButton.addEventListener("click", () => {
    if (isAdmin) void signOutAdmin();
    else openAdminDialog();
});
adminForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    adminNotice.textContent = "";
    try {
        const response = await fetch("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: adminPassword.value })
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not sign in as an admin.");
        adminPassword.value = "";
        setAdminAccess(true);
        closeAdminDialog();
        notice.textContent = "Admin signed in. Chat imports and scheduled folder sync are enabled for up to 8 hours.";
        await refreshFolderSync();
    } catch (error) {
        console.error("Could not sign in as an admin.", error);
        adminNotice.textContent = error.message || "Could not sign in. Check that the local server is running.";
    }
});
document.querySelector("#cancel-admin").addEventListener("click", closeAdminDialog);
document.querySelector("#close-admin-dialog").addEventListener("click", closeAdminDialog);

async function deleteEvent(id) {
    if (id.startsWith("folder-")) {
        try {
            const response = await fetch(`/api/events/${encodeURIComponent(id)}`, { method: "DELETE" });
            if (response.status === 401) setAdminAccess(false);
            if (!response.ok) throw new Error("The server could not delete this imported plan.");
        } catch (error) {
            console.error("Could not delete the synchronized plan.", error);
            notice.textContent = "Could not delete the imported plan from the local server. Check that it is running, then try again.";
            return;
        }
    }
    if (saveEvents(events.filter((item) => item.id !== id))) {
        notice.textContent = "Plan removed.";
        render();
    }
}

function openEventDialog(item = null) {
    editingId = item ? item.id : null;
    document.querySelector("#dialog-title").textContent = item ? "Edit this plan" : "Add a plan";
    document.querySelector("#event-title").value = item ? item.title : "";
    document.querySelector("#event-date").value = item ? item.date : dateKey(selectedDate);
    document.querySelector("#event-source").value = item ? (item.source || "") : "";
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    document.querySelector("#event-title").focus();
}

function closeDialog() {
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
}

eventForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const title = document.querySelector("#event-title").value.trim();
    const date = document.querySelector("#event-date").value;
    const source = document.querySelector("#event-source").value.trim();
    if (!title || !parseDateKey(date)) {
        notice.textContent = "Enter a plan and a valid date.";
        return;
    }
    let updatedEvents;
    if (editingId) {
        const existingEvent = events.find((item) => item.id === editingId);
        if (!existingEvent) {
            notice.textContent = "That plan is no longer available. Refresh the calendar and try again.";
            return;
        }
        let updatedEvent = { ...existingEvent, title, date, source };
        if (editingId.startsWith("folder-")) {
            try {
                const response = await fetch(`/api/events/${encodeURIComponent(editingId)}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, date, source })
                });
                const payload = await response.json();
                if (response.status === 401) setAdminAccess(false);
                if (!response.ok) throw new Error(payload.error || "The server could not update this plan.");
                updatedEvent = payload;
            } catch (error) {
                console.error("Could not update the synchronized plan.", error);
                notice.textContent = "Could not update the imported plan on the local server. Check that it is running, then try again.";
                return;
            }
        }
        updatedEvents = events.map((item) => item.id === editingId ? updatedEvent : item);
    } else {
        updatedEvents = events.concat({ id: createId(), title, date, source });
    }
    selectedDate = parseDateKey(date);
    visibleMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
    if (saveEvents(updatedEvents)) {
        notice.textContent = "";
        render();
        closeDialog();
    }
});

document.querySelector("#add-event-button").addEventListener("click", () => openEventDialog());
document.querySelector("#cancel-event").addEventListener("click", closeDialog);
document.querySelector(".close-dialog").addEventListener("click", closeDialog);
document.querySelector("#previous-month").addEventListener("click", () => moveMonth(-1));
document.querySelector("#next-month").addEventListener("click", () => moveMonth(1));
document.querySelector("#today-button").addEventListener("click", () => {
    selectedDate = new Date(today);
    visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    render();
});
importTopButton.addEventListener("click", () => fileInput.click());
importBannerButton.addEventListener("click", () => fileInput.click());
function moveMonth(offset) {
    const day = selectedDate.getDate();
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + offset, 1);
    const lastDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
    selectedDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), Math.min(day, lastDay));
    render();
}

async function importFiles(files) {
    if (!files.length) return;
    if (!await verifyAdminAccess()) {
        notice.textContent = "Sign in as an admin before importing chat exports.";
        fileInput.value = "";
        return;
    }
    notice.textContent = `Reading ${files.length} ${files.length === 1 ? "chat" : "chats"} on this device…`;
    const imported = [];
    try {
        for (const file of files) {
            if (!file.name.toLowerCase().endsWith(".txt") && file.type !== "text/plain") {
                throw new Error(`${file.name} is not a plain text chat export.`);
            }
            const text = await file.text();
            imported.push(...window.GatherChatParser.parseChatText(text, file.name.replace(/\.txt$/i, "")));
        }
    } catch (error) {
        console.error("Could not import WhatsApp chat exports.", error);
        notice.textContent = error.message || "Could not read one of those chat exports.";
        fileInput.value = "";
        return;
    }

    const existing = new Set(events.map(eventKey));
    const fresh = imported.filter((item) => {
        const key = eventKey(item);
        if (existing.has(key)) return false;
        existing.add(key);
        return true;
    });
    if (!fresh.length) {
        notice.textContent = imported.length ? "Those plans are already in your calendar." : "No event dates found. Try an export with messages like “Dinner on 18 August” or “Let’s meet tomorrow”.";
        fileInput.value = "";
        return;
    }
    try {
        const response = await fetch("/api/admin/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ events: fresh })
        });
        const payload = await response.json();
        if (!response.ok) {
            if (response.status === 401) setAdminAccess(false);
            throw new Error(payload.error || "Could not import chat plans.");
        }
        if (!Array.isArray(payload.events) || typeof payload.importedCount !== "number") {
            throw new Error("The server returned invalid import results.");
        }
        if (payload.events.length) {
            if (!saveEvents(events.concat(payload.events))) {
                fileInput.value = "";
                return;
            }
            const firstDate = parseDateKey(payload.events[0].date);
            selectedDate = firstDate;
            visibleMonth = new Date(firstDate.getFullYear(), firstDate.getMonth(), 1);
            render();
        }
        notice.textContent = payload.importedCount
            ? `Found ${payload.importedCount} ${payload.importedCount === 1 ? "plan" : "plans"}${imported.length > payload.importedCount ? ` (${imported.length - payload.importedCount} duplicate${imported.length - payload.importedCount === 1 ? "" : "s"} skipped)` : ""}.`
            : "Those plans are already in your calendar.";
        await refreshFolderSync();
    } catch (error) {
        console.error("Could not save imported chat plans.", error);
        notice.textContent = error.message || "Could not save imported chat plans.";
    }
    fileInput.value = "";
}

fileInput.addEventListener("change", () => void importFiles(Array.from(fileInput.files || [])));
render();
void refreshFolderSync();
window.setInterval(() => void refreshFolderSync(), 60 * 1000);

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.error("Could not register the offline service worker.", error);
    });
}
