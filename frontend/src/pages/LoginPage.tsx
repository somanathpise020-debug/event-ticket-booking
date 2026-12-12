import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Notice } from "../components/Notice";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";

interface LoginLocationState {
  from?: {
    pathname?: string;
  };
  registered?: boolean;
  email?: string;
}

export function LoginPage() {
  const { user, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as LoginLocationState | null;
  const [email, setEmail] = useState(state?.email ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate replace to={user.role === "admin" ? "/admin" : "/"} />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(state?.from?.pathname ?? "/", { replace: true });
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : requestError instanceof Error
          ? requestError.message
          : "Sign-in failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:grid-cols-2">
      <div className="bg-ink p-8 text-white sm:p-10">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-violet-200">Welcome back</p>
        <h1 className="mt-4 text-3xl font-black">Your next great night is waiting.</h1>
        <p className="mt-4 leading-relaxed text-slate-300">
          Sign in to book tickets, keep track of your plans, and manage your events.
        </p>
      </div>
      <div className="p-8 sm:p-10">
        <h2 className="text-2xl font-bold text-ink">Log in</h2>
        {state?.registered && (
          <div className="mt-4"><Notice tone="success">Account created. Sign in to continue.</Notice></div>
        )}
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <label className="field-label">
            Email address
            <input
              autoComplete="email"
              className="form-input"
              onChange={(change) => setEmail(change.currentTarget.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="field-label">
            Password
            <input
              autoComplete="current-password"
              className="form-input"
              onChange={(change) => setPassword(change.currentTarget.value)}
              required
              type="password"
              value={password}
            />
          </label>
          <button className="button-primary w-full" disabled={submitting} type="submit">
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="mt-6 text-sm text-slate-600">
          New to Gather? <Link className="font-bold text-accent hover:underline" to="/register">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
