import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function signOut() {
    logout();
    navigate("/");
  }

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-full px-3 py-2 text-sm font-medium transition ${
      isActive ? "bg-violet-100 text-violet-800" : "text-slate-600 hover:bg-slate-100"
    }`;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link className="flex items-center gap-2 font-black tracking-tight text-ink" to="/">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-lg text-white">G</span>
            <span>Gather<span className="text-accent">.</span></span>
          </Link>
          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1">
            <NavLink className={navClass} end to="/">Events</NavLink>
            {user && <NavLink className={navClass} to="/bookings">My bookings</NavLink>}
            {user?.role === "admin" && <NavLink className={navClass} to="/admin">Admin</NavLink>}
            {!user ? (
              <>
                <NavLink className={navClass} to="/login">Log in</NavLink>
                <Link
                  className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700"
                  to="/register"
                >
                  Create account
                </Link>
              </>
            ) : (
              <button
                className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                onClick={signOut}
                type="button"
              >
                Sign out
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>Make room for a good time.</p>
          <p>© {new Date().getFullYear()} Gather Events</p>
        </div>
      </footer>
    </div>
  );
}
