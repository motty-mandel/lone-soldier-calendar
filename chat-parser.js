(function registerGatherChatParser(root, factory) {
    const parser = factory();
    if (typeof module === "object" && module.exports) {
        module.exports = parser;
    } else {
        root.GatherChatParser = parser;
    }
}(globalThis, function createGatherChatParser() {
    const EVENT_HINTS = /\b(meet(?:ing)?|appointment|party|birthday|wedding|dinner|lunch|brunch|coffee|concert|show|game|match|practice|class|exam|trip|flight|travel|holiday|celebrat(?:e|ion)|bbq|barbecue|event|doctor|dentist|call|visit|hang ?out|movie|rehearsal|deadline|due|pickup|pick up|drop off|church|service|graduation|conference|workshop|reservation|booked|let'?s|see you|remind(?:er)?|tomorrow|today|tonight)\b/i;
    const MONTH_PATTERN = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)";
    const MONTH_INDEX = {
        jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
        may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8,
        september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
    };

    function dateOnly(date) {
        return new Date(date.getFullYear(), date.getMonth(), date.getDate());
    }

    function dateKey(date) {
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${date.getFullYear()}-${month}-${day}`;
    }

    function createId() {
        if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
            return crypto.randomUUID();
        }
        return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    }

    function inferDateOrder(text) {
        const numbers = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/g;
        let match;
        while ((match = numbers.exec(text)) !== null) {
            const first = Number(match[1]);
            const second = Number(match[2]);
            if (first > 12 && second <= 12) return "day-first";
            if (second > 12 && first <= 12) return "month-first";
        }
        const parts = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "numeric", day: "numeric" })
            .formatToParts(new Date(2006, 10, 22))
            .map((part) => part.type);
        return parts.indexOf("month") < parts.indexOf("day") ? "month-first" : "day-first";
    }

    function extractDates(text, chatDate, dateOrder, fallbackDate) {
        const dates = [];
        const baseYear = chatDate ? chatDate.getFullYear() : fallbackDate.getFullYear();
        const reference = chatDate || fallbackDate;
        const normalized = text.replace(/[\u200e\u200f\ufeff]/g, "");
        const addDate = (year, month, day, match) => {
            const date = new Date(year, month, day);
            if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return;
            const key = dateKey(date);
            if (!dates.some((entry) => entry.date === key)) dates.push({ date: key, index: match.index });
        };

        const monthFirst = new RegExp(`\\b${MONTH_PATTERN}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "gi");
        let match;
        while ((match = monthFirst.exec(normalized)) !== null) {
            const month = MONTH_INDEX[match[1].toLowerCase()];
            const day = Number(match[2]);
            let year = match[3] ? Number(match[3]) : baseYear;
            if (!match[3] && new Date(year, month, day) < dateOnly(reference)) year += 1;
            addDate(year, month, day, match);
        }

        const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_PATTERN}\\.?\\s*(\\d{4})?\\b`, "gi");
        while ((match = dayFirst.exec(normalized)) !== null) {
            const day = Number(match[1]);
            const month = MONTH_INDEX[match[2].toLowerCase()];
            let year = match[3] ? Number(match[3]) : baseYear;
            if (!match[3] && new Date(year, month, day) < dateOnly(reference)) year += 1;
            addDate(year, month, day, match);
        }

        const yearFirst = /\b(\d{4})[./-](\d{1,2})[./-](\d{1,2})\b/g;
        while ((match = yearFirst.exec(normalized)) !== null) {
            addDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]), match);
        }

        const numeric = /\b(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?\b/g;
        while ((match = numeric.exec(normalized)) !== null) {
            const first = Number(match[1]);
            const second = Number(match[2]);
            let day;
            let month;
            if (first > 12) {
                day = first;
                month = second - 1;
            } else if (second > 12) {
                day = second;
                month = first - 1;
            } else if (dateOrder === "day-first") {
                day = first;
                month = second - 1;
            } else {
                day = second;
                month = first - 1;
            }
            let year = match[3] ? Number(match[3]) : baseYear;
            if (year < 100) year += 2000;
            if (!match[3] && new Date(year, month, day) < dateOnly(reference)) year += 1;
            addDate(year, month, day, match);
        }

        const relativeDates = [
            { regex: /\btoday\b/ig, offset: 0 },
            { regex: /\btomorrow\b/ig, offset: 1 }
        ];
        relativeDates.forEach(({ regex, offset }) => {
            while ((match = regex.exec(normalized)) !== null) {
                const date = new Date(reference);
                date.setDate(date.getDate() + offset);
                dates.push({ date: dateKey(date), index: match.index });
            }
        });

        const weekdays = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
        const weekdayRegex = /\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/ig;
        while ((match = weekdayRegex.exec(normalized)) !== null) {
            const wanted = weekdays[match[2].toLowerCase()];
            let offset = (wanted - reference.getDay() + 7) % 7;
            if (offset === 0 || match[1]) offset += 7;
            const date = new Date(reference);
            date.setDate(date.getDate() + offset);
            dates.push({ date: dateKey(date), index: match.index });
        }
        return dates.sort((a, b) => a.index - b.index);
    }

    function titleForMessage(message) {
        let title = message
            .replace(/[\u200e\u200f\ufeff]/g, "")
            .replace(/https?:\/\/[^\s<>"']+/gi, "")
            .replace(/\b(?:at\s+)?(?:0?[1-9]|1[0-2])(?::[0-5]\d)?\s*[ap]\.?m\.?\b/ig, "")
            .replace(/\b(?:at\s+)?(?:[01]?\d|2[0-3]):[0-5]\d\b/ig, "")
            .replace(/\b(?:hosted by|host\s*:)\s*[^,.;!?]+/ig, "")
            .replace(/\b(today|tomorrow|next\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/ig, "")
            .replace(new RegExp("\\b(?:on|for)\\s+" + MONTH_PATTERN + "\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?", "ig"), "")
            .replace(new RegExp(MONTH_PATTERN + "\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?", "ig"), "")
            .replace(/\b(?:on|for)\s+\d{1,2}(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?(\s+\d{4})?/ig, "")
            .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?(\s+\d{4})?/ig, "")
            .replace(/\b(?:on|for)\s+\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/ig, "")
            .replace(/\b(?:on|for)\s+\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/ig, "")
            .replace(/\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/g, "")
            .replace(/\b\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/g, "")
            .replace(/\s+[.,;!?]+/g, " ")
            .replace(/\b(today|tomorrow)\b/ig, "")
            .replace(/\s+/g, " ")
            .replace(/^[\s,.:;!?—–-]+|[\s,.:;!?—–-]+$/g, "")
            .trim();
        if (!title) title = message.trim();
        if (title.length > 110) title = `${title.slice(0, 107).trimEnd()}…`;
        return title;
    }

    function extractTime(text) {
        const twelveHour = /\b(?:at\s+)?(0?[1-9]|1[0-2])(?::([0-5]\d))?\s*([ap])\.?m\.?\b/i.exec(text);
        if (twelveHour) {
            return `${Number(twelveHour[1])}:${twelveHour[2] || "00"} ${twelveHour[3].toUpperCase()}M`;
        }
        const twentyFourHour = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/.exec(text);
        if (!twentyFourHour) return "";
        return `${String(Number(twentyFourHour[1])).padStart(2, "0")}:${twentyFourHour[2]}`;
    }

    function extractHost(text) {
        const match = /\bhosted by\s+([^,.;!?]+)|\bhost\s*:\s*([^,.;!?]+)/i.exec(text);
        const host = match && (match[1] || match[2]);
        return host ? host.replace(/\s+at\s+(?=\d)/i, "").trim().slice(0, 80) : "";
    }

    function extractLinks(text) {
        const candidates = text.match(/https?:\/\/[^\s<>"']+/gi) || [];
        return Array.from(new Set(candidates.map((value) => value.replace(/[),.!?;:\]}]+$/g, ""))))
            .filter((value) => {
                try {
                    const url = new URL(value);
                    return (url.protocol === "http:" || url.protocol === "https:") &&
                        !url.username && !url.password;
                } catch (error) {
                    return false;
                }
            })
            .slice(0, 10);
    }

    function parseChatTimestamp(line, dateOrder) {
        const normalized = line.replace(/^[\s\u200e\u200f\ufeff]+/, "");
        const yearFirst = /^(?:\[)?(\d{4})[./-](\d{1,2})[./-](\d{1,2}),?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?(?:\])?\s*(?:-|–|—|[^:]+:)/i.exec(normalized);
        if (yearFirst) {
            const year = Number(yearFirst[1]);
            const month = Number(yearFirst[2]) - 1;
            const day = Number(yearFirst[3]);
            const date = new Date(year, month, day);
            return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
        }
        const match = /^(?:\[)?(\d{1,2})[./-](\d{1,2})[./-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([AP]M))?(?:\])?\s*(?:-|–|—|[^:]+:)/i.exec(normalized);
        if (!match) return null;
        const first = Number(match[1]);
        const second = Number(match[2]);
        let day;
        let month;
        if (first > 12) {
            day = first;
            month = second - 1;
        } else if (second > 12) {
            day = second;
            month = first - 1;
        } else if (dateOrder === "day-first") {
            day = first;
            month = second - 1;
        } else {
            day = second;
            month = first - 1;
        }
        let year = Number(match[3]);
        if (year < 100) year += year >= 70 ? 1900 : 2000;
        const date = new Date(year, month, day);
        return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
    }

    function parseChatText(text, source, options = {}) {
        const normalizedText = text.replace(/[\u200e\u200f\ufeff]/g, "");
        const dateOrder = options.dateOrder || inferDateOrder(normalizedText);
        const referenceDate = dateOnly(options.referenceDate || new Date());
        const createEventId = typeof options.idFactory === "function" ? options.idFactory : createId;
        const lines = normalizedText.split(/\r?\n/);
        const parsed = [];
        let current = null;
        const processMessage = (message) => {
            const dates = extractDates(message.text, message.chatDate, dateOrder, referenceDate);
            if (!dates.length || (!EVENT_HINTS.test(message.text) && message.text.length < 24)) return;
            const title = titleForMessage(message.text);
            if (!title) return;
            const event = {
                title,
                date: dates[0].date,
                source,
                host: extractHost(message.text),
                time: extractTime(message.text),
                links: extractLinks(message.text)
            };
            event.id = createEventId(event);
            parsed.push(event);
        };

        lines.forEach((line) => {
            const chatDate = parseChatTimestamp(line, dateOrder);
            if (chatDate) {
                if (current) processMessage(current);
                const header = /^(?:\[)?(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}),?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?(?:\])?\s*(?:[-–—]\s*(?:[^:]*:\s*)?|[^:]+:\s*)/i.exec(line);
                current = { text: line.slice(header ? header[0].length : 0), chatDate };
            } else if (current && line.trim()) {
                current.text += ` ${line.trim()}`;
            }
        });
        if (current) processMessage(current);
        return parsed;
    }

    function isWhatsAppExport(text) {
        const normalized = text.replace(/[\u200e\u200f\ufeff]/g, "");
        const dateOrder = inferDateOrder(normalized);
        return normalized.split(/\r?\n/).some((line) => parseChatTimestamp(line, dateOrder));
    }

    return { isWhatsAppExport, parseChatText };
}));
