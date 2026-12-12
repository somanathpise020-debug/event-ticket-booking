
import express from "express";

const app = express();

app.use(express.json());

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Event Ticket Booking API is running successfully!"
    });
});

export default app;
