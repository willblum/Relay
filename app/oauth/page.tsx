"use client";
import { useEffect, useRef, useState } from "react";
import { Auth, signedFetch } from "../auth";
function Complete({ uid }: { uid: string }) {
  const started = useRef(false);
  const [message, set] = useState("Connecting account…");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(
      location.search || location.hash.slice(1),
    );
    history.replaceState(null, "", "/oauth");
    if (!params.has("code")) {
      set("Connection cancelled.");
      return;
    }
    signedFetch(uid)("http://127.0.0.1:8014/oauth/finish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state: params.get("state"),
        code: params.get("code"),
      }),
    })
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json()).detail);
        localStorage.setItem("relay-linked", String(Date.now()));
        set("Connected. You can close this tab.");
      })
      .catch((e) => set(e.message));
  }, [uid]);
  return (
    <main className="auth">
      <section className="loginCard problem">
        <div className="brand">Relay</div>
        <h1>{message}</h1>
        <a href="/" className="primary">
          Return to Relay
        </a>
      </section>
    </main>
  );
}
export default function OAuth() {
  return <Auth>{(user) => <Complete uid={user.id} />}</Auth>;
}
