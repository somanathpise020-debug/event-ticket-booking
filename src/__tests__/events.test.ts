import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../app";
import { database } from "../database";

const previousEnvironment = vi.hoisted(() => {
    const previousDatabasePath = process.env.EVENT_TICKET_DB_PATH;
    const previousJwtSecret = process.env.JWT_SECRET;
    process.env.EVENT_TICKET_DB_PATH = ":memory:";
    process.env.JWT_SECRET = "event-test-secret-with-at-least-32-bytes-long";
    return { previousDatabasePath, previousJwtSecret };
});

const validEvent = {
    eventCode: "EVT-001",
    name: "Test Concert",
    venue: "Test Hall",
    category: "Music",
    dateTime: "2099-01-01T10:00:00.000Z",
    ticketPrice: 0,
    availableSeats: 0
};

let adminToken: string;
let userToken: string;

async function createToken(
    email: string,
    password: string,
    role: "user" | "admin"
): Promise<string> {
    const registration = await request(app)
        .post("/api/auth/register")
        .send({ email, password });
    expect(registration.status).toBe(201);

    if (role === "admin") {
        database.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(email);
    }

    const login = await request(app)
        .post("/api/auth/login")
        .send({ email, password });
    expect(login.status).toBe(200);
    expect(typeof login.body.token).toBe("string");

    return login.body.token;
}

beforeAll(async () => {
    adminToken = await createToken("event-admin@example.test", "EventAdminPass123!", "admin");
    userToken = await createToken("event-user@example.test", "EventUserPass123!", "user");
});

function tableExists(name: string): boolean {
    return database.prepare(`
        SELECT 1
        FROM sqlite_master
        WHERE type = 'table' AND name = ?
    `).get(name) !== undefined;
}

beforeEach(() => {
    if (tableExists("bookings")) {
        database.exec("DELETE FROM bookings");
    }
    database.exec("DELETE FROM events");
});

afterAll(() => {
    database.close();
    if (previousEnvironment.previousDatabasePath === undefined) {
        delete process.env.EVENT_TICKET_DB_PATH;
    } else {
        process.env.EVENT_TICKET_DB_PATH = previousEnvironment.previousDatabasePath;
    }

    if (previousEnvironment.previousJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
    } else {
        process.env.JWT_SECRET = previousEnvironment.previousJwtSecret;
    }
});

function addEvent(
    eventCode: string,
    name: string,
    startsAt: string,
    options: {
        venue?: string;
        category?: string;
        ticketPrice?: number;
        availableSeats?: number;
    } = {}
): number {
    const event = {
        venue: "Test Venue",
        category: "Music",
        ticketPrice: 25,
        availableSeats: 100,
        ...options
    };

    const result = database.prepare(`
        INSERT INTO events (
            event_code,
            name,
            venue,
            category,
            starts_at,
            ticket_price,
            available_seats
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
        eventCode,
        name,
        event.venue,
        event.category,
        startsAt,
        event.ticketPrice,
        event.availableSeats
    );

    return Number(result.lastInsertRowid);
}

function findUserId(email: string): number {
    const user = database.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (user === undefined) {
        throw new Error(`Expected test user ${email} to exist`);
    }
    return Number(user.id);
}

function addBooking(
    userId: number,
    eventId: number,
    quantity: number,
    totalPrice: number,
    bookedAt: string,
    status: string
): number {
    const result = database.prepare(`
        INSERT INTO bookings (user_id, event_id, quantity, total_price, booked_at, status)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, eventId, quantity, totalPrice, bookedAt, status);

    return Number(result.lastInsertRowid);
}

describe("GET /api/events", () => {
    it("returns events stored in SQLite", async () => {
        addEvent("FUTURE-1", "Future Event", "2099-01-01T10:00:00.000Z");

        const response = await request(app).get("/api/events");

        expect(response.status).toBe(200);
        expect(response.body).toEqual([
            {
                id: 1,
                eventCode: "FUTURE-1",
                name: "Future Event",
                venue: "Test Venue",
                category: "Music",
                dateTime: "2099-01-01T10:00:00.000Z",
                ticketPrice: 25,
                availableSeats: 100
            }
        ]);
    });

    it("excludes past events", async () => {
        addEvent("PAST-1", "Past Event", "2000-01-01T10:00:00.000Z");
        addEvent("FUTURE-2", "Future Event", "2099-01-01T10:00:00.000Z");

        const response = await request(app).get("/api/events");

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["FUTURE-2"]);
    });

    it("sorts upcoming events by dateTime in ascending order", async () => {
        addEvent("LATER-1", "Later Event", "2099-01-01T10:00:00.000Z");
        addEvent("NEAREST", "Nearest Event", "2035-01-01T10:00:00.000Z");
        addEvent("LATER-2", "Middle Event", "2040-01-01T10:00:00.000Z");

        const response = await request(app).get("/api/events");

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["NEAREST", "LATER-2", "LATER-1"]);
    });

    it("returns an empty array when there are no upcoming events", async () => {
        addEvent("PAST-2", "Past Event", "2000-01-01T10:00:00.000Z");

        const response = await request(app).get("/api/events");

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
    });
});

describe("GET /api/events/search", () => {
    it("matches event names partially and without case sensitivity", async () => {
        addEvent("NAME-MATCH", "The Jazz Festival", "2099-01-01T10:00:00.000Z");
        addEvent("NAME-OTHER", "Classical Night", "2099-01-02T10:00:00.000Z");

        const response = await request(app)
            .get("/api/events/search")
            .query({ name: "jAzZ" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["NAME-MATCH"]);
    });

    it("matches venues partially and without case sensitivity", async () => {
        addEvent("VENUE-MATCH", "Concert", "2099-01-01T10:00:00.000Z", {
            venue: "North Harbor Hall"
        });
        addEvent("VENUE-OTHER", "Concert", "2099-01-02T10:00:00.000Z", {
            venue: "South Arena"
        });

        const response = await request(app)
            .get("/api/events/search")
            .query({ venue: "hArBoR" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["VENUE-MATCH"]);
    });

    it("matches categories without case sensitivity", async () => {
        addEvent("CATEGORY-MATCH", "Concert", "2099-01-01T10:00:00.000Z", {
            category: "Music"
        });
        addEvent("CATEGORY-OTHER", "Play", "2099-01-02T10:00:00.000Z", {
            category: "Musical Theatre"
        });

        const response = await request(app)
            .get("/api/events/search")
            .query({ category: "mUsIc" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["CATEGORY-MATCH"]);
    });

    it("matches Unicode names, venues, and categories without case sensitivity", async () => {
        addEvent("UNICODE-MATCH", "ΣΥΝΑΥΛΙΑ", "2099-01-01T10:00:00.000Z", {
            venue: "ΑΘΗΝΑ",
            category: "ΜΟΥΣΙΚΗ"
        });

        const [nameResponse, venueResponse, categoryResponse] = await Promise.all([
            request(app).get("/api/events/search").query({ name: "συναυλια" }),
            request(app).get("/api/events/search").query({ venue: "αθηνα" }),
            request(app).get("/api/events/search").query({ category: "μουσικη" })
        ]);

        expect(nameResponse.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["UNICODE-MATCH"]);
        expect(venueResponse.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["UNICODE-MATCH"]);
        expect(categoryResponse.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["UNICODE-MATCH"]);
    });

    it("filters by calendar date and sorts matching events by time", async () => {
        addEvent("DATE-LATE", "Evening Event", "2035-06-15T20:00:00.000Z");
        addEvent("DATE-EARLY", "Morning Event", "2035-06-15T09:00:00.000Z");
        addEvent("DATE-OTHER", "Other Day", "2035-06-16T09:00:00.000Z");

        const response = await request(app)
            .get("/api/events/search")
            .query({ date: "2035-06-15" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["DATE-EARLY", "DATE-LATE"]);
    });

    it("filters by the inclusive minimum ticket price", async () => {
        addEvent("MIN-LOW", "Low Price", "2099-01-01T10:00:00.000Z", { ticketPrice: 10 });
        addEvent("MIN-BOUND", "At Minimum", "2099-01-02T10:00:00.000Z", { ticketPrice: 25 });
        addEvent("MIN-HIGH", "Above Minimum", "2099-01-03T10:00:00.000Z", { ticketPrice: 40 });

        const response = await request(app)
            .get("/api/events/search")
            .query({ minPrice: "25" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["MIN-BOUND", "MIN-HIGH"]);
    });

    it("filters by the inclusive maximum ticket price", async () => {
        addEvent("MAX-LOW", "Below Maximum", "2099-01-01T10:00:00.000Z", { ticketPrice: 10 });
        addEvent("MAX-BOUND", "At Maximum", "2099-01-02T10:00:00.000Z", { ticketPrice: 25 });
        addEvent("MAX-HIGH", "High Price", "2099-01-03T10:00:00.000Z", { ticketPrice: 40 });

        const response = await request(app)
            .get("/api/events/search")
            .query({ maxPrice: "25" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["MAX-LOW", "MAX-BOUND"]);
    });

    it("combines all supplied filters with AND logic", async () => {
        addEvent("COMBINED-MATCH", "Jazz Gala", "2040-05-20T20:00:00.000Z", {
            venue: "North Hall",
            category: "Music",
            ticketPrice: 30
        });
        addEvent("COMBINED-NAME", "Rock Gala", "2040-05-20T20:00:00.000Z", {
            venue: "North Hall",
            category: "Music",
            ticketPrice: 30
        });
        addEvent("COMBINED-VENUE", "Jazz Gala", "2040-05-20T20:00:00.000Z", {
            venue: "South Hall",
            category: "Music",
            ticketPrice: 30
        });
        addEvent("COMBINED-CATEGORY", "Jazz Gala", "2040-05-20T20:00:00.000Z", {
            venue: "North Hall",
            category: "Theatre",
            ticketPrice: 30
        });
        addEvent("COMBINED-DATE", "Jazz Gala", "2040-05-21T20:00:00.000Z", {
            venue: "North Hall",
            category: "Music",
            ticketPrice: 30
        });
        addEvent("COMBINED-PRICE", "Jazz Gala", "2040-05-20T20:00:00.000Z", {
            venue: "North Hall",
            category: "Music",
            ticketPrice: 50
        });

        const response = await request(app)
            .get("/api/events/search")
            .query({
                name: "jazz",
                venue: "north",
                category: "mUsIc",
                date: "2040-05-20",
                minPrice: "20",
                maxPrice: "40"
            });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["COMBINED-MATCH"]);
    });

    it("excludes past events from search results", async () => {
        addEvent("SEARCH-PAST", "Jazz Night", "2000-01-01T10:00:00.000Z");
        addEvent("SEARCH-FUTURE", "Jazz Night", "2099-01-01T10:00:00.000Z");

        const response = await request(app)
            .get("/api/events/search")
            .query({ name: "jazz" });

        expect(response.status).toBe(200);
        expect(response.body.map((event: { eventCode: string }) => event.eventCode))
            .toEqual(["SEARCH-FUTURE"]);
    });

    it("returns an empty array when there are no matching events", async () => {
        const response = await request(app)
            .get("/api/events/search")
            .query({ name: "no-such-event" });

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
    });

    it("rejects invalid calendar dates", async () => {
        for (const date of ["not-a-date", "2035-02-30"]) {
            const response = await request(app)
                .get("/api/events/search")
                .query({ date });

            expect(response.status).toBe(400);
        }
    });

    it("rejects invalid price filters", async () => {
        const invalidFilters = [
            { minPrice: "not-a-number" },
            { maxPrice: "not-a-number" },
            { minPrice: "-1" },
            { maxPrice: "-1" },
            { minPrice: "40", maxPrice: "20" },
            { minPrice: "" }
        ];

        for (const filters of invalidFilters) {
            const response = await request(app)
                .get("/api/events/search")
                .query(filters);

            expect(response.status).toBe(400);
        }
    });
});

describe("POST /api/events", () => {
    it("allows an Admin to create and persist an event", async () => {
        const response = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${adminToken}`)
            .send(validEvent);

        expect(response.status).toBe(201);
        expect(response.body).toEqual({ id: 1, ...validEvent });

        const storedEvent = database.prepare(`
            SELECT name, venue, category, starts_at, ticket_price, available_seats
            FROM events
            WHERE event_code = ?
        `).get(validEvent.eventCode);

        expect(storedEvent).toEqual({
            name: validEvent.name,
            venue: validEvent.venue,
            category: validEvent.category,
            starts_at: validEvent.dateTime,
            ticket_price: validEvent.ticketPrice,
            available_seats: validEvent.availableSeats
        });
    });
});

describe("PUT /api/events/:id", () => {
        it("allows an Admin to update every event field", async () => {
            const eventId = addEvent("UPDATE-ORIGINAL", "Original Event", "2035-01-01T10:00:00.000Z");
            const updatedEvent = {
                eventCode: "UPDATE-NEW",
                name: "Updated Event",
                venue: "Updated Venue",
                category: "Theatre",
                dateTime: "2040-05-20T20:00:00.000Z",
                ticketPrice: 45.5,
                availableSeats: 250
            };

            const response = await request(app)
                .put(`/api/events/${eventId}`)
                .set("Authorization", `Bearer ${adminToken}`)
                .send(updatedEvent);

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ id: eventId, ...updatedEvent });

            const storedEvent = database.prepare(`
                SELECT event_code, name, venue, category, starts_at, ticket_price, available_seats
                FROM events
                WHERE id = ?
            `).get(eventId);
            expect(storedEvent).toEqual({
                event_code: updatedEvent.eventCode,
                name: updatedEvent.name,
                venue: updatedEvent.venue,
                category: updatedEvent.category,
                starts_at: updatedEvent.dateTime,
                ticket_price: updatedEvent.ticketPrice,
                available_seats: updatedEvent.availableSeats
            });
        });

        it("supports partial updates and allows keeping the current eventCode", async () => {
            const eventId = addEvent("PARTIAL-UPDATE", "Original Event", "2035-01-01T10:00:00.000Z", {
                venue: "Original Venue",
                category: "Music",
                ticketPrice: 30,
                availableSeats: 80
            });

            const response = await request(app)
                .put(`/api/events/${eventId}`)
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ eventCode: "PARTIAL-UPDATE", name: "Renamed Event" });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({
                id: eventId,
                eventCode: "PARTIAL-UPDATE",
                name: "Renamed Event",
                venue: "Original Venue",
                category: "Music",
                dateTime: "2035-01-01T10:00:00.000Z",
                ticketPrice: 30,
                availableSeats: 80
            });
        });

        it("rejects unauthenticated updates with 401", async () => {
            const eventId = addEvent("UNAUTH-UPDATE", "Event", "2035-01-01T10:00:00.000Z");

            const response = await request(app)
                .put(`/api/events/${eventId}`)
                .send({ name: "Updated Event" });

            expect(response.status).toBe(401);
        });

        it("rejects authenticated User updates with 403", async () => {
            const eventId = addEvent("USER-UPDATE", "Event", "2035-01-01T10:00:00.000Z");

            const response = await request(app)
                .put(`/api/events/${eventId}`)
                .set("Authorization", `Bearer ${userToken}`)
                .send({ name: "Updated Event" });

            expect(response.status).toBe(403);
        });

        it("returns 409 when an eventCode belongs to another event", async () => {
            const firstId = addEvent("CODE-FIRST", "First Event", "2035-01-01T10:00:00.000Z");
            addEvent("CODE-SECOND", "Second Event", "2035-01-02T10:00:00.000Z");

            const response = await request(app)
                .put(`/api/events/${firstId}`)
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ eventCode: "CODE-SECOND" });

            expect(response.status).toBe(409);
            expect(database.prepare("SELECT event_code FROM events WHERE id = ?").get(firstId))
                .toEqual({ event_code: "CODE-FIRST" });
        });

        it("returns 400 for invalid supplied fields without changing the event", async () => {
            const eventId = addEvent("INVALID-UPDATE", "Original Event", "2035-01-01T10:00:00.000Z", {
                venue: "Original Venue",
                category: "Music",
                ticketPrice: 30,
                availableSeats: 80
            });
            const originalEvent = database.prepare(`
                SELECT event_code, name, venue, category, starts_at, ticket_price, available_seats
                FROM events
                WHERE id = ?
            `).get(eventId);
            const invalidUpdates: Array<Record<string, unknown>> = [
                { eventCode: "" },
                { name: "" },
                { venue: " " },
                { category: "" },
                { dateTime: "not-a-date" },
                { ticketPrice: -1 },
                { ticketPrice: "30" },
                { availableSeats: -1 },
                { availableSeats: 1.5 },
                { availableSeats: Number.MAX_SAFE_INTEGER + 1 }
            ];

            for (const update of invalidUpdates) {
                const response = await request(app)
                    .put(`/api/events/${eventId}`)
                    .set("Authorization", `Bearer ${adminToken}`)
                    .send(update);

                expect(response.status).toBe(400);
                expect(database.prepare(`
                    SELECT event_code, name, venue, category, starts_at, ticket_price, available_seats
                    FROM events
                    WHERE id = ?
                `).get(eventId)).toEqual(originalEvent);
            }

            const infiniteSeatsResponse = await request(app)
                .put(`/api/events/${eventId}`)
                .set("Authorization", `Bearer ${adminToken}`)
                .set("Content-Type", "application/json")
                .send('{"availableSeats":1e999}');

            expect(infiniteSeatsResponse.status).toBe(400);
            expect(database.prepare(`
                SELECT event_code, name, venue, category, starts_at, ticket_price, available_seats
                FROM events
                WHERE id = ?
            `).get(eventId)).toEqual(originalEvent);
        });

        it("returns 404 when the event does not exist", async () => {
            const response = await request(app)
                .put("/api/events/999999")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ name: "Missing Event" });

            expect(response.status).toBe(404);
            expect(response.body).toEqual({ error: "Event not found" });
        });
    });

describe("POST /api/events authorization and validation", () => {
    it("rejects unauthenticated requests with 401", async () => {
        const response = await request(app)
            .post("/api/events")
            .send(validEvent);

        expect(response.status).toBe(401);
    });

    it("rejects authenticated User requests with 403", async () => {
        const response = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${userToken}`)
            .send(validEvent);

        expect(response.status).toBe(403);
    });

    it("rejects each missing required field", async () => {
        const requiredFields = [
            "eventCode",
            "name",
            "venue",
            "category",
            "dateTime",
            "ticketPrice",
            "availableSeats"
        ];

        for (const field of requiredFields) {
            const body: Record<string, unknown> = { ...validEvent };
            delete body[field];

            const response = await request(app)
                .post("/api/events")
                .set("Authorization", `Bearer ${adminToken}`)
                .send(body);

            expect(response.status).toBe(400);
        }
    });

    it("rejects invalid ticket prices", async () => {
        for (const ticketPrice of [-1, "25", null]) {
            const response = await request(app)
                .post("/api/events")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ ...validEvent, eventCode: `PRICE-${String(ticketPrice)}`, ticketPrice });

            expect(response.status).toBe(400);
        }
    });

    it("rejects negative or non-integer seat counts", async () => {
        for (const availableSeats of [-1, 1.5, "10", null, Number.MAX_SAFE_INTEGER + 1]) {
            const response = await request(app)
                .post("/api/events")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({
                    ...validEvent,
                    eventCode: `SEATS-${String(availableSeats)}`,
                    availableSeats
                });

            expect(response.status).toBe(400);
        }
    });

    it("rejects infinite availableSeats", async () => {
        const response = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${adminToken}`)
            .set("Content-Type", "application/json")
            .send('{"eventCode":"SEATS-INFINITY","name":"Infinite Seats","venue":"Test Hall","category":"Music","dateTime":"2099-01-01T10:00:00.000Z","ticketPrice":0,"availableSeats":1e999}');

        expect(response.status).toBe(400);
        expect(database.prepare("SELECT id FROM events WHERE event_code = ?")
            .get("SEATS-INFINITY")).toBeUndefined();
    });

    it("rejects invalid date-time values", async () => {
        const response = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ ...validEvent, dateTime: "not-a-date" });

        expect(response.status).toBe(400);
    });

    it("rejects duplicate event codes with 409", async () => {
        const firstResponse = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${adminToken}`)
            .send(validEvent);
        const secondResponse = await request(app)
            .post("/api/events")
            .set("Authorization", `Bearer ${adminToken}`)
            .send(validEvent);

        expect(firstResponse.status).toBe(201);
        expect(secondResponse.status).toBe(409);
    });
});

describe("DELETE /api/events/:id", () => {
    it("allows an Admin to delete an event and removes it from upcoming events", async () => {
        const eventId = addEvent("DELETE-EVENT", "Event to Delete", "2099-01-01T10:00:00.000Z");

        const deleteResponse = await request(app)
            .delete(`/api/events/${eventId}`)
            .set("Authorization", `Bearer ${adminToken}`);

        expect(deleteResponse.status).toBe(200);
        expect(deleteResponse.body).toEqual({ message: "Event deleted successfully" });
        expect(database.prepare("SELECT id FROM events WHERE id = ?").get(eventId)).toBeUndefined();

        const listResponse = await request(app).get("/api/events");
        expect(listResponse.status).toBe(200);
        expect(listResponse.body).toEqual([]);
    });

    it("rejects requests without a token with 401", async () => {
        const eventId = addEvent("DELETE-UNAUTH", "Protected Event", "2099-01-01T10:00:00.000Z");

        const response = await request(app).delete(`/api/events/${eventId}`);

        expect(response.status).toBe(401);
        expect(database.prepare("SELECT id FROM events WHERE id = ?").get(eventId)).toBeDefined();
    });

    it("rejects User requests with 403", async () => {
        const eventId = addEvent("DELETE-USER", "Protected Event", "2099-01-01T10:00:00.000Z");

        const response = await request(app)
            .delete(`/api/events/${eventId}`)
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(403);
        expect(database.prepare("SELECT id FROM events WHERE id = ?").get(eventId)).toBeDefined();
    });

    it("returns JSON 404 when the event does not exist", async () => {
        const response = await request(app)
            .delete("/api/events/999999")
            .set("Authorization", `Bearer ${adminToken}`);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Event not found" });
    });

    it("preserves booking history and the event when a foreign key prevents deletion", async () => {
        database.exec("PRAGMA foreign_keys = ON");
        database.exec(`
            CREATE TABLE booking_history_test (
                id INTEGER PRIMARY KEY,
                event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE RESTRICT
            )
        `);

        try {
            const eventId = addEvent("DELETE-BOOKED", "Booked Event", "2099-01-01T10:00:00.000Z");
            database.prepare("INSERT INTO booking_history_test (event_id) VALUES (?)").run(eventId);

            const response = await request(app)
                .delete(`/api/events/${eventId}`)
                .set("Authorization", `Bearer ${adminToken}`);

            expect(response.status).toBe(409);
            expect(response.body).toEqual({ error: "Event has booking history and cannot be deleted" });
            expect(database.prepare("SELECT id FROM events WHERE id = ?").get(eventId)).toBeDefined();
            expect(database.prepare("SELECT event_id FROM booking_history_test WHERE event_id = ?").get(eventId))
                .toEqual({ event_id: eventId });
        } finally {
            database.exec("DROP TABLE booking_history_test");
        }
    });
});

describe("POST /api/events/:id/add-seats", () => {
    it("allows an Admin to add seats and persists the updated event", async () => {
        const eventId = addEvent("ADD-SEATS", "Event with More Seats", "2099-01-01T10:00:00.000Z", {
            availableSeats: 12
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/add-seats`)
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ quantity: 5 });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            id: eventId,
            eventCode: "ADD-SEATS",
            name: "Event with More Seats",
            venue: "Test Venue",
            category: "Music",
            dateTime: "2099-01-01T10:00:00.000Z",
            ticketPrice: 25,
            availableSeats: 17
        });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 17 });
    });

    it("rejects requests without a token with 401", async () => {
        const eventId = addEvent("ADD-SEATS-UNAUTH", "Protected Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 9
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/add-seats`)
            .send({ quantity: 2 });

        expect(response.status).toBe(401);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 9 });
    });

    it("rejects User requests with 403", async () => {
        const eventId = addEvent("ADD-SEATS-USER", "Protected Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 9
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/add-seats`)
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 2 });

        expect(response.status).toBe(403);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 9 });
    });

    it("rejects missing and invalid quantities without changing the seat count", async () => {
        const eventId = addEvent("ADD-SEATS-INVALID", "Event with Fixed Seats", "2099-01-01T10:00:00.000Z", {
            availableSeats: 9
        });
        const invalidBodies = [
            {},
            { quantity: 0 },
            { quantity: -1 },
            { quantity: 1.5 },
            { quantity: "2" },
            { quantity: null }
        ];

        for (const body of invalidBodies) {
            const response = await request(app)
                .post(`/api/events/${eventId}/add-seats`)
                .set("Authorization", `Bearer ${adminToken}`)
                .send(body);

            expect(response.status).toBe(400);
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 9 });
        }
    });

    it("returns JSON 404 when the event does not exist", async () => {
        const response = await request(app)
            .post("/api/events/999999/add-seats")
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ quantity: 3 });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Event not found" });
    });
});

describe("POST /api/events/:id/book", () => {
    it("creates a confirmed booking and atomically decreases available seats", async () => {
        const eventId = addEvent("BOOK-EVENT", "Bookable Event", "2099-01-01T10:00:00.000Z", {
            ticketPrice: 25.5,
            availableSeats: 10
        });
        const user = database.prepare("SELECT id FROM users WHERE email = ?")
            .get("event-user@example.test");
        if (user === undefined) {
            throw new Error("Expected the registered test user to exist");
        }

        const response = await request(app)
            .post(`/api/events/${eventId}/book`)
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 3 });

        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
            userId: Number(user.id),
            eventId,
            quantity: 3,
            totalPrice: 76.5,
            status: "confirmed"
        });
        expect(Number.isNaN(Date.parse(response.body.bookedAt))).toBe(false);
        expect(Number.isInteger(response.body.id)).toBe(true);

        expect(database.prepare(`
            SELECT user_id AS userId, event_id AS eventId, quantity, total_price AS totalPrice,
                booked_at AS bookedAt, status
            FROM bookings
            WHERE id = ?
        `).get(response.body.id)).toMatchObject({
            userId: Number(user.id),
            eventId,
            quantity: 3,
            totalPrice: 76.5,
            status: "confirmed"
        });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 7 });
    });

    it("calculates booking totals to cents without floating-point multiplication errors", async () => {
        const cases = [
            { ticketPrice: 0.1, quantity: 3, totalPrice: 0.3 },
            { ticketPrice: 0.29, quantity: 100, totalPrice: 29 }
        ];

        for (const [index, testCase] of cases.entries()) {
            const eventId = addEvent(
                `BOOK-PRICE-PRECISION-${index}`,
                "Price Precision Event",
                "2099-01-01T10:00:00.000Z",
                {
                    ticketPrice: testCase.ticketPrice,
                    availableSeats: testCase.quantity
                }
            );
            const response = await request(app)
                .post(`/api/events/${eventId}/book`)
                .set("Authorization", `Bearer ${userToken}`)
                .send({ quantity: testCase.quantity });

            expect(response.status).toBe(201);
            expect(response.body.totalPrice).toBe(testCase.totalPrice);
            expect(database.prepare("SELECT total_price FROM bookings WHERE id = ?")
                .get(response.body.id)).toEqual({ total_price: testCase.totalPrice });
        }
    });

    it("allows Admin users to book events", async () => {
        const eventId = addEvent("BOOK-ADMIN", "Bookable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 4
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/book`)
            .set("Authorization", `Bearer ${adminToken}`)
            .send({ quantity: 2 });

        expect(response.status).toBe(201);
        expect(response.body.status).toBe("confirmed");
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 2 });
    });

    it("rejects requests without a token with 401", async () => {
        const eventId = addEvent("BOOK-UNAUTH", "Protected Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 4
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/book`)
            .send({ quantity: 1 });

        expect(response.status).toBe(401);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 4 });
    });

    it("rejects invalid quantities with 400 without changing seats", async () => {
        const eventId = addEvent("BOOK-INVALID", "Bookable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 4
        });
        const invalidBodies = [
            {},
            { quantity: 0 },
            { quantity: -1 },
            { quantity: 1.5 },
            { quantity: "2" },
            { quantity: null }
        ];

        for (const body of invalidBodies) {
            const response = await request(app)
                .post(`/api/events/${eventId}/book`)
                .set("Authorization", `Bearer ${userToken}`)
                .send(body);

            expect(response.status).toBe(400);
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 4 });
            if (tableExists("bookings")) {
                expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                    .get(eventId)).toEqual({ count: 0 });
            }
        }
    });

    it("returns 404 when the event does not exist", async () => {
        const response = await request(app)
            .post("/api/events/999999/book")
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 1 });

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Event not found" });
    });

    it("rejects past events with 400", async () => {
        const eventId = addEvent("BOOK-PAST", "Past Event", "2000-01-01T10:00:00.000Z", {
            availableSeats: 4
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/book`)
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 1 });

        expect(response.status).toBe(400);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 4 });
    });

    it("rejects an event whose start time equals the current time", async () => {
        const now = Date.now();
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
        const startTime = new Date(now).toISOString();
        const eventId = addEvent("BOOK-START-NOW", "Starting Event", startTime, {
            availableSeats: 4
        });

        try {
            const response = await request(app)
                .post(`/api/events/${eventId}/book`)
                .set("Authorization", `Bearer ${userToken}`)
                .send({ quantity: 1 });

            expect(response.status).toBe(400);
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 4 });
            expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                .get(eventId)).toEqual({ count: 0 });
        } finally {
            nowSpy.mockRestore();
        }
    });

    it("rejects quantities exceeding availability with 409", async () => {
        const eventId = addEvent("BOOK-FULL", "Nearly Full Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 2
        });

        const response = await request(app)
            .post(`/api/events/${eventId}/book`)
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 3 });

        expect(response.status).toBe(409);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 2 });
        if (tableExists("bookings")) {
            expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                .get(eventId)).toEqual({ count: 0 });
        }
    });

    it("rolls back the booking if the seat decrement fails", async () => {
        const eventId = addEvent("BOOK-ROLLBACK", "Bookable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 4
        });
        const bookingsTableExists = tableExists("bookings");

        if (bookingsTableExists) {
            database.exec(`
                CREATE TRIGGER fail_booking_seat_update
                BEFORE UPDATE OF available_seats ON events
                BEGIN
                    SELECT RAISE(ABORT, 'simulated seat update failure');
                END
            `);
        }

        try {
            const response = await request(app)
                .post(`/api/events/${eventId}/book`)
                .set("Authorization", `Bearer ${userToken}`)
                .send({ quantity: 1 });

            expect(response.status).toBe(500);
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 4 });
            if (bookingsTableExists) {
                expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                    .get(eventId)).toEqual({ count: 0 });
            }
        } finally {
            if (bookingsTableExists) {
                database.exec("DROP TRIGGER fail_booking_seat_update");
            }
        }
    });

    it("does not decrement seats or create a booking when the booking insert fails", async () => {
        const eventId = addEvent("BOOK-INSERT-FAIL", "Bookable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 4
        });
        database.exec(`
            CREATE TRIGGER fail_booking_insert
            BEFORE INSERT ON bookings
            BEGIN
                SELECT RAISE(ABORT, 'simulated booking insert failure');
            END
        `);

        try {
            const response = await request(app)
                .post(`/api/events/${eventId}/book`)
                .set("Authorization", `Bearer ${userToken}`)
                .send({ quantity: 1 });

            expect(response.status).toBe(500);
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 4 });
            expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                .get(eventId)).toEqual({ count: 0 });
        } finally {
            database.exec("DROP TRIGGER fail_booking_insert");
        }
    });

    it("does not oversell when two booking requests run concurrently", async () => {
        const eventId = addEvent("BOOK-CONCURRENT", "Limited Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 5
        });
        const sendBooking = () => request(app)
            .post(`/api/events/${eventId}/book`)
            .set("Authorization", `Bearer ${userToken}`)
            .send({ quantity: 4 });

        const responses = await Promise.all([sendBooking(), sendBooking()]);

        expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 1 });
        if (tableExists("bookings")) {
            expect(database.prepare("SELECT COUNT(*) AS count FROM bookings WHERE event_id = ?")
                .get(eventId)).toEqual({ count: 1 });
        }
    });

    it("creates booking foreign keys and enables SQLite foreign-key enforcement", () => {
        const bookingsTable = database.prepare(`
            SELECT name
            FROM sqlite_master
            WHERE type = 'table' AND name = 'bookings'
        `).get();
        expect(bookingsTable).toBeDefined();
        if (bookingsTable === undefined) {
            return;
        }

        const foreignKeys = database.prepare("PRAGMA foreign_key_list(bookings)").all();
        expect(foreignKeys.map((row) => row.table).sort()).toEqual(["events", "users"]);
        expect(foreignKeys.every((row) => row.on_delete === "RESTRICT")).toBe(true);
        expect(database.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    });

    it("adds the bookings table to an existing database without changing user or event rows", async () => {
        const temporaryDirectory = mkdtempSync(path.join(tmpdir(), "event-booking-migration-"));
        const databasePath = path.join(temporaryDirectory, "legacy.sqlite");
        const previousDatabasePath = process.env.EVENT_TICKET_DB_PATH;
        const legacyDatabase = new DatabaseSync(databasePath);
        let migratedDatabase: DatabaseSync | undefined;

        try {
            legacyDatabase.exec(`
                CREATE TABLE events (
                    id INTEGER PRIMARY KEY,
                    event_code TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    venue TEXT NOT NULL,
                    category TEXT NOT NULL,
                    starts_at TEXT NOT NULL,
                    ticket_price REAL NOT NULL CHECK (ticket_price >= 0),
                    available_seats INTEGER NOT NULL CHECK (available_seats >= 0)
                );
                CREATE TABLE users (
                    id INTEGER PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
            `);
            legacyDatabase.prepare(`
                INSERT INTO users (id, email, password_hash, role)
                VALUES (?, ?, ?, ?)
            `).run(41, "legacy@example.test", "existing-hash", "user");
            legacyDatabase.prepare(`
                INSERT INTO events (
                    id, event_code, name, venue, category, starts_at, ticket_price, available_seats
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                23,
                "LEGACY-EVENT",
                "Existing Event",
                "Legacy Hall",
                "Music",
                "2099-01-01T10:00:00.000Z",
                18.5,
                27
            );
        } finally {
            legacyDatabase.close();
        }

        try {
            process.env.EVENT_TICKET_DB_PATH = databasePath;
            vi.resetModules();
            const initializedModule = await import("../database.js");
            const initializedDatabase = initializedModule.database;
            migratedDatabase = initializedDatabase;

            expect(initializedDatabase.prepare(`
                SELECT id, email, password_hash, role
                FROM users
                WHERE id = 41
            `).get()).toEqual({
                id: 41,
                email: "legacy@example.test",
                password_hash: "existing-hash",
                role: "user"
            });
            expect(initializedDatabase.prepare(`
                SELECT id, event_code, name, venue, category, starts_at, ticket_price, available_seats
                FROM events
                WHERE id = 23
            `).get()).toEqual({
                id: 23,
                event_code: "LEGACY-EVENT",
                name: "Existing Event",
                venue: "Legacy Hall",
                category: "Music",
                starts_at: "2099-01-01T10:00:00.000Z",
                ticket_price: 18.5,
                available_seats: 27
            });
            expect(initializedDatabase.prepare(`
                SELECT name
                FROM sqlite_master
                WHERE type = 'table' AND name = 'bookings'
            `).get()).toEqual({ name: "bookings" });
        } finally {
            migratedDatabase?.close();
            if (previousDatabasePath === undefined) {
                delete process.env.EVENT_TICKET_DB_PATH;
            } else {
                process.env.EVENT_TICKET_DB_PATH = previousDatabasePath;
            }
            vi.resetModules();
            rmSync(temporaryDirectory, { recursive: true, force: true });
        }
    });
});

describe("GET /api/bookings/me", () => {
    it("returns only the User's bookings with event details, newest first, without changing data", async () => {
        const userId = findUserId("event-user@example.test");
        const adminId = findUserId("event-admin@example.test");
        const olderEventId = addEvent("MY-BOOKING-OLDER", "Older Show", "2040-01-01T10:00:00.000Z", {
            venue: "Old Hall",
            category: "Theatre",
            availableSeats: 12
        });
        const newerEventId = addEvent("MY-BOOKING-NEWER", "Newer Show", "2041-02-02T11:30:00.000Z", {
            venue: "New Hall",
            category: "Music",
            availableSeats: 18
        });
        const otherUserEventId = addEvent("OTHER-USER-BOOKING", "Private Show", "2042-03-03T12:00:00.000Z");
        const olderBookingId = addBooking(
            userId,
            olderEventId,
            2,
            51,
            "2026-12-10T09:00:00.000Z",
            "confirmed"
        );
        const newerBookingId = addBooking(
            userId,
            newerEventId,
            1,
            89.99,
            "2026-12-11T12:00:00.000Z",
            "cancelled"
        );
        addBooking(
            adminId,
            otherUserEventId,
            3,
            75,
            "2026-12-12T12:00:00.000Z",
            "confirmed"
        );
        const bookingsBefore = database.prepare(`
            SELECT id, user_id, event_id, quantity, total_price, booked_at, status
            FROM bookings
            ORDER BY id
        `).all();
        const seatsBefore = database.prepare("SELECT id, available_seats FROM events ORDER BY id").all();

        const response = await request(app)
            .get("/api/bookings/me")
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual([
            {
                id: newerBookingId,
                eventId: newerEventId,
                eventName: "Newer Show",
                eventVenue: "New Hall",
                eventCategory: "Music",
                eventDateTime: "2041-02-02T11:30:00.000Z",
                quantity: 1,
                totalPrice: 89.99,
                bookedAt: "2026-12-11T12:00:00.000Z",
                status: "cancelled"
            },
            {
                id: olderBookingId,
                eventId: olderEventId,
                eventName: "Older Show",
                eventVenue: "Old Hall",
                eventCategory: "Theatre",
                eventDateTime: "2040-01-01T10:00:00.000Z",
                quantity: 2,
                totalPrice: 51,
                bookedAt: "2026-12-10T09:00:00.000Z",
                status: "confirmed"
            }
        ]);
        expect(database.prepare(`
            SELECT id, user_id, event_id, quantity, total_price, booked_at, status
            FROM bookings
            ORDER BY id
        `).all()).toEqual(bookingsBefore);
        expect(database.prepare("SELECT id, available_seats FROM events ORDER BY id").all())
            .toEqual(seatsBefore);
    });

    it("allows Admin users to retrieve only their own bookings", async () => {
        const userId = findUserId("event-user@example.test");
        const adminId = findUserId("event-admin@example.test");
        const adminEventId = addEvent("ADMIN-MY-BOOKING", "Admin's Event", "2040-01-01T10:00:00.000Z");
        const userEventId = addEvent("USER-PRIVATE-BOOKING", "User's Event", "2041-01-01T10:00:00.000Z");
        const adminBookingId = addBooking(
            adminId,
            adminEventId,
            1,
            25,
            "2026-12-11T12:00:00.000Z",
            "confirmed"
        );
        addBooking(
            userId,
            userEventId,
            2,
            50,
            "2026-12-12T12:00:00.000Z",
            "confirmed"
        );

        const response = await request(app)
            .get("/api/bookings/me")
            .set("Authorization", `Bearer ${adminToken}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual([
            {
                id: adminBookingId,
                eventId: adminEventId,
                eventName: "Admin's Event",
                eventVenue: "Test Venue",
                eventCategory: "Music",
                eventDateTime: "2040-01-01T10:00:00.000Z",
                quantity: 1,
                totalPrice: 25,
                bookedAt: "2026-12-11T12:00:00.000Z",
                status: "confirmed"
            }
        ]);
    });

    it("rejects unauthenticated requests with 401", async () => {
        const response = await request(app).get("/api/bookings/me");

        expect(response.status).toBe(401);
    });

    it("returns an empty array when the authenticated user has no bookings", async () => {
        const response = await request(app)
            .get("/api/bookings/me")
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
    });
});

describe("POST /api/bookings/:id/cancel", () => {
    it("cancels an owned confirmed booking and restores seats exactly once", async () => {
        const userId = findUserId("event-user@example.test");
        const eventId = addEvent("CANCEL-BOOKING", "Cancelable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookedAt = "2026-12-10T09:00:00.000Z";
        const bookingId = addBooking(userId, eventId, 3, 75, bookedAt, "confirmed");

        const response = await request(app)
            .post(`/api/bookings/${bookingId}/cancel`)
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            id: bookingId,
            userId,
            eventId,
            quantity: 3,
            totalPrice: 75,
            bookedAt,
            status: "cancelled"
        });
        expect(database.prepare(`
            SELECT user_id AS userId, event_id AS eventId, quantity,
                total_price AS totalPrice, booked_at AS bookedAt, status
            FROM bookings
            WHERE id = ?
        `).get(bookingId)).toEqual({
            userId,
            eventId,
            quantity: 3,
            totalPrice: 75,
            bookedAt,
            status: "cancelled"
        });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 10 });

        const secondResponse = await request(app)
            .post(`/api/bookings/${bookingId}/cancel`)
            .set("Authorization", `Bearer ${userToken}`);

        expect(secondResponse.status).toBe(409);
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 10 });
    });

    it("rejects unauthenticated cancellation with 401", async () => {
        const userId = findUserId("event-user@example.test");
        const eventId = addEvent("CANCEL-UNAUTH", "Protected Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookingId = addBooking(userId, eventId, 2, 50, "2026-12-10T09:00:00.000Z", "confirmed");

        const response = await request(app).post(`/api/bookings/${bookingId}/cancel`);

        expect(response.status).toBe(401);
        expect(database.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId))
            .toEqual({ status: "confirmed" });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 7 });
    });

    it("does not allow a user to cancel another user's booking", async () => {
        const adminId = findUserId("event-admin@example.test");
        const eventId = addEvent("CANCEL-OTHER-USER", "Private Booking Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookingId = addBooking(adminId, eventId, 2, 50, "2026-12-10T09:00:00.000Z", "confirmed");

        const response = await request(app)
            .post(`/api/bookings/${bookingId}/cancel`)
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(403);
        expect(database.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId))
            .toEqual({ status: "confirmed" });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 7 });
    });

    it("returns JSON 404 when the booking does not exist", async () => {
        const response = await request(app)
            .post("/api/bookings/999999/cancel")
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(404);
        expect(response.body).toEqual({ error: "Booking not found" });
    });

    it("rejects cancellation after the event has started without changing data", async () => {
        const userId = findUserId("event-user@example.test");
        const eventId = addEvent("CANCEL-PAST", "Started Event", "2000-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookingId = addBooking(userId, eventId, 2, 50, "2026-12-10T09:00:00.000Z", "confirmed");

        const response = await request(app)
            .post(`/api/bookings/${bookingId}/cancel`)
            .set("Authorization", `Bearer ${userToken}`);

        expect(response.status).toBe(400);
        expect(database.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId))
            .toEqual({ status: "confirmed" });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 7 });
    });

    it("rolls back the status change if restoring seats fails", async () => {
        const userId = findUserId("event-user@example.test");
        const eventId = addEvent("CANCEL-ROLLBACK", "Cancelable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookingId = addBooking(userId, eventId, 2, 50, "2026-12-10T09:00:00.000Z", "confirmed");
        database.exec(`
            CREATE TRIGGER fail_cancellation_seat_update
            BEFORE UPDATE OF available_seats ON events
            BEGIN
                SELECT RAISE(ABORT, 'simulated cancellation seat update failure');
            END
        `);

        try {
            const response = await request(app)
                .post(`/api/bookings/${bookingId}/cancel`)
                .set("Authorization", `Bearer ${userToken}`);

            expect(response.status).toBe(500);
            expect(database.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId))
                .toEqual({ status: "confirmed" });
            expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
                .toEqual({ available_seats: 7 });
        } finally {
            database.exec("DROP TRIGGER fail_cancellation_seat_update");
        }
    });

    it("restores seats only once when two cancellation requests run concurrently", async () => {
        const userId = findUserId("event-user@example.test");
        const eventId = addEvent("CANCEL-CONCURRENT", "Cancelable Event", "2099-01-01T10:00:00.000Z", {
            availableSeats: 7
        });
        const bookingId = addBooking(userId, eventId, 3, 75, "2026-12-10T09:00:00.000Z", "confirmed");
        const cancel = () => request(app)
            .post(`/api/bookings/${bookingId}/cancel`)
            .set("Authorization", `Bearer ${userToken}`);

        const responses = await Promise.all([cancel(), cancel()]);

        expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
        expect(database.prepare("SELECT status FROM bookings WHERE id = ?").get(bookingId))
            .toEqual({ status: "cancelled" });
        expect(database.prepare("SELECT available_seats FROM events WHERE id = ?").get(eventId))
            .toEqual({ available_seats: 10 });
    });
});
