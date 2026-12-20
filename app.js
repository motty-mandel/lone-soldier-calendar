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

        const details = document.createElement("div");
        details.className = "event-details";
        const host = document.createElement("span");
        host.textContent = item.host ? `Hosted by ${item.host}` : "Host not specified";
        const time = document.createElement("span");
        time.textContent = item.time ? `Time: ${item.time}` : "Time not specified";
        details.append(host, time);

        article.append(title, meta, details);
        const links = Array.isArray(item.links) ? item.links.map(safeHttpUrl).filter(Boolean) : [];
        if (links.length) {
            const linkList = document.createElement("div");
            linkList.className = "event-links";
            links.forEach((url) => {
                const link = document.createElement("a");
                link.className = "event-link";
                link.href = url;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.textContent = url;
                linkList.append(link);
            });
            article.append(linkList);
        }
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

function safeHttpUrl(value) {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
        return url.href;
    } catch (error) {
        return null;
    }
}

function render() {
    eventTotal.textContent = `${events.length} ${events.length === 1 ? "plan" : "plans"}`;
    renderCalendar();
    renderDay();
}

function eventKey(item) {
    return `${item.date}|${item.title.toLowerCase()}|${item.source || ""}`;
}

function setAdminAccess(authenticated, clearStoredToken = !authenticated) {
    const changed = isAdmin !== authenticated;
    isAdmin = authenticated;
    if (clearStoredToken) window.GatherApi.clearToken();
    adminButton.textContent = isAdmin ? "Admin · sign out" : "Admin sign in";
    adminButton.setAttribute("aria-label", isAdmin ? "Sign out of admin access" : "Sign in as an admin");
    if (changed) render();
}

async function refreshFolderSync() {
    if (checkingFolderSync) return;
    checkingFolderSync = true;
    try {
        const sessionResponse = await window.GatherApi.fetch("/api/admin/session", { cache: "no-store" });
        if (!sessionResponse.ok) throw new Error("The calendar server returned an error.");
        const session = await sessionResponse.json();
        if (typeof session.authenticated !== "boolean") {
            throw new Error("The calendar server returned invalid admin-session data.");
        }
        setAdminAccess(session.authenticated);
    } catch (error) {
        setAdminAccess(false, false);
        console.error("Could not check admin access.", error);
    }

    try {
        const eventsResponse = await window.GatherApi.fetch("/api/events", { cache: "no-store" });
        if (!eventsResponse.ok) throw new Error("Could not load shared plans from the calendar server.");
        const payload = await eventsResponse.json();
        if (!Array.isArray(payload.events)) {
            throw new Error("The calendar server returned invalid calendar data.");
        }
        const serverEvents = payload.events
            .filter((item) =>
                item && typeof item.id === "string" && typeof item.title === "string" &&
                typeof item.date === "string" && parseDateKey(item.date) && item.id.startsWith("folder-")
            )
            .map((item) => ({
                ...item,
                host: typeof item.host === "string" ? item.host : "",
                time: typeof item.time === "string" ? item.time : "",
                links: Array.isArray(item.links) ? item.links : []
            }));
        const sharedCount = serverEvents.length;
        const sharedLabel = `${sharedCount} imported ${sharedCount === 1 ? "plan" : "plans"}`;
        folderSyncStatus.dataset.state = "ready";
        folderSyncStatus.textContent = isAdmin
            ? `Connected to the shared calendar: ${sharedLabel}. Upload chats on the separate import page.`
            : sharedCount
                ? `${sharedLabel} ${sharedCount === 1 ? "is" : "are"} public. Sign in to manage imported plans and imports.`
                : "No imported plans are shared yet. Upload chats and save plans to share them.";

        const serverKeys = new Set(serverEvents.map(eventKey));
        const localEvents = events.filter((item) =>
            !item.id.startsWith("folder-") && !serverKeys.has(eventKey(item))
        );
        const mergedEvents = localEvents.concat(serverEvents);
        const changed = mergedEvents.length !== events.length || mergedEvents.some((item, index) =>
            !events[index] || item.id !== events[index].id || item.title !== events[index].title ||
            item.date !== events[index].date || item.source !== events[index].source ||
            item.host !== events[index].host || item.time !== events[index].time ||
            JSON.stringify(item.links || []) !== JSON.stringify(events[index].links || [])
        );
        if (changed && saveEvents(mergedEvents)) render();
    } catch (error) {
        console.error("Could not load the public calendar.", error);
        folderSyncStatus.dataset.state = "error";
        folderSyncStatus.textContent = "Calendar server unavailable. Check its URL and connection.";
    } finally {
        checkingFolderSync = false;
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
        const response = await window.GatherApi.fetch("/api/admin/logout", { method: "POST" });
        if (!response.ok) throw new Error("The server could not end admin access.");
        window.GatherApi.clearToken();
        setAdminAccess(false);
        notice.textContent = "Admin signed out.";
    } catch (error) {
        console.error("Could not sign out of admin access.", error);
        notice.textContent = "Could not sign out. Check the calendar server connection.";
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
        const response = await window.GatherApi.fetch("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: adminPassword.value })
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not sign in as an admin.");
        if (typeof payload.token !== "string") throw new Error("The server did not return an admin session token.");
        window.GatherApi.setToken(payload.token);
        adminPassword.value = "";
        setAdminAccess(true);
        closeAdminDialog();
        notice.textContent = "Admin signed in. You can now edit imported plans.";
        await refreshFolderSync();
    } catch (error) {
        console.error("Could not sign in as an admin.", error);
        adminNotice.textContent = error.message || "Could not sign in. Check the calendar server connection.";
    }
});
document.querySelector("#cancel-admin").addEventListener("click", closeAdminDialog);
document.querySelector("#close-admin-dialog").addEventListener("click", closeAdminDialog);

async function deleteEvent(id) {
    if (id.startsWith("folder-")) {
        try {
            const response = await window.GatherApi.fetch(`/api/events/${encodeURIComponent(id)}`, { method: "DELETE" });
            if (response.status === 401) setAdminAccess(false);
            if (!response.ok) throw new Error("The server could not delete this imported plan.");
        } catch (error) {
            console.error("Could not delete the synchronized plan.", error);
            notice.textContent = "Could not delete the imported plan from the server. Check the connection and try again.";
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
    document.querySelector("#event-host").value = item ? (item.host || "") : "";
    document.querySelector("#event-time").value = item ? (item.time || "") : "";
    document.querySelector("#event-links").value = item && Array.isArray(item.links) ? item.links.join("\n") : "";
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
    const host = document.querySelector("#event-host").value.trim();
    const time = document.querySelector("#event-time").value.trim();
    const rawLinks = document.querySelector("#event-links").value.split(/\r?\n/).map((link) => link.trim()).filter(Boolean);
    if (!title || !parseDateKey(date)) {
        notice.textContent = "Enter a plan and a valid date.";
        return;
    }
    const links = rawLinks.map(safeHttpUrl);
    if (host.length > 80 || time.length > 40 || rawLinks.length > 10 || links.some((link) => !link)) {
        notice.textContent = "Use a host under 80 characters, a time under 40 characters, and up to 10 valid HTTP or HTTPS links.";
        return;
    }
    const details = { host, time, links: Array.from(new Set(links)) };
    let updatedEvents;
    if (editingId) {
        const existingEvent = events.find((item) => item.id === editingId);
        if (!existingEvent) {
            notice.textContent = "That plan is no longer available. Refresh the calendar and try again.";
            return;
        }
        let updatedEvent = { ...existingEvent, title, date, source, ...details };
        if (editingId.startsWith("folder-")) {
            try {
                const response = await window.GatherApi.fetch(`/api/events/${encodeURIComponent(editingId)}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ title, date, source, ...details })
                });
                const payload = await response.json();
                if (response.status === 401) setAdminAccess(false);
                if (!response.ok) throw new Error(payload.error || "The server could not update this plan.");
                updatedEvent = payload;
            } catch (error) {
                console.error("Could not update the synchronized plan.", error);
                notice.textContent = "Could not update the imported plan on the server. Check the connection and try again.";
                return;
            }
        }
        updatedEvents = events.map((item) => item.id === editingId ? updatedEvent : item);
    } else {
        updatedEvents = events.concat({ id: createId(), title, date, source, ...details });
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
function moveMonth(offset) {
    const day = selectedDate.getDate();
    visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + offset, 1);
    const lastDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
    selectedDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), Math.min(day, lastDay));
    render();
}

render();
void refreshFolderSync();
window.setInterval(() => void refreshFolderSync(), 60 * 1000);

if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.error("Could not register the offline service worker.", error);
    });
}
