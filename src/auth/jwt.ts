import { createHmac, timingSafeEqual } from "node:crypto";

export type UserRole = "user" | "admin";

export interface AuthTokenClaims {
    sub: string;
    email: string;
    role: UserRole;
    iat: number;
    exp: number;
}

const TOKEN_LIFETIME_SECONDS = 60 * 60;
const MIN_SECRET_BYTES = 32;

export function hasJwtSecret(secret: string | undefined): secret is string {
    return secret !== undefined && Buffer.byteLength(secret, "utf8") >= MIN_SECRET_BYTES;
}

export function signAuthToken(
    userId: number,
    email: string,
    role: UserRole,
    secret: string
): string {
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }))
        .toString("base64url");
    const payload = Buffer.from(JSON.stringify({
        sub: String(userId),
        email,
        role,
        iat: issuedAt,
        exp: issuedAt + TOKEN_LIFETIME_SECONDS
    })).toString("base64url");
    const unsignedToken = `${header}.${payload}`;
    const signature = createHmac("sha256", secret)
        .update(unsignedToken)
        .digest("base64url");

    return `${unsignedToken}.${signature}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTokenSegment(segment: string): unknown {
    try {
        return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    } catch (error) {
        if (error instanceof SyntaxError) {
            return undefined;
        }
        throw error;
    }
}

export function verifyAuthToken(
    token: string,
    secret: string | undefined,
    now = Math.floor(Date.now() / 1000)
): AuthTokenClaims | undefined {
    if (!hasJwtSecret(secret)) {
        return undefined;
    }

    const segments = token.split(".");
    if (
        segments.length !== 3 ||
        segments.some((segment) => !/^[A-Za-z0-9_-]+$/.test(segment))
    ) {
        return undefined;
    }

    const [encodedHeader, encodedPayload, encodedSignature] = segments;
    const expectedSignature = createHmac("sha256", secret)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest();
    const suppliedSignature = Buffer.from(encodedSignature, "base64url");

    if (
        suppliedSignature.length !== expectedSignature.length ||
        !timingSafeEqual(suppliedSignature, expectedSignature)
    ) {
        return undefined;
    }

    const header = parseTokenSegment(encodedHeader);
    const claims = parseTokenSegment(encodedPayload);

    if (
        !isRecord(header) ||
        header.alg !== "HS256" ||
        header.typ !== "JWT" ||
        !isRecord(claims)
    ) {
        return undefined;
    }

    const { sub, email, role, iat, exp } = claims;
    if (
        typeof sub !== "string" ||
        !/^[1-9]\d*$/.test(sub) ||
        typeof email !== "string" ||
        email.length === 0 ||
        (role !== "user" && role !== "admin") ||
        typeof iat !== "number" ||
        !Number.isSafeInteger(iat) ||
        typeof exp !== "number" ||
        !Number.isSafeInteger(exp) ||
        exp <= now ||
        exp <= iat ||
        iat > now + 60
    ) {
        return undefined;
    }

    return { sub, email, role, iat, exp };
}
