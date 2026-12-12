// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatMoney } from "../utils/format";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("currency display", () => {
  it("uses a currency-neutral number format when no currency is configured", () => {
    vi.stubEnv("VITE_CURRENCY", "");
    const expected = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(1234.5);

    expect(formatMoney(1234.5)).toBe(expected);
  });

  it("formats prices and totals using the configured currency", () => {
    vi.stubEnv("VITE_CURRENCY", "CAD");
    const expected = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "CAD"
    }).format(1234.5);

    expect(formatMoney(1234.5)).toBe(expected);
  });

  it("rejects an invalid configured currency code", () => {
    vi.stubEnv("VITE_CURRENCY", "not-a-currency");

    expect(() => formatMoney(12)).toThrow(/VITE_CURRENCY/);
  });
});
