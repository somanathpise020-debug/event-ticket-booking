
import express from "express";
import bcrypt from "bcrypt";
import { hasJwtSecret, signAuthToken } from "./auth/jwt";
import { database } from "./database";
import { authenticateToken, requireAdmin } from "./middleware/auth";
import { corsMiddleware } from "./middleware/cors";

function readTextFilter(value: unknown): string | undefined | null {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "string" || value.trim().length === 0) {
        return null;
    }

    return value.trim();
}

function isValidCalendarDate(value: string): boolean {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
        return false;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
        return false;
    }

    const date = new Date(0);
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCFullYear(year, month - 1, day);

    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day;
}

function readPriceFilter(value: unknown): number | undefined | null {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "string" || value.trim().length === 0) {
        return null;
    }

    const price = Number(value);
    return Number.isFinite(price) && price >= 0 ? price : null;
}

function calculateBookingTotal(ticketPrice: number, quantity: number): number | undefined {
    const [coefficient, exponentText] = ticketPrice.toString().toLowerCase().split("e");
    const [wholePart, fractionalPart = ""] = coefficient.split(".");
    const exponent = exponentText === undefined ? 0 : Number(exponentText);
    const decimalShift = exponent - fractionalPart.length + 2;
    const scaledAmount = BigInt(`${wholePart}${fractionalPart}`) * BigInt(quantity);
    let totalCents: bigint;

    if (decimalShift >= 0) {
        totalCents = scaledAmount * (10n ** BigInt(decimalShift));
    } else {
        const divisor = 10n ** BigInt(-decimalShift);
        totalCents = (scaledAmount + divisor / 2n) / divisor;
    }

    if (totalCents > BigInt(Number.MAX_SAFE_INTEGER)) {
        return undefined;
    }

    return Number(totalCents) / 100;
}

const app = express();

app.use(corsMiddleware);
app.use(express.json());

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Event Ticket Booking API is running successfully!"
    });
});

app.post("/api/auth/register", async (req, res) => {
    const { email, password } = req.body ?? {};

    if (typeof email !== "string" || typeof password !== "string") {
        return res.status(400).json({ error: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
    const passwordBytes = Buffer.byteLength(password, "utf8");

    if (
        !validEmail ||
        normalizedEmail.length > 254 ||
        password.length < 8 ||
        passwordBytes > 72
    ) {
        return res.status(400).json({ error: "Invalid email or password" });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = database.prepare(`
        INSERT INTO users (email, password_hash)
        VALUES (?, ?)
        ON CONFLICT(email) DO NOTHING
        RETURNING id
    `).get(normalizedEmail, passwordHash);

    if (user === undefined) {
        return res.status(409).json({ error: "Email is already registered" });
    }

    return res.status(201).json({
        user: {
            id: Number(user.id),
            email: normalizedEmail,
            role: "user"
        }
    });
});

app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body ?? {};

    if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        email.trim().length === 0 ||
        password.length === 0
    ) {
        return res.status(400).json({ error: "Email and password are required" });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = database.prepare(`
        SELECT id, password_hash AS passwordHash, role
        FROM users
        WHERE email = ?
    `).get(normalizedEmail);

    if (user === undefined || typeof user.passwordHash !== "string") {
        return res.status(401).json({ error: "Invalid email or password" });
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
        return res.status(401).json({ error: "Invalid email or password" });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!hasJwtSecret(jwtSecret)) {
        return res.status(500).json({ error: "Authentication is not configured" });
    }

    const userId = Number(user.id);
    const role = user.role;
    if (!Number.isSafeInteger(userId) || (role !== "user" && role !== "admin")) {
        return res.status(500).json({ error: "User account data is invalid" });
    }

    return res.status(200).json({
        token: signAuthToken(userId, normalizedEmail, role, jwtSecret)
    });
});

app.post("/api/events", authenticateToken, requireAdmin, (req, res) => {
    const {
        eventCode,
        name,
        venue,
        category,
        dateTime,
        ticketPrice,
        availableSeats
    } = req.body ?? {};

    if (
        typeof eventCode !== "string" ||
        eventCode.trim().length === 0 ||
        typeof name !== "string" ||
        name.trim().length === 0 ||
        typeof venue !== "string" ||
        venue.trim().length === 0 ||
        typeof category !== "string" ||
        category.trim().length === 0 ||
        typeof dateTime !== "string" ||
        dateTime.trim().length === 0
    ) {
        return res.status(400).json({ error: "All event fields are required" });
    }

    if (
        typeof ticketPrice !== "number" ||
        !Number.isFinite(ticketPrice) ||
        ticketPrice < 0
    ) {
        return res.status(400).json({ error: "Ticket price must be a non-negative number" });
    }

    if (
        typeof availableSeats !== "number" ||
        !Number.isSafeInteger(availableSeats) ||
        availableSeats < 0
    ) {
        return res.status(400).json({ error: "Available seats must be a non-negative integer" });
    }

    const normalizedDateTime = new Date(dateTime);
    if (!Number.isFinite(normalizedDateTime.getTime())) {
        return res.status(400).json({ error: "Event date and time must be valid" });
    }

    const normalizedEvent = {
        eventCode: eventCode.trim(),
        name: name.trim(),
        venue: venue.trim(),
        category: category.trim(),
        dateTime: normalizedDateTime.toISOString(),
        ticketPrice,
        availableSeats
    };

    const insertedEvent = database.prepare(`
        INSERT INTO events (
            event_code,
            name,
            venue,
            category,
            starts_at,
            ticket_price,
            available_seats
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(event_code) DO NOTHING
        RETURNING id
    `).get(
        normalizedEvent.eventCode,
        normalizedEvent.name,
        normalizedEvent.venue,
        normalizedEvent.category,
        normalizedEvent.dateTime,
        normalizedEvent.ticketPrice,
        normalizedEvent.availableSeats
    );

    if (insertedEvent === undefined) {
        return res.status(409).json({ error: "Event code already exists" });
    }

    return res.status(201).json({
        id: Number(insertedEvent.id),
        ...normalizedEvent
    });
});

app.put("/api/events/:id", authenticateToken, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) {
        return res.status(404).json({ error: "Event not found" });
    }

    const existingEvent = database.prepare(`
        SELECT
            id,
            event_code AS eventCode,
            name,
            venue,
            category,
            starts_at AS dateTime,
            ticket_price AS ticketPrice,
            available_seats AS availableSeats
        FROM events
        WHERE id = ?
    `).get(eventId);

    if (existingEvent === undefined) {
        return res.status(404).json({ error: "Event not found" });
    }

    const body: unknown = req.body;
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        return res.status(400).json({ error: "Invalid event update" });
    }

    const changes = body as Record<string, unknown>;
    const allowedFields = [
        "eventCode",
        "name",
        "venue",
        "category",
        "dateTime",
        "ticketPrice",
        "availableSeats"
    ];

    if (Object.keys(changes).some((field) => !allowedFields.includes(field))) {
        return res.status(400).json({ error: "Invalid event update" });
    }

    const normalizedUpdate: {
        eventCode?: string;
        name?: string;
        venue?: string;
        category?: string;
        dateTime?: string;
        ticketPrice?: number;
        availableSeats?: number;
    } = {};

    for (const field of ["eventCode", "name", "venue", "category"] as const) {
        if (Object.prototype.hasOwnProperty.call(changes, field)) {
            const value = changes[field];
            if (typeof value !== "string" || value.trim().length === 0) {
                return res.status(400).json({ error: "Event text fields must be non-empty strings" });
            }
            normalizedUpdate[field] = value.trim();
        }
    }

    if (Object.prototype.hasOwnProperty.call(changes, "dateTime")) {
        const { dateTime } = changes;
        if (typeof dateTime !== "string" || dateTime.trim().length === 0) {
            return res.status(400).json({ error: "Event date and time must be valid" });
        }

        const normalizedDateTime = new Date(dateTime);
        if (!Number.isFinite(normalizedDateTime.getTime())) {
            return res.status(400).json({ error: "Event date and time must be valid" });
        }
        normalizedUpdate.dateTime = normalizedDateTime.toISOString();
    }

    if (Object.prototype.hasOwnProperty.call(changes, "ticketPrice")) {
        const { ticketPrice } = changes;
        if (
            typeof ticketPrice !== "number" ||
            !Number.isFinite(ticketPrice) ||
            ticketPrice < 0
        ) {
            return res.status(400).json({ error: "Ticket price must be a non-negative number" });
        }
        normalizedUpdate.ticketPrice = ticketPrice;
    }

    if (Object.prototype.hasOwnProperty.call(changes, "availableSeats")) {
        const { availableSeats } = changes;
        if (
            typeof availableSeats !== "number" ||
            !Number.isSafeInteger(availableSeats) ||
            availableSeats < 0
        ) {
            return res.status(400).json({ error: "Available seats must be a non-negative integer" });
        }
        normalizedUpdate.availableSeats = availableSeats;
    }

    if (Object.keys(normalizedUpdate).length === 0) {
        return res.status(200).json(existingEvent);
    }

    const updatedEvent = database.prepare(`
        UPDATE OR IGNORE events
        SET
            event_code = COALESCE(?, event_code),
            name = COALESCE(?, name),
            venue = COALESCE(?, venue),
            category = COALESCE(?, category),
            starts_at = COALESCE(?, starts_at),
            ticket_price = COALESCE(?, ticket_price),
            available_seats = COALESCE(?, available_seats)
        WHERE id = ?
        RETURNING
            id,
            event_code AS eventCode,
            name,
            venue,
            category,
            starts_at AS dateTime,
            ticket_price AS ticketPrice,
            available_seats AS availableSeats
    `).get(
        normalizedUpdate.eventCode ?? null,
        normalizedUpdate.name ?? null,
        normalizedUpdate.venue ?? null,
        normalizedUpdate.category ?? null,
        normalizedUpdate.dateTime ?? null,
        normalizedUpdate.ticketPrice ?? null,
        normalizedUpdate.availableSeats ?? null,
        eventId
    );

    if (updatedEvent === undefined) {
        return res.status(409).json({ error: "Event code already exists" });
    }

    return res.status(200).json(updatedEvent);
});

app.delete("/api/events/:id", authenticateToken, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) {
        return res.status(404).json({ error: "Event not found" });
    }

    try {
        const deletedEvent = database.prepare(`
            DELETE FROM events
            WHERE id = ?
            RETURNING id
        `).get(eventId);

        if (deletedEvent === undefined) {
            return res.status(404).json({ error: "Event not found" });
        }
    } catch (error) {
        if (error instanceof Error && error.message === "FOREIGN KEY constraint failed") {
            return res.status(409).json({
                error: "Event has booking history and cannot be deleted"
            });
        }
        throw error;
    }

    return res.status(200).json({ message: "Event deleted successfully" });
});

app.post("/api/events/:id/add-seats", authenticateToken, requireAdmin, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) {
        return res.status(404).json({ error: "Event not found" });
    }

    const quantity: unknown = req.body?.quantity;
    if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity <= 0) {
        return res.status(400).json({ error: "Quantity must be a positive integer" });
    }

    const updatedEvent = database.prepare(`
        UPDATE events
        SET available_seats = available_seats + ?
        WHERE id = ? AND available_seats <= ?
        RETURNING
            id,
            event_code AS eventCode,
            name,
            venue,
            category,
            starts_at AS dateTime,
            ticket_price AS ticketPrice,
            available_seats AS availableSeats
    `).get(quantity, eventId, Number.MAX_SAFE_INTEGER - quantity);

    if (updatedEvent !== undefined) {
        return res.status(200).json(updatedEvent);
    }

    const eventExists = database.prepare("SELECT id FROM events WHERE id = ?").get(eventId);
    if (eventExists === undefined) {
        return res.status(404).json({ error: "Event not found" });
    }

    return res.status(400).json({ error: "Updated seat count exceeds the supported range" });
});

app.post("/api/events/:id/book", authenticateToken, (req, res) => {
    const eventId = Number(req.params.id);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) {
        return res.status(404).json({ error: "Event not found" });
    }

    const quantity: unknown = req.body?.quantity;
    if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity <= 0) {
        return res.status(400).json({ error: "Quantity must be a positive integer" });
    }

    const userId = Number(req.authUser?.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
        return res.status(401).json({ error: "Authentication required" });
    }

    database.exec("BEGIN IMMEDIATE");
    try {
        const event = database.prepare(`
            SELECT
                id,
                event_code AS eventCode,
                name,
                venue,
                category,
                starts_at AS dateTime,
                ticket_price AS ticketPrice,
                available_seats AS availableSeats
            FROM events
            WHERE id = ?
        `).get(eventId);

        if (event === undefined) {
            database.exec("ROLLBACK");
            return res.status(404).json({ error: "Event not found" });
        }

        const startsAt = typeof event.dateTime === "string"
            ? Date.parse(event.dateTime)
            : Number.NaN;
        if (!Number.isFinite(startsAt) || startsAt <= Date.now()) {
            database.exec("ROLLBACK");
            return res.status(400).json({ error: "Cannot book an event that has already started" });
        }

        if (
            typeof event.availableSeats !== "number" ||
            !Number.isSafeInteger(event.availableSeats) ||
            event.availableSeats < quantity
        ) {
            database.exec("ROLLBACK");
            return res.status(409).json({ error: "Not enough seats available" });
        }

        if (
            typeof event.ticketPrice !== "number" ||
            !Number.isFinite(event.ticketPrice) ||
            event.ticketPrice < 0
        ) {
            database.exec("ROLLBACK");
            return res.status(500).json({ error: "Event ticket price is invalid" });
        }

        const totalPrice = calculateBookingTotal(event.ticketPrice, quantity);
        if (totalPrice === undefined) {
            database.exec("ROLLBACK");
            return res.status(400).json({ error: "Total booking price exceeds the supported range" });
        }

        const bookedAt = new Date().toISOString();
        const booking = database.prepare(`
            INSERT INTO bookings (
                user_id,
                event_id,
                quantity,
                total_price,
                booked_at,
                status
            ) VALUES (?, ?, ?, ?, ?, 'confirmed')
            RETURNING
                id,
                user_id AS userId,
                event_id AS eventId,
                quantity,
                total_price AS totalPrice,
                booked_at AS bookedAt,
                status
        `).get(userId, eventId, quantity, totalPrice, bookedAt);

        if (booking === undefined) {
            throw new Error("Booking insert did not return a booking");
        }

        const seatUpdate = database.prepare(`
            UPDATE events
            SET available_seats = available_seats - ?
            WHERE id = ? AND available_seats >= ?
            RETURNING id
        `).get(quantity, eventId, quantity);

        if (seatUpdate === undefined) {
            database.exec("ROLLBACK");
            return res.status(409).json({ error: "Not enough seats available" });
        }

        database.exec("COMMIT");
        return res.status(201).json(booking);
    } catch (error) {
        database.exec("ROLLBACK");
        throw error;
    }
});

app.get("/api/bookings/me", authenticateToken, (req, res) => {
    const userId = Number(req.authUser?.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
        return res.status(401).json({ error: "Authentication required" });
    }

    const bookings = database.prepare(`
        SELECT
            bookings.id,
            bookings.event_id AS eventId,
            events.name AS eventName,
            events.venue AS eventVenue,
            events.category AS eventCategory,
            events.starts_at AS eventDateTime,
            bookings.quantity,
            bookings.total_price AS totalPrice,
            bookings.booked_at AS bookedAt,
            bookings.status
        FROM bookings
        JOIN events ON events.id = bookings.event_id
        WHERE bookings.user_id = ?
        ORDER BY datetime(bookings.booked_at) DESC, bookings.id DESC
    `).all(userId);

    return res.status(200).json(bookings);
});

app.post("/api/bookings/:id/cancel", authenticateToken, (req, res) => {
    const bookingId = Number(req.params.id);
    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(404).json({ error: "Booking not found" });
    }

    const userId = Number(req.authUser?.sub);
    if (!Number.isSafeInteger(userId) || userId <= 0) {
        return res.status(401).json({ error: "Authentication required" });
    }

    database.exec("BEGIN IMMEDIATE");
    try {
        const booking = database.prepare(`
            SELECT
                bookings.id,
                bookings.user_id AS userId,
                bookings.event_id AS eventId,
                bookings.quantity,
                bookings.total_price AS totalPrice,
                bookings.booked_at AS bookedAt,
                bookings.status,
                events.starts_at AS eventDateTime,
                events.available_seats AS availableSeats
            FROM bookings
            JOIN events ON events.id = bookings.event_id
            WHERE bookings.id = ?
        `).get(bookingId);

        if (booking === undefined) {
            database.exec("ROLLBACK");
            return res.status(404).json({ error: "Booking not found" });
        }

        if (booking.userId !== userId) {
            database.exec("ROLLBACK");
            return res.status(403).json({ error: "You cannot cancel another user's booking" });
        }

        if (booking.status !== "confirmed") {
            database.exec("ROLLBACK");
            return res.status(409).json({ error: "Only confirmed bookings can be cancelled" });
        }

        const eventStartsAt = typeof booking.eventDateTime === "string"
            ? Date.parse(booking.eventDateTime)
            : Number.NaN;
        if (!Number.isFinite(eventStartsAt) || eventStartsAt <= Date.now()) {
            database.exec("ROLLBACK");
            return res.status(400).json({ error: "Cannot cancel a booking after the event has started" });
        }

        if (
            typeof booking.quantity !== "number" ||
            !Number.isSafeInteger(booking.quantity) ||
            booking.quantity <= 0 ||
            typeof booking.availableSeats !== "number" ||
            !Number.isSafeInteger(booking.availableSeats)
        ) {
            database.exec("ROLLBACK");
            return res.status(500).json({ error: "Booking or event seat data is invalid" });
        }

        const cancelledBooking = database.prepare(`
            UPDATE bookings
            SET status = 'cancelled'
            WHERE id = ? AND user_id = ? AND status = 'confirmed'
            RETURNING
                id,
                user_id AS userId,
                event_id AS eventId,
                quantity,
                total_price AS totalPrice,
                booked_at AS bookedAt,
                status
        `).get(bookingId, userId);

        if (cancelledBooking === undefined) {
            database.exec("ROLLBACK");
            return res.status(409).json({ error: "Only confirmed bookings can be cancelled" });
        }

        const restoredSeats = database.prepare(`
            UPDATE events
            SET available_seats = available_seats + ?
            WHERE id = ? AND available_seats <= ?
            RETURNING id
        `).get(
            booking.quantity,
            booking.eventId,
            Number.MAX_SAFE_INTEGER - booking.quantity
        );

        if (restoredSeats === undefined) {
            database.exec("ROLLBACK");
            return res.status(409).json({ error: "Restored seat count exceeds the supported range" });
        }

        database.exec("COMMIT");
        return res.status(200).json(cancelledBooking);
    } catch (error) {
        database.exec("ROLLBACK");
        throw error;
    }
});

app.get("/api/events/search", (req, res) => {
    const { name, venue, category, date, minPrice, maxPrice } = req.query;
    const nameFilter = readTextFilter(name);
    const venueFilter = readTextFilter(venue);
    const categoryFilter = readTextFilter(category);
    const dateFilter = readTextFilter(date);
    const minimumPrice = readPriceFilter(minPrice);
    const maximumPrice = readPriceFilter(maxPrice);

    if (
        nameFilter === null ||
        venueFilter === null ||
        categoryFilter === null ||
        dateFilter === null ||
        minimumPrice === null ||
        maximumPrice === null ||
        (dateFilter !== undefined && !isValidCalendarDate(dateFilter)) ||
        (minimumPrice !== undefined &&
            maximumPrice !== undefined &&
            minimumPrice > maximumPrice)
    ) {
        return res.status(400).json({ error: "Invalid event search filters" });
    }

    const conditions = ["datetime(starts_at) > datetime('now')"];
    const parameters: (string | number)[] = [];

    if (nameFilter !== undefined) {
        conditions.push("instr(unicode_lower(name), unicode_lower(?)) > 0");
        parameters.push(nameFilter);
    }
    if (venueFilter !== undefined) {
        conditions.push("instr(unicode_lower(venue), unicode_lower(?)) > 0");
        parameters.push(venueFilter);
    }
    if (categoryFilter !== undefined) {
        conditions.push("unicode_lower(category) = unicode_lower(?)");
        parameters.push(categoryFilter);
    }
    if (dateFilter !== undefined) {
        conditions.push("date(starts_at) = ?");
        parameters.push(dateFilter);
    }
    if (minimumPrice !== undefined) {
        conditions.push("ticket_price >= ?");
        parameters.push(minimumPrice);
    }
    if (maximumPrice !== undefined) {
        conditions.push("ticket_price <= ?");
        parameters.push(maximumPrice);
    }

    const events = database.prepare(`
        SELECT
            id,
            event_code AS eventCode,
            name,
            venue,
            category,
            starts_at AS dateTime,
            ticket_price AS ticketPrice,
            available_seats AS availableSeats
        FROM events
        WHERE ${conditions.join(" AND ")}
        ORDER BY datetime(starts_at) ASC
    `).all(...parameters);

    return res.status(200).json(events);
});

app.get("/api/events", (req, res) => {
    const events = database.prepare(`
        SELECT
            id,
            event_code AS eventCode,
            name,
            venue,
            category,
            starts_at AS dateTime,
            ticket_price AS ticketPrice,
            available_seats AS availableSeats
        FROM events
        WHERE datetime(starts_at) > datetime('now')
        ORDER BY datetime(starts_at) ASC
    `).all();

    res.status(200).json(events);
});

export default app;
