import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Notice } from "../components/Notice";
import { api, ApiError } from "../services/api";
import type { Event, EventInput } from "../types/api";
import { formatDateTime, formatMoney } from "../utils/format";

interface EventFormValues {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  dateTime: string;
  ticketPrice: string;
  availableSeats: string;
}

const emptyForm: EventFormValues = {
  eventCode: "",
  name: "",
  venue: "",
  category: "",
  dateTime: "",
  ticketPrice: "",
  availableSeats: "0"
};

function localDateTimeValue(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "";
  }
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

function eventToForm(event: Event): EventFormValues {
  return {
    eventCode: event.eventCode,
    name: event.name,
    venue: event.venue,
    category: event.category,
    dateTime: localDateTimeValue(event.dateTime),
    ticketPrice: String(event.ticketPrice),
    availableSeats: String(event.availableSeats)
  };
}

interface EventFormProps {
  initialEvent: Event | null;
  busy: boolean;
  onSubmit(value: EventInput): Promise<void>;
  onCancel(): void;
}

function EventForm({ initialEvent, busy, onSubmit, onCancel }: EventFormProps) {
  const [values, setValues] = useState<EventFormValues>(
    () => initialEvent ? eventToForm(initialEvent) : emptyForm
  );
  const [validationError, setValidationError] = useState("");

  function update(field: keyof EventFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError("");
    const ticketPrice = Number(values.ticketPrice);
    const availableSeats = Number(values.availableSeats);
    const startTime = new Date(values.dateTime);

    if (
      !values.eventCode.trim() ||
      !values.name.trim() ||
      !values.venue.trim() ||
      !values.category.trim() ||
      !values.dateTime ||
      !Number.isFinite(startTime.getTime()) ||
      startTime.getTime() <= Date.now() ||
      !Number.isFinite(ticketPrice) ||
      ticketPrice < 0 ||
      !Number.isSafeInteger(availableSeats) ||
      availableSeats < 0
    ) {
      setValidationError("Enter all required fields, a future event time, a non-negative price, and a non-negative whole-number seat count.");
      return;
    }

    await onSubmit({
      eventCode: values.eventCode.trim(),
      name: values.name.trim(),
      venue: values.venue.trim(),
      category: values.category.trim(),
      dateTime: startTime.toISOString(),
      ticketPrice,
      availableSeats
    });
  }

  return (
    <form className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={(event) => void submit(event)}>
      <div>
        <h2 className="text-xl font-bold text-ink">{initialEvent ? "Edit event" : "Create an event"}</h2>
        <p className="mt-1 text-sm text-slate-500">All fields are required. Event start time must be in the future.</p>
      </div>
      {validationError && <Notice tone="error">{validationError}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field-label">
          Event code
          <input className="form-input" onChange={(event) => update("eventCode", event.currentTarget.value)} required value={values.eventCode} />
        </label>
        <label className="field-label">
          Event name
          <input className="form-input" onChange={(event) => update("name", event.currentTarget.value)} required value={values.name} />
        </label>
        <label className="field-label">
          Venue
          <input className="form-input" onChange={(event) => update("venue", event.currentTarget.value)} required value={values.venue} />
        </label>
        <label className="field-label">
          Category
          <input className="form-input" onChange={(event) => update("category", event.currentTarget.value)} required value={values.category} />
        </label>
        <label className="field-label">
          Date and time
          <input
            className="form-input"
            min={localDateTimeValue(new Date().toISOString())}
            onChange={(event) => update("dateTime", event.currentTarget.value)}
            required
            type="datetime-local"
            value={values.dateTime}
          />
        </label>
        <label className="field-label">
          Ticket price
          <input className="form-input" min="0" onChange={(event) => update("ticketPrice", event.currentTarget.value)} required step="0.01" type="number" value={values.ticketPrice} />
        </label>
        <label className="field-label">
          Available seats
          <input className="form-input" min="0" onChange={(event) => update("availableSeats", event.currentTarget.value)} required step="1" type="number" value={values.availableSeats} />
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        <button className="button-primary" disabled={busy} type="submit">
          {busy ? "Saving…" : initialEvent ? "Save changes" : "Create event"}
        </button>
        {initialEvent && <button className="button-secondary" onClick={onCancel} type="button">Stop editing</button>}
      </div>
    </form>
  );
}

export function AdminDashboardPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [seatQuantities, setSeatQuantities] = useState<Record<number, string>>({});

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setEvents(await api.getEvents());
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Events could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  async function saveEvent(value: EventInput) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (editingEvent) {
        const updated = await api.updateEvent(editingEvent.id, value);
        setEvents((current) => current.map((event) => event.id === updated.id ? updated : event));
        setEditingEvent(null);
        setMessage("Event updated.");
      } else {
        const created = await api.createEvent(value);
        setEvents((current) => [...current, created].sort(
          (left, right) => Date.parse(left.dateTime) - Date.parse(right.dateTime)
        ));
        setMessage("Event created.");
      }
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "The event could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteEvent(event: Event) {
    if (!window.confirm(`Delete "${event.name}"? Events with booking history cannot be deleted.`)) {
      return;
    }
    setError("");
    setMessage("");
    try {
      const response = await api.deleteEvent(event.id);
      setEvents((current) => current.filter((listedEvent) => listedEvent.id !== event.id));
      if (editingEvent?.id === event.id) {
        setEditingEvent(null);
      }
      setMessage(response.message);
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "The event could not be deleted.");
    }
  }

  async function addSeats(event: Event) {
    const quantity = Number(seatQuantities[event.id]);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setError("Enter a positive whole number of seats to add.");
      return;
    }

    setError("");
    setMessage("");
    try {
      const updated = await api.addSeats(event.id, quantity);
      setEvents((current) => current.map((listedEvent) => listedEvent.id === updated.id ? updated : listedEvent));
      setSeatQuantities((current) => ({ ...current, [event.id]: "" }));
      setMessage(`${quantity} seat${quantity === 1 ? "" : "s"} added to ${updated.name}.`);
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Seats could not be added.");
    }
  }

  return (
    <section className="space-y-8">
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-accent">Admin workspace</p>
        <h1 className="mt-1 text-3xl font-black text-ink">Event dashboard</h1>
        <p className="mt-2 text-slate-600">Create and manage events, ticket inventory, and event details.</p>
      </div>
      {message && <Notice tone="success">{message}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <EventForm
        key={editingEvent?.id ?? "new-event"}
        busy={busy}
        initialEvent={editingEvent}
        onCancel={() => setEditingEvent(null)}
        onSubmit={saveEvent}
      />

      <section aria-labelledby="manage-events-heading" className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-ink" id="manage-events-heading">Manage upcoming events</h2>
          <p className="mt-1 text-sm text-slate-500">
            The current API lists upcoming events only, so past events are not shown here.
          </p>
        </div>
        {loading && <p className="py-5 text-slate-500" role="status">Loading events…</p>}
        {!loading && events.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No upcoming events to manage yet.
          </div>
        )}
        {!loading && events.length > 0 && (
          <div className="grid gap-4">
            {events.map((event) => (
              <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" key={event.id}>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-accent">{event.eventCode} · {event.category}</p>
                    <h3 className="mt-1 text-lg font-bold text-ink">{event.name}</h3>
                    <p className="mt-1 text-sm text-slate-600">{event.venue} · {formatDateTime(event.dateTime)}</p>
                    <p className="mt-1 text-sm text-slate-600">{formatMoney(event.ticketPrice)} per ticket · {event.availableSeats} seats</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="button-secondary" onClick={() => setEditingEvent(event)} type="button">Edit</button>
                    <button className="button-danger" onClick={() => void deleteEvent(event)} type="button">Delete</button>
                  </div>
                </div>
                <form
                  className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4"
                  onSubmit={(formEvent) => {
                    formEvent.preventDefault();
                    void addSeats(event);
                  }}
                >
                  <label className="field-label w-full max-w-xs">
                    Add seats
                    <input
                      className="form-input"
                      min="1"
                      onChange={(change) => {
                        const value = change.currentTarget.value;
                        setSeatQuantities((current) => ({
                          ...current,
                          [event.id]: value
                        }));
                      }}
                      required
                      step="1"
                      type="number"
                      value={seatQuantities[event.id] ?? ""}
                    />
                  </label>
                  <button className="button-secondary" type="submit">Add inventory</button>
                </form>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
