import type { ReactNode } from "react";

interface NoticeProps {
  children: ReactNode;
  tone?: "error" | "success" | "info";
}

export function Notice({ children, tone = "info" }: NoticeProps) {
  const styles = {
    error: "border-rose-200 bg-rose-50 text-rose-800",
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    info: "border-violet-200 bg-violet-50 text-violet-900"
  };

  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm ${styles[tone]}`}
      role={tone === "error" ? "alert" : "status"}
      aria-live="polite"
    >
      {children}
    </div>
  );
}
