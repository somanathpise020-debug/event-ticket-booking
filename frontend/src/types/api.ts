export type UserRole = "user" | "admin";

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
}

export interface RegisteredUser {
  id: number;
  email: string;
  role: "user";
}

export interface Event {
  id: number;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: number;
  availableSeats: number;
}

export type EventInput = Omit<Event, "id">;
export type EventUpdate = Partial<EventInput>;

export interface Booking {
  id: number;
  userId?: number;
  eventId: number;
  eventName?: string;
  eventVenue?: string;
  eventCategory?: string;
  eventDateTime?: string;
  quantity: number;
  totalPrice: number;
  bookedAt: string;
  status: "confirmed" | "cancelled";
}

export interface RegisterResponse {
  user: RegisteredUser;
}

export interface LoginResponse {
  token: string;
}

export interface ApiMessage {
  message: string;
}
