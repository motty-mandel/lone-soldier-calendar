const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createGeminiEventExtractor } = require("../gemini-extractor");

test("sends selected text and images to Gemini and validates structured event suggestions", async () => {
    let requestUrl;
    let requestOptions;
    const extractor = createGeminiEventExtractor({
        apiKey: "test-key",
        model: "gemini-3.8-flash",
        fetchImpl: async (url, options) => {
            requestUrl = url;
            requestOptions = options;
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    candidates: [{
                        content: {
                            parts: [{
                                text: JSON.stringify({
                                    events: [{
                                        title: "Dinner with family",
                                        date: "2027-06-04",
                                        source: "family chat",
                                        host: "Alex",
                                        time: "7:30 PM",
                                        links: ["https://example.com/dinner"],
                                        confidence: "high",
                                        evidence: "Dinner on June 4"
                                    }]
                                })
                            }]
                        }
                    }]
                })
            };
        }
    });

    const events = await extractor.analyze({
        chats: [{ name: "family chat", text: "Dinner on June 4" }],
        images: [{ name: "calendar screenshot", mediaType: "image/png", data: "aW1hZ2U=" }],
        referenceDate: "2026-12-20",
        timeZone: "Europe/Helsinki"
    });

    assert.equal(
        requestUrl,
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent"
    );
    assert.equal(requestOptions.headers["x-goog-api-key"], "test-key");
    const requestBody = JSON.parse(requestOptions.body);
    assert.equal(requestBody.contents[0].parts[1].text, "Image source label: calendar screenshot");
    assert.deepEqual(requestBody.contents[0].parts[2].inlineData, {
        mimeType: "image/png",
        data: "aW1hZ2U="
    });
    assert.match(requestBody.contents[0].parts[0].text, /Dinner on June 4/);
    assert.equal(requestBody.generationConfig.responseMimeType, "application/json");
    assert.equal(requestBody.generationConfig.responseJsonSchema.type, "object");
    assert.deepEqual(events, [{
        title: "Dinner with family",
        date: "2027-06-04",
        source: "family chat",
        host: "Alex",
        time: "7:30 PM",
        links: ["https://example.com/dinner"],
        confidence: "high",
        evidence: "Dinner on June 4"
    }]);
});

test("rejects malformed or unsupported model event suggestions", async () => {
    const extractor = createGeminiEventExtractor({
        apiKey: "test-key",
        fetchImpl: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [{
                    content: {
                        parts: [{
                            text: JSON.stringify({
                                events: [{
                                    title: "Dinner",
                                    date: "2027-02-30",
                                    source: "family chat",
                                    host: "",
                                    time: "",
                                    links: [],
                                    confidence: "high",
                                    evidence: "Dinner"
                                }]
                            })
                        }]
                    }
                }]
            })
        })
    });

    await assert.rejects(extractor.analyze({
        chats: [{ name: "family chat", text: "Dinner" }],
        images: [],
        referenceDate: "2026-12-20",
        timeZone: "UTC"
    }), { statusCode: 502 });
});

test("requires a server-side Gemini API key", async () => {
    const extractor = createGeminiEventExtractor({ apiKey: "", fetchImpl: async () => { throw new Error("should not run"); } });
    await assert.rejects(extractor.analyze({
        chats: [{ name: "family chat", text: "Dinner" }],
        images: [],
        referenceDate: "2026-12-20",
        timeZone: "UTC"
    }), { statusCode: 503 });
});
