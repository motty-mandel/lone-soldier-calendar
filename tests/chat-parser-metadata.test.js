const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseChatText } = require("../chat-parser");

test("extracts explicitly stated event host, time, and web links", () => {
    const [event] = parseChatText(
        "12/20/2026, 10:34 - Alex: Dinner on December 22 at 7:30 PM hosted by Sam. RSVP https://example.com/dinner.",
        "friends",
        { referenceDate: new Date(2026, 11, 20), idFactory: () => "event-1" }
    );

    assert.equal(event.title, "Dinner RSVP");
    assert.equal(event.host, "Sam");
    assert.equal(event.time, "7:30 PM");
    assert.deepEqual(event.links, ["https://example.com/dinner"]);
});
