import type { RequestHandler } from "express";
import { hasJwtSecret, verifyAuthToken, type AuthTokenClaims } from "../auth/jwt";

declare global {
    namespace Express {
        interface Request {
            authUser?: AuthTokenClaims;
        }
    }
}

export const authenticateToken: RequestHandler = (req, res, next) => {
    const authorization = req.get("authorization");
    const bearerToken = /^Bearer\s+([^\s]+)$/i.exec(authorization ?? "")?.[1];

    if (!bearerToken) {
        return res.status(401).json({ error: "Authentication required" });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!hasJwtSecret(jwtSecret)) {
        return res.status(500).json({ error: "Authentication is not configured" });
    }

    const authUser = verifyAuthToken(bearerToken, jwtSecret);
    if (!authUser) {
        return res.status(401).json({ error: "Invalid or expired token" });
    }

    req.authUser = authUser;
    return next();
};

export const requireAdmin: RequestHandler = (req, res, next) => {
    if (!req.authUser) {
        return res.status(401).json({ error: "Authentication required" });
    }

    if (req.authUser.role !== "admin") {
        return res.status(403).json({ error: "Admin access required" });
    }

    return next();
};
