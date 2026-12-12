import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hasJwtSecret } from "../auth/jwt";

describe("publishable environment example", () => {
    it("uses a JWT secret placeholder that fails the backend length validation", () => {
        const environmentExample = readFileSync(
            path.resolve(process.cwd(), ".env.example"),
            "utf8"
        );
        const secret = /^JWT_SECRET=(.*)$/m.exec(environmentExample)?.[1];

        expect(secret).toMatch(/change|generate|replace/i);
        expect(hasJwtSecret(secret)).toBe(false);
    });
});
