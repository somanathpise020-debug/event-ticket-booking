"use strict";

require("dotenv/config");

const { existsSync } = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

function fail(message) {
    console.error(message);
    process.exitCode = 1;
}

function main() {
    const email = process.argv[2]?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fail("Usage: npm run admin:promote -- <registered-user-email>");
        return;
    }

    const configuredPath = process.env.EVENT_TICKET_DB_PATH
        ?? path.join(process.cwd(), "data", "event-ticket-booking.sqlite");
    if (configuredPath === ":memory:") {
        fail("Admin provisioning requires the persistent SQLite database file.");
        return;
    }

    const databasePath = path.resolve(configuredPath);
    if (!existsSync(databasePath)) {
        fail(`SQLite database file does not exist: ${databasePath}`);
        return;
    }

    let database;
    try {
        database = new DatabaseSync(databasePath);
        const usersTable = database.prepare(`
            SELECT name
            FROM sqlite_master
            WHERE type = 'table' AND name = 'users'
        `).get();
        if (!usersTable) {
            fail("The configured SQLite database does not contain a users table.");
            return;
        }

        const account = database.prepare(
            "SELECT role FROM users WHERE email = ?"
        ).get(email);
        if (!account) {
            fail("No registered User account matches that email.");
            return;
        }
        if (account.role === "admin") {
            console.log("The account already has the Admin role.");
            return;
        }
        if (account.role !== "user") {
            fail("The account has an unsupported role and was not changed.");
            return;
        }

        database.exec("BEGIN IMMEDIATE");
        try {
            const result = database.prepare(`
                UPDATE users
                SET role = 'admin'
                WHERE email = ? AND role = 'user'
            `).run(email);
            if (Number(result.changes) !== 1) {
                throw new Error("The account role changed before provisioning completed.");
            }
            database.exec("COMMIT");
        } catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }

        console.log("Admin role granted to the existing account.");
    } catch (error) {
        fail(error instanceof Error
            ? `Admin provisioning failed: ${error.message}`
            : "Admin provisioning failed.");
    } finally {
        database?.close();
    }
}

main();
