const adminForm = document.querySelector("#admin-form");
const adminPassword = document.querySelector("#admin-password");
const authState = document.querySelector("#upload-auth-state");
const signOutButton = document.querySelector("#sign-out-button");
const uploadForm = document.querySelector("#upload-form");
const chatFileInput = document.querySelector("#chat-files");
const imageFileInput = document.querySelector("#image-files");
const fileSelectionStatus = document.querySelector("#file-selection-status");
const analysisConsent = document.querySelector("#analysis-consent");
const analyzeButton = document.querySelector("#analyze-button");
const analysisPreview = document.querySelector("#analysis-preview");
const analysisResults = document.querySelector("#analysis-results");
const savePlansButton = document.querySelector("#save-plans");
const discardAnalysisButton = document.querySelector("#discard-analysis");
const uploadStatus = document.querySelector("#upload-status");
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_CHAT_BYTES = 750000;
const imageTypes = new Map([
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".png", "image/png"],
    [".gif", "image/gif"],
    [".webp", "image/webp"]
]);
let isAdmin = false;

function showStatus(message, state = "") {
    uploadStatus.textContent = message;
    uploadStatus.dataset.state = state;
}

function updateFileSelectionStatus() {
    const textCount = chatFileInput.files.length;
    const imageCount = imageFileInput.files.length;
    const total = textCount + imageCount;
    if (!total) {
        fileSelectionStatus.textContent = "No files selected yet.";
        return;
    }

    const details = [];
    if (textCount) details.push(`${textCount} text ${textCount === 1 ? "file" : "files"}`);
    if (imageCount) details.push(`${imageCount} ${imageCount === 1 ? "image" : "images"}`);
    fileSelectionStatus.textContent = `${total} selected: ${details.join(" and ")}.`;
}

function setAdminAccess(authenticated, clearStoredToken = !authenticated) {
    isAdmin = authenticated;
    if (clearStoredToken) window.GatherApi.clearToken();
    authState.textContent = isAdmin
        ? "Signed in. Select .txt exports, screenshots, or calendar images."
        : "Sign in as an admin to analyze and import files.";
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

function sourceLabel(fileName) {
    return fileName.replace(/\.[^.]+$/, "").trim().slice(0, 80) || "Uploaded file";
}

function readImageAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
            const dataUrl = reader.result;
            if (typeof dataUrl !== "string" || !dataUrl.includes(",")) {
                reject(new Error(`Could not read ${file.name} as an image.`));
                return;
            }
            resolve(dataUrl.slice(dataUrl.indexOf(",") + 1));
        });
        reader.addEventListener("error", () => reject(new Error(`Could not read ${file.name}.`)));
        reader.readAsDataURL(file);
    });
}

async function prepareFiles(files) {
    if (files.length > 10) throw new Error("Select no more than 10 files at a time.");
    const chats = [];
    const images = [];
    let chatBytes = 0;
    let imageBytes = 0;

    for (const file of files) {
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        if (extension === ".txt") {
            chatBytes += file.size;
            if (chatBytes > MAX_CHAT_BYTES) {
                throw new Error("Chat exports must total no more than 750 KB per analysis.");
            }
            const text = await file.text();
            if (!text.trim()) throw new Error(`${file.name} is empty.`);
            chats.push({ name: sourceLabel(file.name), text });
            continue;
        }

        const mediaType = imageTypes.get(extension) || file.type;
        if (!imageTypes.has(extension) && !Array.from(imageTypes.values()).includes(mediaType)) {
            throw new Error(`${file.name} is not a supported image. Use JPG, PNG, GIF, or WebP.`);
        }
        if (!Array.from(imageTypes.values()).includes(mediaType)) {
            throw new Error(`${file.name} has an unsupported image format.`);
        }
        if (file.size > MAX_IMAGE_BYTES) {
            throw new Error(`${file.name} is larger than 4 MB.`);
        }
        imageBytes += file.size;
        if (imageBytes > MAX_TOTAL_IMAGE_BYTES) {
            throw new Error("Images must total no more than 8 MB per analysis.");
        }
        images.push({
            name: sourceLabel(file.name),
            mediaType,
            data: await readImageAsBase64(file)
        });
    }

    return { chats, images };
}

function createField(labelText, type, value, className) {
    const label = document.createElement("label");
    label.textContent = labelText;
    const input = document.createElement("input");
    input.type = type;
    input.value = value;
    input.className = className;
    if (type === "text") input.maxLength = 120;
    label.append(input);
    return label;
}

function createTextarea(labelText, value, className) {
    const label = document.createElement("label");
    label.textContent = labelText;
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.maxLength = 20480;
    textarea.className = className;
    label.append(textarea);
    return label;
}

function renderPreview(events) {
    analysisResults.replaceChildren();
    events.forEach((event, index) => {
        const row = document.createElement("article");
        row.className = "analysis-row";
        const include = document.createElement("input");
        include.type = "checkbox";
        include.checked = true;
        include.setAttribute("aria-label", `Include suggested plan ${index + 1}`);

        const content = document.createElement("div");
        content.className = "analysis-row-content";
        const heading = document.createElement("div");
        heading.className = "analysis-row-heading";
        const source = document.createElement("span");
        source.className = "analysis-source";
        source.textContent = event.source;
        const confidence = document.createElement("span");
        confidence.className = "analysis-confidence";
        confidence.dataset.confidence = event.confidence;
        confidence.textContent = `${event.confidence} confidence`;
        heading.append(source, confidence);

        const fields = document.createElement("div");
        fields.className = "analysis-fields";
        fields.append(
            createField("Plan", "text", event.title, "analysis-title"),
            createField("Date", "date", event.date, "analysis-date"),
            createField("Host", "text", event.host || "", "analysis-host"),
            createField("Time", "text", event.time || "", "analysis-time"),
            createTextarea("Event links (one per line)", Array.isArray(event.links) ? event.links.join("\n") : "", "analysis-links")
        );
        const evidence = document.createElement("p");
        evidence.className = "analysis-evidence";
        evidence.textContent = `Evidence: “${event.evidence}”`;
        content.append(heading, fields, evidence);
        row.append(include, content);
        analysisResults.append(row);
    });
    analysisPreview.hidden = events.length === 0;
}

async function analyzeFiles(files) {
    const { chats, images } = await prepareFiles(files);
    if (!chats.length && !images.length) {
        throw new Error("Select at least one .txt chat export or supported image.");
    }
    const now = new Date();
    const referenceDate = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0")
    ].join("-");
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const response = await window.GatherApi.fetch("/api/admin/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chats, images, referenceDate, timeZone, consent: analysisConsent.checked })
    });
    const payload = await response.json();
    if (response.status === 401) {
        setAdminAccess(false);
        throw new Error("Your admin session expired. Sign in again to analyze files.");
    }
    if (!response.ok) throw new Error(payload.error || "Could not analyze these files.");
    if (!Array.isArray(payload.events)) {
        throw new Error("The server returned invalid analysis results.");
    }
    return payload.events;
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
        showStatus("Signed in. AI analysis will send selected files to Google Gemini.", "success");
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
        analysisPreview.hidden = true;
        showStatus("Signed out.", "success");
    } catch (error) {
        console.error("Could not sign out of chat uploads.", error);
        showStatus(error.message || "Could not sign out.", "error");
    }
});

uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const files = [...Array.from(chatFileInput.files || []), ...Array.from(imageFileInput.files || [])];
    if (!files.length || !analysisConsent.checked) {
        showStatus("Choose text exports or images and confirm that they may be sent to Google Gemini for analysis.", "error");
        return;
    }

    analyzeButton.disabled = true;
    analysisPreview.hidden = true;
    showStatus("Sending selected files to Google Gemini for date analysis…");
    try {
        const events = await analyzeFiles(files);
        if (!events.length) {
            showStatus("No clear event dates were found. Try a clearer screenshot or a chat export with explicit dates.", "error");
            return;
        }
        renderPreview(events);
        showStatus(`Found ${events.length} possible ${events.length === 1 ? "plan" : "plans"}. Review the dates and evidence before saving.`, "success");
    } catch (error) {
        console.error("Could not analyze selected files.", error);
        showStatus(error.message || "Could not analyze those files.", "error");
    } finally {
        chatFileInput.value = "";
        imageFileInput.value = "";
        updateFileSelectionStatus();
        analysisConsent.checked = false;
        analyzeButton.disabled = false;
    }
});

chatFileInput.addEventListener("change", updateFileSelectionStatus);
imageFileInput.addEventListener("change", updateFileSelectionStatus);

savePlansButton.addEventListener("click", async () => {
    const events = Array.from(analysisResults.querySelectorAll(".analysis-row"))
        .filter((row) => row.querySelector('input[type="checkbox"]').checked)
        .map((row) => ({
            title: row.querySelector(".analysis-title").value.trim(),
            date: row.querySelector(".analysis-date").value,
            source: row.querySelector(".analysis-source").textContent,
            host: row.querySelector(".analysis-host").value.trim(),
            time: row.querySelector(".analysis-time").value.trim(),
            links: row.querySelector(".analysis-links").value.split(/\r?\n/).map((link) => link.trim()).filter(Boolean)
        }));
    if (!events.length) {
        showStatus("Select at least one suggested plan to add.", "error");
        return;
    }
    if (events.some((item) => !item.title || !item.date || !item.source)) {
        showStatus("Each selected plan needs a title and date.", "error");
        return;
    }

    savePlansButton.disabled = true;
    showStatus("Saving selected plans to your shared calendar…");
    try {
        const response = await window.GatherApi.fetch("/api/admin/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ events })
        });
        const payload = await response.json();
        if (response.status === 401) {
            setAdminAccess(false);
            throw new Error("Your admin session expired. Sign in again to save plans.");
        }
        if (!response.ok) throw new Error(payload.error || "Could not save plans to the calendar.");
        if (typeof payload.importedCount !== "number") {
            throw new Error("The server returned invalid import results.");
        }
        const duplicateCount = events.length - payload.importedCount;
        showStatus(payload.importedCount
            ? `Added ${payload.importedCount} ${payload.importedCount === 1 ? "plan" : "plans"}${duplicateCount ? `; ${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"} skipped` : ""}.`
            : "Those plans are already in the calendar.", "success");
        analysisPreview.hidden = true;
        analysisResults.replaceChildren();
    } catch (error) {
        console.error("Could not save AI-suggested plans.", error);
        showStatus(error.message || "Could not save plans to the calendar.", "error");
    } finally {
        savePlansButton.disabled = false;
    }
});

discardAnalysisButton.addEventListener("click", () => {
    analysisPreview.hidden = true;
    analysisResults.replaceChildren();
    showStatus("Suggestions discarded.");
});

void checkAdminAccess();
