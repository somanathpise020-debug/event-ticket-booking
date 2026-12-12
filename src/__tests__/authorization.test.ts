import { createHmac } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import app from "../app";
import { database } from "../database";

const previousEnvironment = vi.hoisted(() => {
    const previousDatabasePath = process.env.EVENT_TICKET_DB_PATH;
    const previousJwtSecret = process.env.JWT_SECRET;
    process.env.EVENT_TICKET_DB_PATH = ":memory:";
    process.env.JWT_SECRET = "authorization-test-secret-with-at-least-32-bytes";
    return { previousDatabasePath, previousJwtSecret };
});
const testJwtSecret = "authorization-test-secret-with-at-least-32-bytes";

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

async function createAuthorizationTestApp() {
    const { authenticateToken, requireAdmin } = await import("../middleware/auth.js");
    const testApp = express();

    testApp.get("/protected", authenticateToken, (_req, res) => {
        res.sendStatus(200);
    });
    testApp.get("/admin-only", authenticateToken, requireAdmin, (_req, res) => {
        res.sendStatus(200);
    });

    return testApp;
}

async function createToken(
    email: string,
    password: string,
    role: "user" | "admin" = "user"
): Promise<string> {
    const registration = await request(app)
        .post("/api/auth/register")
        .send({ email, password, role: role === "admin" ? "Admin" : undefined });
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

describe("role-based authorization", () => {
    it("assigns the User role by default and ignores a requested Admin role", async () => {
        const email = "forged-admin@example.test";
        const response = await request(app)
            .post("/api/auth/register")
            .send({
                email,
                password: "UserPass123!",
                role: "Admin"
            });

        expect(response.status).toBe(201);
        expect(response.body.user.role).toBe("user");

        const storedRole = database.prepare(
            "SELECT role FROM users WHERE email = ?"
        ).get(email)?.role;
        expect(storedRole).toBe("user");
    });

    it("returns 401 for unauthenticated requests to protected routes", async () => {
        const testApp = await createAuthorizationTestApp();

        const response = await request(testApp).get("/protected");

        expect(response.status).toBe(401);
    });

    it("rejects a token with an invalid signature", async () => {
        const token = await createToken("tampered@example.test", "TamperedPass123!");
        const testApp = await createAuthorizationTestApp();
        const tamperedToken = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;

        const response = await request(testApp)
            .get("/protected")
            .set("Authorization", `Bearer ${tamperedToken}`);

        expect(response.status).toBe(401);
    });

    it("rejects a validly signed expired token with 401", async () => {
        const validToken = await createToken("expired-token@example.test", "ExpiredPass123!");
        const [encodedHeader, encodedPayload] = validToken.split(".");
        const claims = JSON.parse(
            Buffer.from(encodedPayload, "base64url").toString("utf8")
        ) as Record<string, unknown>;
        const now = Math.floor(Date.now() / 1000);
        const expiredPayload = Buffer.from(JSON.stringify({
            ...claims,
            iat: now - 7200,
            exp: now - 3600
        })).toString("base64url");
        const unsignedToken = `${encodedHeader}.${expiredPayload}`;
        const signature = createHmac("sha256", testJwtSecret)
            .update(unsignedToken)
            .digest("base64url");
        const expiredToken = `${unsignedToken}.${signature}`;
        const testApp = await createAuthorizationTestApp();

        const response = await request(testApp)
            .get("/protected")
            .set("Authorization", `Bearer ${expiredToken}`);

        expect(response.status).toBe(401);
    });

    it("allows a valid User token to access protected routes", async () => {
        const token = await createToken("user-access@example.test", "UserAccessPass123!");
        const testApp = await createAuthorizationTestApp();

        const response = await request(testApp)
            .get("/protected")
            .set("Authorization", `Bearer ${token}`);

        expect(response.status).toBe(200);
    });

    it("returns 403 when a User accesses an Admin-only route", async () => {
        const token = await createToken("user-admin@example.test", "UserAdminPass123!");
        const testApp = await createAuthorizationTestApp();

        const response = await request(testApp)
            .get("/admin-only")
            .set("Authorization", `Bearer ${token}`);

        expect(response.status).toBe(403);
    });

    it("allows an Admin token to access Admin-only routes", async () => {
        const token = await createToken(
            "admin-access@example.test",
            "AdminAccessPass123!",
            "admin"
        );
        const testApp = await createAuthorizationTestApp();

        const response = await request(testApp)
            .get("/admin-only")
            .set("Authorization", `Bearer ${token}`);

        expect(response.status).toBe(200);
    });
});
