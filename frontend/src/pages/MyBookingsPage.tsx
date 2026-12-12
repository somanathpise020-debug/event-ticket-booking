import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Notice } from "../components/Notice";
import { api, ApiError } from "../services/api";
import type { Booking } from "../types/api";
import { formatDateTime, formatMoney, hasEventStarted } from "../utils/format";

export function MyBookingsPage() {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setBookings(await api.getMyBookings());
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Your bookings could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  async function cancel(booking: Booking) {
    if (!window.confirm(`Cancel your booking for ${booking.eventName ?? "this event"}?`)) {
      return;
    }

    setError("");
    setMessage("");
    try {
      const updatedBooking = await api.cancelBooking(booking.id);
      setBookings((current) => current.map((item) =>
        item.id === updatedBooking.id ? { ...item, ...updatedBooking } : item
      ));
      setMessage("Booking cancelled. Your ticket quantity has been returned to the event.");
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "The booking could not be cancelled.");
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-accent">Your plans</p>
        <h1 className="mt-1 text-3xl font-black text-ink">My bookings</h1>
        <p className="mt-2 text-slate-600">Your confirmed tickets and past event bookings, all together.</p>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {loading && <p className="py-8 text-center text-slate-500" role="status">Loading your bookings…</p>}
      {!loading && !error && bookings.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <h2 className="text-lg font-bold text-ink">No bookings yet</h2>
          <p className="mt-2 text-sm text-slate-500">Find an event and your tickets will show up here.</p>
          <Link className="button-primary mt-5 inline-flex" to="/">Explore events</Link>
        </div>
      )}
      {!loading && bookings.length > 0 && (
        <div className="grid gap-4">
          {bookings.map((booking) => {
            const canCancel = booking.status === "confirmed" &&
              booking.eventDateTime !== undefined &&
              !hasEventStarted(booking.eventDateTime);
            return (
              <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" key={booking.id}>
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl font-bold text-ink">{booking.eventName ?? `Event #${booking.eventId}`}</h2>
                      <span className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
                        booking.status === "confirmed"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}>
                        {booking.status}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-600">
                      {booking.eventCategory && <span>{booking.eventCategory} · </span>}
                      {booking.eventVenue ?? "Venue unavailable"}
                    </p>
                    <dl className="mt-4 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                      <div><dt className="inline font-semibold text-slate-800">Event: </dt><dd className="inline">{booking.eventDateTime ? formatDateTime(booking.eventDateTime) : "Unavailable"}</dd></div>
                      <div><dt className="inline font-semibold text-slate-800">Booked: </dt><dd className="inline">{formatDateTime(booking.bookedAt)}</dd></div>
                      <div><dt className="inline font-semibold text-slate-800">Tickets: </dt><dd className="inline">{booking.quantity}</dd></div>
                      <div><dt className="inline font-semibold text-slate-800">Paid: </dt><dd className="inline">{formatMoney(booking.totalPrice)}</dd></div>
                    </dl>
                  </div>
                  {canCancel && (
                    <button
                      className="button-danger shrink-0"
                      onClick={() => void cancel(booking)}
                      type="button"
                    >
                      Cancel booking
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
