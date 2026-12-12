import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories: string[] = [];
const projectRoot = process.cwd();
const scriptPath = path.join(projectRoot, "scripts", "promote-admin.cjs");

afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

function createTemporaryDirectory(): string {
    const directory = mkdtempSync(path.join(os.tmpdir(), "event-admin-provisioning-"));
    temporaryDirectories.push(directory);
    return directory;
}

function createUsersDatabase(databasePath: string): void {
    const database = new DatabaseSync(databasePath);
    database.exec(`
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))
        )
    `);
    database.prepare("INSERT INTO users (email, role) VALUES (?, 'user')")
        .run("owner@example.test");
    database.prepare("INSERT INTO users (email, role) VALUES (?, 'user')")
        .run("attendee@example.test");
    database.close();
}

function runProvisioning(databasePath: string, email: string) {
    return spawnSync(process.execPath, [scriptPath, email], {
        cwd: projectRoot,
        encoding: "utf8",
        env: {
            ...process.env,
            EVENT_TICKET_DB_PATH: databasePath
        }
    });
}

describe("Admin account provisioning", () => {
    it("promotes only an existing User account using the selected SQLite database", () => {
        const directory = createTemporaryDirectory();
        const databasePath = path.join(directory, "users.sqlite");
        createUsersDatabase(databasePath);

        const result = runProvisioning(databasePath, "OWNER@example.test");

        expect(result.status).toBe(0);
        const database = new DatabaseSync(databasePath);
        expect(database.prepare("SELECT email, role FROM users ORDER BY email").all()).toEqual([
            { email: "attendee@example.test", role: "user" },
            { email: "owner@example.test", role: "admin" }
        ]);
        database.close();
    });

    it("does not create a database or account when the configured database is absent", () => {
        const directory = createTemporaryDirectory();
        const missingDatabasePath = path.join(directory, "missing.sqlite");

        const result = runProvisioning(missingDatabasePath, "owner@example.test");

        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/database file does not exist/i);
        expect(existsSync(missingDatabasePath)).toBe(false);
    });

    it("refuses to promote an email that is not already registered", () => {
        const directory = createTemporaryDirectory();
        const databasePath = path.join(directory, "users.sqlite");
        createUsersDatabase(databasePath);

        const result = runProvisioning(databasePath, "missing@example.test");

        expect(result.status).toBe(1);
        expect(result.stderr).toMatch(/no registered user account/i);
        const database = new DatabaseSync(databasePath);
        expect(database.prepare("SELECT COUNT(*) AS count FROM users").get())
            .toEqual({ count: 2 });
        expect(database.prepare("SELECT role FROM users WHERE email = ?")
            .get("owner@example.test")).toEqual({ role: "user" });
        database.close();
    });
});
