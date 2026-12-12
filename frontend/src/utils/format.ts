export function formatMoney(amount: number): string {
  const currencyCode = import.meta.env.VITE_CURRENCY?.trim().toUpperCase();
  if (!currencyCode) {
    return new Intl.NumberFormat(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  }
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw new Error("VITE_CURRENCY must be a valid ISO 4217 currency code.");
  }

  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currencyCode
    }).format(amount);
  } catch (error) {
    if (error instanceof RangeError) {
      throw new Error("VITE_CURRENCY must be a valid ISO 4217 currency code.");
    }
    throw error;
  }
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
}

export function hasEventStarted(value: string): boolean {
  const timestamp = Date.parse(value);
  return !Number.isFinite(timestamp) || timestamp <= Date.now();
}

export function getBookingTotal(ticketPrice: number, quantity: number): number {
  if (!Number.isFinite(ticketPrice) || ticketPrice < 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new RangeError("A valid ticket price and positive integer quantity are required.");
  }
  const [coefficient, exponentText] = ticketPrice.toString().toLowerCase().split("e");
  const [integerPart, fractionalPart = ""] = coefficient.split(".");
  const exponent = exponentText === undefined ? 0 : Number(exponentText);
  const centsShift = exponent - fractionalPart.length + 2;
  const amount = BigInt(`${integerPart}${fractionalPart}`) * BigInt(quantity);
  const cents = centsShift >= 0
    ? amount * (10n ** BigInt(centsShift))
    : (amount + (10n ** BigInt(-centsShift)) / 2n) / (10n ** BigInt(-centsShift));
  return Number(cents) / 100;
}
