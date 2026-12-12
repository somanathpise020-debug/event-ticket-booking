// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { storeToken } from "../services/authStorage";

function makeToken(): string {
  const claims = {
    sub: "7",
    email: "attendee@example.test",
    role: "user",
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600
  };
  const payload = window.btoa(JSON.stringify(claims))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `header.${payload}.invalid-signature`;
}

function ProtectedRequestProbe() {
  const { user } = useAuth();
  const [message, setMessage] = useState("");

  useEffect(() => {
    void api.getMyBookings().catch((error: Error) => setMessage(error.message));
  }, []);

  return (
    <div>
      <p>{user ? "Signed in" : "Signed out"}</p>
      {message && <p>{message}</p>}
    </div>
  );
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("clears the session when the backend rejects an authenticated token", async () => {
  storeToken(makeToken());
  const fetchMock = vi.fn().mockResolvedValue(new Response(
    JSON.stringify({ error: "Invalid or expired token" }),
    { status: 401, headers: { "Content-Type": "application/json" } }
  ));
  vi.stubGlobal("fetch", fetchMock);

  render(
    <AuthProvider>
      <ProtectedRequestProbe />
    </AuthProvider>
  );

  expect(await screen.findByText("Signed out")).toBeTruthy();
  expect(await screen.findByText("Invalid or expired token")).toBeTruthy();
  expect(window.sessionStorage.getItem("event-ticket-booking-token")).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
