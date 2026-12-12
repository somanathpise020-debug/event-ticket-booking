import type { RequestHandler } from "express";

const allowedMethods = "GET, POST, PUT, DELETE, OPTIONS";
const allowedHeaders = "Authorization, Content-Type";

export const corsMiddleware: RequestHandler = (req, res, next) => {
    const origin = req.get("Origin");
    if (!origin) {
        return next();
    }

    const allowedOrigins = (process.env.CORS_ORIGINS ?? "")
        .split(",")
        .map((configuredOrigin) => configuredOrigin.trim())
        .filter((configuredOrigin) => configuredOrigin.length > 0);

    if (!allowedOrigins.includes(origin)) {
        if (req.method === "OPTIONS") {
            return res.sendStatus(403);
        }
        return next();
    }

    res.vary("Origin");
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Methods", allowedMethods);
    res.set("Access-Control-Allow-Headers", allowedHeaders);

    if (req.method === "OPTIONS") {
        return res.sendStatus(204);
    }

    return next();
};
