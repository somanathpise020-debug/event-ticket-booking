import type { FormEvent } from "react";

export interface EventFilters {
  name: string;
  venue: string;
  category: string;
  date: string;
  minPrice: string;
  maxPrice: string;
}

interface EventSearchFormProps {
  onSearch(filters: EventFilters): void;
  onReset(): void;
}

const emptyFilters: EventFilters = {
  name: "",
  venue: "",
  category: "",
  date: "",
  minPrice: "",
  maxPrice: ""
};

export function EventSearchForm({ onSearch, onReset }: EventSearchFormProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    onSearch({
      name: String(formData.get("name") ?? "").trim(),
      venue: String(formData.get("venue") ?? "").trim(),
      category: String(formData.get("category") ?? "").trim(),
      date: String(formData.get("date") ?? ""),
      minPrice: String(formData.get("minPrice") ?? ""),
      maxPrice: String(formData.get("maxPrice") ?? "")
    });
  }

  function reset() {
    onReset();
  }

  return (
    <form className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="field-label">
          Event name
          <input className="form-input" name="name" placeholder="Jazz in the Park" />
        </label>
        <label className="field-label">
          Venue
          <input className="form-input" name="venue" placeholder="City or venue" />
        </label>
        <label className="field-label">
          Category
          <input className="form-input" name="category" placeholder="Music, theatre…" />
        </label>
        <label className="field-label">
          Date
          <input className="form-input" name="date" type="date" />
        </label>
        <label className="field-label">
          Minimum price
          <input className="form-input" min="0" name="minPrice" placeholder="0.00" step="0.01" type="number" />
        </label>
        <label className="field-label">
          Maximum price
          <input className="form-input" min="0" name="maxPrice" placeholder="100.00" step="0.01" type="number" />
        </label>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button className="button-primary" type="submit">Search events</button>
        <button className="button-secondary" onClick={reset} type="reset">Clear filters</button>
      </div>
    </form>
  );
}

export { emptyFilters };
