import { useCallback, useEffect, useState } from "react";
import { EventCard } from "../components/EventCard";
import { EventSearchForm, type EventFilters } from "../components/EventSearchForm";
import { Notice } from "../components/Notice";
import { api, ApiError } from "../services/api";
import type { Booking, Event } from "../types/api";

function toSearchParams(filters: EventFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      params.set(key, value);
    }
  }
  return params;
}

export function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadUpcomingEvents = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setEvents(await api.getEvents());
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Events could not be loaded. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUpcomingEvents();
  }, [loadUpcomingEvents]);

  async function search(filters: EventFilters) {
    const params = toSearchParams(filters);
    if (params.size === 0) {
      await loadUpcomingEvents();
      return;
    }

    setLoading(true);
    setError("");
    try {
      setEvents(await api.searchEvents(params));
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Your search could not be completed. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-3xl bg-ink px-6 py-10 text-white sm:px-10 sm:py-14">
        <p className="mb-3 text-sm font-bold uppercase tracking-[0.2em] text-violet-200">Find your next moment</p>
        <h1 className="max-w-3xl text-4xl font-black leading-tight sm:text-5xl">
          Good nights start with a ticket.
        </h1>
        <p className="mt-4 max-w-2xl text-base text-slate-300 sm:text-lg">
          Discover live music, local culture, and the experiences worth sharing.
        </p>
      </section>

      <section aria-labelledby="search-heading" className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-ink" id="search-heading">Find an event</h2>
          <p className="mt-1 text-sm text-slate-500">Combine any filters to narrow down upcoming events.</p>
        </div>
        <EventSearchForm
          onReset={() => void loadUpcomingEvents()}
          onSearch={(filters) => void search(filters)}
        />
      </section>

      <section aria-labelledby="events-heading" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-accent">The good stuff</p>
            <h2 className="mt-1 text-2xl font-black text-ink" id="events-heading">Upcoming events</h2>
          </div>
          {!loading && !error && <p className="text-sm text-slate-500">{events.length} event{events.length === 1 ? "" : "s"}</p>}
        </div>

        {loading && <p className="py-8 text-center text-slate-500" role="status">Loading events…</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {!loading && !error && events.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <h3 className="text-lg font-bold text-ink">No events found</h3>
            <p className="mt-2 text-sm text-slate-500">Try another search or check back soon for new events.</p>
          </div>
        )}
        {!loading && !error && events.length > 0 && (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {events.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                onBooked={(booking: Booking) => {
                  setEvents((current) => current.map((listedEvent) =>
                    listedEvent.id === event.id
                      ? { ...listedEvent, availableSeats: listedEvent.availableSeats - booking.quantity }
                      : listedEvent
                  ));
                }}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
