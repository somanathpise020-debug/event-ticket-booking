import { afterAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../app";
import { database } from "../database";

const previousEnvironment = vi.hoisted(() => {
    const previousDatabasePath = process.env.EVENT_TICKET_DB_PATH;
    const previousJwtSecret = process.env.JWT_SECRET;
    const previousCorsOrigins = process.env.CORS_ORIGINS;
    process.env.EVENT_TICKET_DB_PATH = ":memory:";
    process.env.JWT_SECRET = "cors-test-secret-with-at-least-32-bytes";
    process.env.CORS_ORIGINS = "http://localhost:5173";
    return { previousDatabasePath, previousJwtSecret, previousCorsOrigins };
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

    if (previousEnvironment.previousCorsOrigins === undefined) {
        delete process.env.CORS_ORIGINS;
    } else {
        process.env.CORS_ORIGINS = previousEnvironment.previousCorsOrigins;
    }
});

describe("CORS origin allowlist", () => {
    it("allows preflight requests from an explicitly configured origin", async () => {
        const response = await request(app)
            .options("/api/events")
            .set("Origin", "http://localhost:5173")
            .set("Access-Control-Request-Method", "POST")
            .set("Access-Control-Request-Headers", "authorization,content-type");

        expect(response.status).toBe(204);
        expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
        expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
        expect(response.headers.vary).toContain("Origin");
    });

    it("rejects preflight requests from origins outside the allowlist", async () => {
        const response = await request(app)
            .options("/api/events")
            .set("Origin", "https://untrusted.example")
            .set("Access-Control-Request-Method", "POST");

        expect(response.status).toBe(403);
        expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    });
});
