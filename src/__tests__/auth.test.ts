import { createHmac } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../app";
import { database } from "../database";

const testJwtSecret = "test-only-login-jwt-secret-with-at-least-32-bytes";
const previousEnvironment = vi.hoisted(() => {
    const previousDatabasePath = process.env.EVENT_TICKET_DB_PATH;
    const previousJwtSecret = process.env.JWT_SECRET;
    process.env.EVENT_TICKET_DB_PATH = ":memory:";
    process.env.JWT_SECRET = "test-only-login-jwt-secret-with-at-least-32-bytes";
    return { previousDatabasePath, previousJwtSecret };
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

async function registerTestUser(email: string, password: string): Promise<void> {
    const response = await request(app)
        .post("/api/auth/register")
        .send({ email, password });

    expect(response.status).toBe(201);
}

describe("POST /api/auth/register", () => {
    it("creates a user with a hashed password without exposing it", async () => {
        const email = "apprentice@example.test";
        const password = "ApprenticePass123!";
        const response = await request(app)
            .post("/api/auth/register")
            .send({ email, password });

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
            user: {
                id: 1,
                email,
                role: "user"
            }
        });

        const passwordHash = database.prepare(
            "SELECT password_hash AS passwordHash FROM users WHERE email = ?"
        ).get(email)?.passwordHash;

        expect(passwordHash).toBeTypeOf("string");
        expect(passwordHash).not.toBe(password);
    });

    it("rejects an invalid email or password", async () => {
        const response = await request(app)
            .post("/api/auth/register")
            .send({ email: "not-an-email", password: "short" });

        expect(response.status).toBe(400);
    });

    it("rejects duplicate email registrations", async () => {
        const registration = {
            email: "duplicate@example.test",
            password: "ApprenticePass123!"
        };

        const firstResponse = await request(app)
            .post("/api/auth/register")
            .send(registration);
        const secondResponse = await request(app)
            .post("/api/auth/register")
            .send(registration);

        expect(firstResponse.status).toBe(201);
        expect(secondResponse.status).toBe(409);
    });
});

describe("POST /api/auth/login", () => {
    it("returns a valid HS256 JWT for correct credentials", async () => {
        const email = "login@example.test";
        const password = "LoginPass123!";
        await registerTestUser(email, password);

        const response = await request(app)
            .post("/api/auth/login")
            .send({ email, password });

        expect(response.status).toBe(200);
        expect(response.body.token).toEqual(expect.any(String));

        const [encodedHeader, encodedPayload, signature] = response.body.token.split(".");
        expect(encodedHeader).toBeTruthy();
        expect(encodedPayload).toBeTruthy();
        expect(signature).toBeTruthy();
        expect(JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8")))
            .toMatchObject({ alg: "HS256", typ: "JWT" });

        const claims = JSON.parse(
            Buffer.from(encodedPayload, "base64url").toString("utf8")
        ) as { iat?: unknown; exp?: unknown };
        expect(typeof claims.iat).toBe("number");
        expect(typeof claims.exp).toBe("number");
        if (typeof claims.iat !== "number" || typeof claims.exp !== "number") {
            throw new Error("JWT iat and exp claims must be numbers");
        }

        const now = Math.floor(Date.now() / 1000);
        expect(Number.isInteger(claims.iat)).toBe(true);
        expect(Number.isInteger(claims.exp)).toBe(true);
        expect(claims.iat).toBeLessThanOrEqual(now);
        expect(claims.iat).toBeGreaterThan(now - 60);
        expect(claims.exp).toBeGreaterThan(now);
        expect(claims.exp - claims.iat).toBe(3600);

        const expectedSignature = createHmac("sha256", testJwtSecret)
            .update(`${encodedHeader}.${encodedPayload}`)
            .digest("base64url");
        expect(signature).toBe(expectedSignature);
    });

    it("returns 401 for an incorrect password", async () => {
        await registerTestUser("wrong-password@example.test", "CorrectPass123!");

        const response = await request(app)
            .post("/api/auth/login")
            .send({
                email: "wrong-password@example.test",
                password: "IncorrectPass123!"
            });

        expect(response.status).toBe(401);
    });

    it("returns 401 for an unknown email", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send({
                email: "unknown@example.test",
                password: "UnknownPass123!"
            });

        expect(response.status).toBe(401);
    });

    it("rejects missing login fields", async () => {
        const response = await request(app)
            .post("/api/auth/login")
            .send({ email: "missing-password@example.test" });

        expect(response.status).toBe(400);
    });
});
