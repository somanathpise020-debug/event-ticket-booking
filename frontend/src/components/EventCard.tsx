import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../services/api";
import type { Booking, Event } from "../types/api";
import { formatDateTime, formatMoney, getBookingTotal, hasEventStarted } from "../utils/format";
import { Notice } from "./Notice";

interface EventCardProps {
  event: Event;
  onBooked?: (booking: Booking) => void;
}

export function EventCard({ event, onBooked }: EventCardProps) {
  const { user } = useAuth();
  const [quantity, setQuantity] = useState(1);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const started = hasEventStarted(event.dateTime);
  const unavailable = started || event.availableSeats <= 0;
  const quantityValid = Number.isSafeInteger(quantity) && quantity > 0;

  async function submitBooking(eventForm: FormEvent<HTMLFormElement>) {
    eventForm.preventDefault();
    if (!quantityValid || quantity > event.availableSeats || unavailable) {
      setError("Choose a valid quantity within the available seats.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const createdBooking = await api.bookEvent(event.id, quantity);
      setBooking(createdBooking);
      onBooked?.(createdBooking);
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Booking could not be completed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
      <div className="flex items-start justify-between gap-4 bg-gradient-to-br from-violet-50 to-mint p-5">
        <div>
          <span className="inline-flex rounded-full bg-white/80 px-3 py-1 text-xs font-bold uppercase tracking-wide text-violet-800">
            {event.category}
          </span>
          <h2 className="mt-4 text-xl font-bold leading-tight text-ink">{event.name}</h2>
        </div>
        <span className="shrink-0 rounded-xl bg-white px-3 py-2 text-sm font-bold text-ink">
          {formatMoney(event.ticketPrice)}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <dl className="grid gap-3 text-sm text-slate-600">
          <div className="flex gap-2">
            <dt className="font-semibold text-slate-800">When</dt>
            <dd>{formatDateTime(event.dateTime)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="font-semibold text-slate-800">Where</dt>
            <dd>{event.venue}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="font-semibold text-slate-800">Seats</dt>
            <dd>{event.availableSeats > 0 ? `${event.availableSeats} available` : "Sold out"}</dd>
          </div>
        </dl>

        <div className="mt-auto pt-5">
          {error && <div className="mb-3"><Notice tone="error">{error}</Notice></div>}
          {booking && (
            <div className="mb-3">
              <Notice tone="success">
                Booking confirmed: {booking.quantity} ticket{booking.quantity === 1 ? "" : "s"} for{" "}
                {formatMoney(booking.totalPrice)}. View it in{" "}
                <Link className="font-bold underline" to="/bookings">My bookings</Link>.
              </Notice>
            </div>
          )}
          {user ? (
            <form className="flex flex-wrap items-end gap-3" onSubmit={submitBooking}>
              <label className="min-w-24 flex-1 text-sm font-semibold text-slate-700">
                Tickets
                <input
                  className="form-input mt-1"
                  disabled={unavailable || submitting || Boolean(booking)}
                  max={event.availableSeats}
                  min={1}
                  onChange={(change) => setQuantity(
                    change.currentTarget.value === "" ? 0 : Number(change.currentTarget.value)
                  )}
                  type="number"
                  value={quantity}
                />
              </label>
              <button
                className="button-primary flex-1"
                disabled={unavailable || submitting || Boolean(booking) || !quantityValid || quantity > event.availableSeats}
                type="submit"
              >
                {submitting ? "Booking…" : unavailable ? (started ? "Event started" : "Sold out") : "Book tickets"}
              </button>
            </form>
          ) : (
            <Link className="button-primary block text-center" to="/login">Sign in to book</Link>
          )}
          {user && quantityValid && !unavailable && (
            <p className="mt-3 text-right text-sm text-slate-500">
              Total: <span className="font-bold text-ink">{formatMoney(getBookingTotal(event.ticketPrice, quantity))}</span>
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
