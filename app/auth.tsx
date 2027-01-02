"use client";
import { useState, useEffect, ReactNode, FormEvent } from "react";
import { Problem } from "./problem";
import * as Popover from "@radix-ui/react-popover";
import { createClient, User } from "@supabase/supabase-js";
import { ArrowRight, LogOut, Eye, EyeOff } from "lucide-react";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const client =
  url && key
    ? createClient(url, key, {
        auth: {
          detectSessionInUrl:
            typeof window === "undefined" ||
            window.location.pathname !== "/oauth",
        },
      })
    : null;
export function signedFetch(uid: string) {
  return async (input: string, init: RequestInit = {}) => {
    const session = (await client?.auth.getSession())?.data.session;
    if (!session)
      window.dispatchEvent(new CustomEvent("relay-access", { detail: 401 }));
    if (!session || session.user.id !== uid) throw Error("Sign in again");
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + session.access_token);
    const res = await fetch(input, { ...init, headers, cache: "no-store" });
    if (
      [401, 403].includes(res.status) &&
      (await client?.auth.getSession())?.data.session?.access_token ===
        session.access_token
    )
      window.dispatchEvent(
        new CustomEvent("relay-access", { detail: res.status }),
      );
    return res;
  };
}
export function Account({ user }: { user: User }) {
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  return (
    <Popover.Root>
      <Popover.Trigger className="user" title="Account" aria-label="Account">
        {user.email?.slice(0, 2).toUpperCase()}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="accountMenu"
          side="top"
          align="start"
          sideOffset={10}
          collisionPadding={10}
          aria-label="Account"
        >
          <small>Signed in as</small>
          <strong>{user.email}</strong>
          <button
            disabled={busy}
            onClick={async () => {
              lock(true);
              try {
                const result = await client?.auth.signOut({ scope: "local" });
                if (result?.error) throw result.error;
              } catch {
                warn("Could not sign out. Try again.");
              } finally {
                lock(false);
              }
            }}
          >
            <LogOut />
            {busy ? "Signing out..." : "Sign out"}
          </button>
          {error && <p role="alert">{error}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function Auth({ children }: { children: (user: User) => ReactNode }) {
  const [issue, setIssue] = useState<401 | 403 | null>(null);
  const [user, setUser] = useState<User | null>(null),
    [loading, load] = useState(true),
    [signup, mode] = useState(false),
    [busy, lock] = useState(false),
    [visible, reveal] = useState(false),
    [notice, note] = useState(""),
    [error, warn] = useState("");
  useEffect(() => {
    if (!client) return;
    function access(event: Event) {
      setIssue((event as CustomEvent).detail);
    }
    window.addEventListener("relay-access", access);
    const { data } = client.auth.onAuthStateChange((_, session) => {
      if (session) {
        mode(false);
        note("");
        warn("");
        reveal(false);
      }
      if (!session) setIssue(null);
      setUser(session?.user ?? null);
      load(false);
    });
    return () => {
      window.removeEventListener("relay-access", access);
      data.subscription.unsubscribe();
    };
  }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!client) return;
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim(),
      password = String(form.get("password"));
    lock(true);
    warn("");
    note("");
    try {
      if (signup) {
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          mode(false);
          note("Check your inbox. Confirm your email, then sign in here.");
        }
      } else {
        const { error } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
    } catch (err: any) {
      warn(err.message || "Unable to sign in. Try again.");
    } finally {
      lock(false);
    }
  }
  if (issue && user)
    return (
      <Problem
        code={issue}
        retry={issue === 403 ? () => setIssue(null) : undefined}
        exit={async () => {
          try {
            const result = await client?.auth.signOut({ scope: "local" });
            if (result?.error) throw result.error;
          } catch {
            warn(
              "Could not end the session. Check your connection and try again.",
            );
          } finally {
            setUser(null);
            setIssue(null);
          }
        }}
      />
    );
  if (user) return children(user);
  return (
    <main className="auth">
      <section className="loginCard">
        <div className="brand">
          <b className="logo">
            <u />
            <u />
            <u />
          </b>
          Relay
        </div>
        {!client ? (
          <p>Configure the Supabase project URL and publishable key.</p>
        ) : loading ? (
          <p>Checking session…</p>
        ) : (
          <>
            <h1>{signup ? "Create your account" : "Welcome back"}</h1>
            <p>
              {signup
                ? "Build your first workflow in a private workspace."
                : "Sign in to your workflow studio."}
            </p>
            <form onSubmit={submit}>
              <label>
                Email
                <input
                  autoComplete="email"
                  type="email"
                  name="email"
                  placeholder="you@company.com"
                  required
                />
              </label>
              <label htmlFor="password">Password</label>
              <div className="pass">
                <input
                  id="password"
                  type={visible ? "text" : "password"}
                  name="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                  required
                  minLength={signup ? 8 : 1}
                  placeholder={
                    signup ? "At least 8 characters" : "Your password"
                  }
                />
                <button
                  type="button"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => reveal(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
              {notice && <p role="status">{notice}</p>}
              <button className="primary" disabled={busy}>
                {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
                <ArrowRight />
              </button>
            </form>
            <div className="switch">
              {signup ? "Already have an account?" : "New to Relay?"}
              <button
                disabled={busy}
                onClick={() => {
                  mode(!signup);
                  note("");
                  warn("");
                }}
              >
                {signup ? "Sign in" : "Sign up"}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
