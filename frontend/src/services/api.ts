import {
  getStoredToken,
  notifyAuthenticationExpired
} from "./authStorage";
import type {
  ApiMessage,
  Booking,
  Event,
  EventInput,
  EventUpdate,
  LoginResponse,
  RegisterResponse
} from "../types/api";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "/api")
  .trim()
  .replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  authenticated?: boolean;
}

async function request<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const authenticated = options.authenticated !== false;
  const token = authenticated ? getStoredToken() : null;
  const headers = new Headers({ Accept: "application/json" });

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
  const responseText = await response.text();
  let responseBody: unknown;

  if (responseText.length > 0) {
    try {
      responseBody = JSON.parse(responseText) as unknown;
    } catch (error) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
      responseBody = responseText;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && token) {
      notifyAuthenticationExpired();
    }

    const body = typeof responseBody === "object" && responseBody !== null
      ? responseBody as Record<string, unknown>
      : undefined;
    const message = typeof body?.error === "string"
      ? body.error
      : typeof body?.message === "string"
        ? body.message
        : typeof responseBody === "string" && responseBody.length > 0
          ? responseBody
          : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }

  return responseBody as T;
}

export const api = {
  register(email: string, password: string): Promise<RegisterResponse> {
    return request("/auth/register", {
      method: "POST",
      body: { email, password },
      authenticated: false
    });
  },

  login(email: string, password: string): Promise<LoginResponse> {
    return request("/auth/login", {
      method: "POST",
      body: { email, password },
      authenticated: false
    });
  },

  getEvents(): Promise<Event[]> {
    return request("/events", { authenticated: false });
  },

  searchEvents(filters: URLSearchParams): Promise<Event[]> {
    const query = filters.toString();
    return request(`/events/search${query ? `?${query}` : ""}`, {
      authenticated: false
    });
  },

  bookEvent(eventId: number, quantity: number): Promise<Booking> {
    return request(`/events/${eventId}/book`, {
      method: "POST",
      body: { quantity }
    });
  },

  getMyBookings(): Promise<Booking[]> {
    return request("/bookings/me");
  },

  cancelBooking(bookingId: number): Promise<Booking> {
    return request(`/bookings/${bookingId}/cancel`, { method: "POST" });
  },

  createEvent(event: EventInput): Promise<Event> {
    return request("/events", { method: "POST", body: event });
  },

  updateEvent(eventId: number, updates: EventUpdate): Promise<Event> {
    return request(`/events/${eventId}`, { method: "PUT", body: updates });
  },

  deleteEvent(eventId: number): Promise<ApiMessage> {
    return request(`/events/${eventId}`, { method: "DELETE" });
  },

  addSeats(eventId: number, quantity: number): Promise<Event> {
    return request(`/events/${eventId}/add-seats`, {
      method: "POST",
      body: { quantity }
    });
  }
};
