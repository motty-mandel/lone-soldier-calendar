const adminForm = document.querySelector("#admin-form");
const adminPassword = document.querySelector("#admin-password");
const authState = document.querySelector("#upload-auth-state");
const signOutButton = document.querySelector("#sign-out-button");
const uploadForm = document.querySelector("#upload-form");
const fileInput = document.querySelector("#chat-files");
const uploadButton = document.querySelector("#upload-button");
const uploadStatus = document.querySelector("#upload-status");
let isAdmin = false;

function showStatus(message, state = "") {
    uploadStatus.textContent = message;
    uploadStatus.dataset.state = state;
}

function setAdminAccess(authenticated) {
    isAdmin = authenticated;
    if (!isAdmin) window.GatherApi.clearToken();
    authState.textContent = isAdmin
        ? "Signed in. Select one or more .txt files to import."
        : "Sign in as an admin to upload chat exports.";
    adminForm.hidden = isAdmin;
    uploadForm.hidden = !isAdmin;
    signOutButton.hidden = !isAdmin;
}

async function checkAdminAccess() {
    try {
        const response = await window.GatherApi.fetch("/api/admin/session", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not check admin access.");
        const session = await response.json();
        if (typeof session.authenticated !== "boolean") {
            throw new Error("The server returned invalid admin-session data.");
        }
        setAdminAccess(session.authenticated);
    } catch (error) {
        setAdminAccess(false, false);
        authState.textContent = "Could not connect to the calendar server. Check its URL and try again.";
        showStatus(error.message, "error");
    }
}

adminForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus("");
    try {
        const response = await window.GatherApi.fetch("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: adminPassword.value })
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Could not sign in.");
        if (typeof payload.token !== "string") throw new Error("The server did not return an admin session token.");
        window.GatherApi.setToken(payload.token);
        adminPassword.value = "";
        setAdminAccess(true);
        showStatus("Signed in. Your chat files will be parsed in this browser.", "success");
    } catch (error) {
        console.error("Could not sign in to chat uploads.", error);
        showStatus(error.message || "Could not sign in. Check the calendar server connection.", "error");
    }
});

signOutButton.addEventListener("click", async () => {
    try {
        const response = await window.GatherApi.fetch("/api/admin/logout", { method: "POST" });
        if (!response.ok) throw new Error("Could not sign out.");
        setAdminAccess(false);
        showStatus("Signed out.", "success");
    } catch (error) {
        console.error("Could not sign out of chat uploads.", error);
        showStatus(error.message || "Could not sign out.", "error");
    }
});

uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const files = Array.from(fileInput.files || []);
    if (!files.length) {
        showStatus("Choose at least one .txt chat export.", "error");
        return;
    }
    uploadButton.disabled = true;
    showStatus(`Reading ${files.length} ${files.length === 1 ? "chat" : "chats"} in this browser…`);

    try {
        const events = [];
        for (const file of files) {
            if (!file.name.toLowerCase().endsWith(".txt")) {
                throw new Error(`${file.name} is not a .txt export.`);
            }
            const text = await file.text();
            events.push(...window.GatherChatParser.parseChatText(text, file.name.replace(/\.txt$/i, "")));
        }
        if (!events.length) {
            showStatus("No event dates found. Try an export with messages like “Dinner on 18 August” or “Let’s meet tomorrow”.", "error");
            return;
        }
        if (events.length > 5000) {
            throw new Error("These exports contain more than 5,000 possible plans. Select fewer files and try again.");
        }

        const response = await window.GatherApi.fetch("/api/admin/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ events })
        });
        const payload = await response.json();
        if (response.status === 401) {
            setAdminAccess(false);
            throw new Error("Your admin session expired. Sign in again to import chats.");
        }
        if (!response.ok) throw new Error(payload.error || "Could not save plans to the calendar.");
        if (!Array.isArray(payload.events) || typeof payload.importedCount !== "number") {
            throw new Error("The server returned invalid import results.");
        }
        showStatus(payload.importedCount
            ? `Added ${payload.importedCount} ${payload.importedCount === 1 ? "plan" : "plans"} to the shared calendar${events.length > payload.importedCount ? `; ${events.length - payload.importedCount} duplicates skipped` : ""}.`
            : "Those plans are already in the calendar.", "success");
        fileInput.value = "";
    } catch (error) {
        console.error("Could not import chat exports.", error);
        showStatus(error.message || "Could not import those chat files.", "error");
    } finally {
        uploadButton.disabled = false;
    }
});

void checkAdminAccess();
