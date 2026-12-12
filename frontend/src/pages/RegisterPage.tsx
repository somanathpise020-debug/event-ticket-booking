import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Notice } from "../components/Notice";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../services/api";

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate replace to="/" />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await register(email.trim(), password);
      navigate("/login", {
        replace: true,
        state: { registered: true, email: response.email }
      });
    } catch (requestError) {
      setError(requestError instanceof ApiError
        ? requestError.message
        : "Registration failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:grid-cols-2">
      <div className="order-2 bg-gradient-to-br from-violet-100 to-mint p-8 text-ink md:order-1 sm:p-10">
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-violet-800">Join the crowd</p>
        <h1 className="mt-4 text-3xl font-black">Make your plans official.</h1>
        <p className="mt-4 leading-relaxed text-slate-700">
          Create an account to book tickets and keep all your event details in one place.
        </p>
      </div>
      <div className="order-1 p-8 md:order-2 sm:p-10">
        <h2 className="text-2xl font-bold text-ink">Create your account</h2>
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
              autoComplete="new-password"
              className="form-input"
              minLength={8}
              onChange={(change) => setPassword(change.currentTarget.value)}
              required
              type="password"
              value={password}
            />
          </label>
          <label className="field-label">
            Confirm password
            <input
              autoComplete="new-password"
              className="form-input"
              onChange={(change) => setConfirmPassword(change.currentTarget.value)}
              required
              type="password"
              value={confirmPassword}
            />
          </label>
          <button className="button-primary w-full" disabled={submitting} type="submit">
            {submitting ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="mt-6 text-sm text-slate-600">
          Already registered? <Link className="font-bold text-accent hover:underline" to="/login">Log in</Link>
        </p>
      </div>
    </div>
  );
}
