// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { EventCard } from "../components/EventCard";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { AdminDashboardPage } from "../pages/AdminDashboardPage";
import { LoginPage } from "../pages/LoginPage";
import { MyBookingsPage } from "../pages/MyBookingsPage";
import { RegisterPage } from "../pages/RegisterPage";
import { api } from "../services/api";
import { storeToken } from "../services/authStorage";
import type { Booking, Event } from "../types/api";

const futureDate = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const eventFixture: Event = {
  id: 21,
  eventCode: "NIGHT-21",
  name: "Evening at the Hall",
  venue: "Central Hall",
  category: "Music",
  dateTime: futureDate,
  ticketPrice: 12.5,
  availableSeats: 8
};
const bookingFixture: Booking = {
  id: 42,
  userId: 7,
  eventId: eventFixture.id,
  eventName: eventFixture.name,
  eventVenue: eventFixture.venue,
  eventCategory: eventFixture.category,
  eventDateTime: futureDate,
  quantity: 2,
  totalPrice: 25,
  bookedAt: new Date().toISOString(),
  status: "confirmed"
};

function makeToken(role: "user" | "admin", exp = Math.floor(Date.now() / 1000) + 3600): string {
  const claims = {
    sub: "7",
    email: "attendee@example.test",
    role,
    iat: Math.floor(Date.now() / 1000),
    exp
  };
  const payload = window.btoa(JSON.stringify(claims))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `header.${payload}.signature`;
}

function AuthStatus() {
  const { user } = useAuth();
  return <p>{user ? `Signed in: ${user.role}` : "Signed out"}</p>;
}

function renderWithAuth(ui: React.ReactNode, initialPath = "/") {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </AuthProvider>
  );
}

const mockedApi = vi.hoisted(() => ({
  register: vi.fn(),
  login: vi.fn(),
  getEvents: vi.fn(),
  searchEvents: vi.fn(),
  bookEvent: vi.fn(),
  getMyBookings: vi.fn(),
  cancelBooking: vi.fn(),
  createEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
  addSeats: vi.fn()
}));

vi.mock("../services/api", () => ({
  api: mockedApi,
  ApiError: class ApiError extends Error {
    constructor(message: string, public readonly status: number) {
      super(message);
    }
  }
}));

beforeEach(() => {
  window.sessionStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("frontend user flows", () => {
  it("logs in and keeps the JWT in session-scoped storage", async () => {
    const token = makeToken("user");
    vi.mocked(api.login).mockResolvedValue({ token });

    renderWithAuth(
      <Routes>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<AuthStatus />} path="/" />
      </Routes>,
      "/login"
    );
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "attendee@example.test" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct-horse-battery" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Signed in: user")).toBeTruthy();
    expect(window.sessionStorage.getItem("event-ticket-booking-token")).toBe(token);
    expect(api.login).toHaveBeenCalledWith("attendee@example.test", "correct-horse-battery");
  });

  it("registers an account then directs the user to login without sending a role", async () => {
    vi.mocked(api.register).mockResolvedValue({
      user: { id: 7, email: "attendee@example.test", role: "user" }
    });

    renderWithAuth(
      <Routes>
        <Route element={<RegisterPage />} path="/register" />
        <Route element={<LoginPage />} path="/login" />
      </Routes>,
      "/register"
    );
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "attendee@example.test" }
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct-horse-battery" }
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "correct-horse-battery" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Account created. Sign in to continue.")).toBeTruthy();
    expect(api.register).toHaveBeenCalledWith("attendee@example.test", "correct-horse-battery");
    expect(window.sessionStorage.getItem("event-ticket-booking-token")).toBeNull();
  });

  it("rejects an expired saved token and redirects protected pages to login", async () => {
    storeToken(makeToken("user", Math.floor(Date.now() / 1000) - 60));

    renderWithAuth(
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route element={<p>Private bookings</p>} path="/bookings" />
        </Route>
        <Route element={<p>Sign-in page</p>} path="/login" />
      </Routes>,
      "/bookings"
    );

    expect(await screen.findByText("Sign-in page")).toBeTruthy();
    expect(window.sessionStorage.getItem("event-ticket-booking-token")).toBeNull();
  });

  it("books the selected ticket quantity and shows the API confirmation", async () => {
    storeToken(makeToken("user"));
    vi.mocked(api.bookEvent).mockResolvedValue(bookingFixture);

    renderWithAuth(<EventCard event={eventFixture} />);
    fireEvent.change(screen.getByLabelText("Tickets"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Book tickets" }));

    expect(await screen.findByText(/Booking confirmed: 2 tickets for/)).toBeTruthy();
    expect(api.bookEvent).toHaveBeenCalledWith(eventFixture.id, 2);
  });

  it("cancels the user's confirmed booking and updates its displayed status", async () => {
    storeToken(makeToken("user"));
    vi.mocked(api.getMyBookings).mockResolvedValue([bookingFixture]);
    vi.mocked(api.cancelBooking).mockResolvedValue({
      ...bookingFixture,
      status: "cancelled"
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);

    renderWithAuth(<MyBookingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByText("Booking cancelled. Your ticket quantity has been returned to the event.")).toBeTruthy();
    expect(screen.getByText("cancelled")).toBeTruthy();
    expect(api.cancelBooking).toHaveBeenCalledWith(bookingFixture.id);
  });

  it("allows an Admin to add seats and refreshes the event inventory", async () => {
    storeToken(makeToken("admin"));
    vi.mocked(api.getEvents).mockResolvedValue([eventFixture]);
    vi.mocked(api.addSeats).mockResolvedValue({
      ...eventFixture,
      availableSeats: 11
    });

    renderWithAuth(<AdminDashboardPage />);
    fireEvent.change(await screen.findByLabelText("Add seats"), {
      target: { value: "3" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Add inventory" }));

    expect(await screen.findByText("3 seats added to Evening at the Hall.")).toBeTruthy();
    const updatedEvent = screen.getByRole("article");
    expect(updatedEvent.textContent).toContain("12.50");
    expect(updatedEvent.textContent).toContain("11 seats");
    expect(api.addSeats).toHaveBeenCalledWith(eventFixture.id, 3);
  });

  it("prevents a normal user from entering the Admin route", async () => {
    storeToken(makeToken("user"));

    renderWithAuth(
      <Routes>
        <Route element={<ProtectedRoute adminOnly />}>
          <Route element={<p>Admin dashboard</p>} path="/admin" />
        </Route>
        <Route element={<p>Public events</p>} path="/" />
      </Routes>,
      "/admin"
    );

    expect(await screen.findByText("Public events")).toBeTruthy();
    expect(screen.queryByText("Admin dashboard")).toBeNull();
  });
});
