import { ArrowRight, RotateCcw } from "lucide-react";
const issues = {
  401: ["Session expired", "Sign in again to reopen your private workspace."],
  403: [
    "Access restricted",
    "Confirm your email, then try again. You can also sign in with another account.",
  ],
  404: [
    "Page not found",
    "This link may have changed. Return to Relay to find your workflows.",
  ],
  500: [
    "Something went wrong",
    "Relay couldn't display this page. Try opening it again.",
  ],
  503: [
    "Workspace unavailable",
    "We couldn't reach your workspace. Check your connection and make sure the Relay API is running.",
  ],
};
export function Problem({
  code,
  retry,
  exit,
}: {
  code: keyof typeof issues;
  retry?: () => void;
  exit?: () => void;
}) {
  const [title, detail] = issues[code];
  return (
    <main className="auth">
      <section className="loginCard problem" role="alert">
        <div className="brand">
          <b className="logo">
            <u />
            <u />
            <u />
          </b>
          Relay
        </div>
        <div className="signal" aria-hidden="true">
          <i />
          <strong>{code}</strong>
          <i />
        </div>
        <h1>{title}</h1>
        <p>{detail}</p>
        {retry && (
          <button className="primary" onClick={retry}>
            <RotateCcw />
            Try again
          </button>
        )}
        {exit ? (
          <button className={retry ? "alternate" : "primary"} onClick={exit}>
            {code === 401 ? "Sign in again" : "Switch account"}
            <ArrowRight />
          </button>
        ) : (
          <a className={retry ? "alternate" : "primary"} href="/">
            Return to Relay
            <ArrowRight size={17} />
          </a>
        )}
      </section>
    </main>
  );
}
