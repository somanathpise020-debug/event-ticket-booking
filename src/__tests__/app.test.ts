
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../app";

describe("Event Ticket Booking API", () => {
    it("should return a welcome message", async () => {
        const response = await request(app).get("/");

        expect(response.status).toBe(200);

        expect(response.body).toEqual({
            message: "Event Ticket Booking API is running successfully!"
        });
    });
});
