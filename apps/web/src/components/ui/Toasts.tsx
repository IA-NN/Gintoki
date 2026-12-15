"use client";

import { useOffice } from "@/lib/store";

export function Toasts() {
  const toasts = useOffice((s) => s.toasts);
  const dismiss = useOffice((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed right-3 top-3 z-50 flex w-[320px] max-w-[calc(100vw-24px)] flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto rounded-xl px-3.5 py-2.5 text-left text-sm text-white shadow-lg ${t.tone === "error" ? "bg-red-700" : t.tone === "success" ? "bg-emerald-700" : "bg-ink"}`}
        >
          {t.text}
        </button>
      ))}
    </div>
  );
}
