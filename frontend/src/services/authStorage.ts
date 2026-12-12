export const AUTH_EXPIRED_EVENT = "event-ticket:auth-expired";

const TOKEN_KEY = "event-ticket-booking-token";

export function getStoredToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function storeToken(token: string): void {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}

export function removeStoredToken(): void {
  window.sessionStorage.removeItem(TOKEN_KEY);
}

export function notifyAuthenticationExpired(): void {
  window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
}
