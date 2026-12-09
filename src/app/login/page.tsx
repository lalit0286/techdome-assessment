"use client";
import { useState } from "react";
import { post } from "@/components/api";
import { ErrorBox } from "@/components/ui";

const USERS = [
  ["frontoffice", "Front office"],
  ["optom", "Optometrist"],
  ["arjun", "Doctor · Dr. Arjun Rao"],
  ["meera", "Doctor · Dr. Meera Iyer"],
  ["counselor", "Counselor"],
  ["billing", "Billing"],
  ["admin", "Admin"],
];

export default function Login() {
  const [username, setU] = useState("frontoffice");
  const [password, setP] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form
        className="card w-full max-w-sm space-y-4 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            const r = await post<{ home: string }>("/api/auth/login", { username, password });
            window.location.href = r.home;
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-md bg-primary text-sm font-bold text-white">EE</span>
          <div>
            <div className="font-semibold">Techdome Eye EMR</div>
            <div className="text-xs text-muted">Outpatient day · synthetic data</div>
          </div>
        </div>
        <label className="block">
          <span className="label">User</span>
          <input className="input" list="users" value={username} onChange={(e) => setU(e.target.value)} autoComplete="username" />
          <datalist id="users">
            {USERS.map(([u, l]) => (
              <option key={u} value={u}>
                {l}
              </option>
            ))}
          </datalist>
        </label>
        <label className="block">
          <span className="label">Password</span>
          <input className="input" type="password" value={password} onChange={(e) => setP(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
        <ErrorBox error={err} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="text-xs text-muted">Users: {USERS.map(([u]) => u).join(", ")}. Password is set by SEED_PASSWORD.</p>
      </form>
    </div>
  );
}
