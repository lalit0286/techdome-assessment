"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext } from "react";
import { ROLE_LABEL, type Role } from "@/lib/config";
import type { SessionUser } from "@/lib/session";
import { post } from "./api";
import { useApi } from "./hooks";

const NAV: Record<Role, [string, string][]> = {
  FRONT_OFFICE: [["/front-office", "Front office"], ["/queue", "Queue board"]],
  OPTOMETRIST: [["/queue", "Queue board"]],
  DOCTOR: [["/queue", "Queue board"]],
  COUNSELOR: [["/counselor", "Counselling"], ["/queue", "Queue board"]],
  BILLING: [["/billing", "Billing"], ["/queue", "Queue board"]],
  ADMIN: [
    ["/admin/services", "Service master"],
    ["/admin/rates", "Rate list"],
    ["/admin/masters/complaints", "Complaints"],
    ["/admin/masters/medicines", "Medicines"],
    ["/queue", "Queue board"],
  ],
};

const UserCtx = createContext<SessionUser | null>(null);
export const useUser = () => useContext(UserCtx);

export function AppShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  const { data } = useApi<{ user: SessionUser }>("/api/me");
  const user = data?.user ?? null;
  const path = usePathname();
  return (
    <UserCtx.Provider value={user}>
      <header className="no-print sticky top-0 z-40 border-b border-line bg-white">
        <div className="mx-auto flex h-12 max-w-[1440px] items-center gap-6 px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold text-ink">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-primary text-xs font-bold text-white">EE</span>
            Eye EMR
          </Link>
          <nav className="flex gap-1">
            {user &&
              NAV[user.role].map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className={`rounded-md px-3 py-1.5 text-sm ${path.startsWith(href) ? "bg-primary-soft font-medium text-primary-dark" : "text-muted hover:text-ink"}`}
                >
                  {label}
                </Link>
              ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {user && (
              <>
                <span className="text-muted">
                  {user.name} · <span className="font-medium text-ink">{ROLE_LABEL[user.role]}</span>
                </span>
                <button
                  className="btn-ghost h-8"
                  onClick={async () => {
                    await post("/api/auth/logout");
                    window.location.href = "/login";
                  }}
                >
                  Log out
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className={`mx-auto ${wide ? "max-w-[1440px]" : "max-w-[1280px]"} px-4 py-4`}>{user ? children : null}</main>
    </UserCtx.Provider>
  );
}
