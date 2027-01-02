import { memo, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, Copy, Check } from "lucide-react";
import Markdown from "react-markdown";

export function useConsoleSize(open: boolean, expand: (v: boolean) => void) {
  const [height, size] = useState(30);
  const [full, maximize] = useState(false);
  const drag = useRef<{ y: number; height: number; total: number } | null>(
    null,
  );
  useEffect(() => {
    try {
      const n = Number(localStorage.getItem("relay.console"));
      if (n >= 15 && n <= 90) size(n);
    } catch {}
  }, []);
  function resize(n: number) {
    const value = Math.round(Math.max(15, Math.min(90, n)));
    size(value);
    maximize(false);
    expand(true);
    try {
      localStorage.setItem("relay.console", String(value));
    } catch {}
  }
  function toggle() {
    maximize(!full);
    expand(true);
  }
  const grip = (
    <div
      className="grip"
      role="separator"
      tabIndex={0}
      aria-label="Resize console"
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={open ? (full ? 100 : height) : 0}
      title="Drag to resize · Double-click to maximize or restore"
      onDoubleClick={toggle}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const panel = e.currentTarget.parentElement!;
        drag.current = {
          y: e.clientY,
          height: panel.offsetHeight,
          total: panel.parentElement!.clientHeight,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onPointerMove={(e) => {
        const d = drag.current;
        if (
          d &&
          e.currentTarget.hasPointerCapture(e.pointerId) &&
          Math.abs(d.y - e.clientY) > 2
        )
          resize((100 * (d.height + d.y - e.clientY)) / d.total);
      }}
      onKeyDown={(e) => {
        if (!["ArrowUp", "ArrowDown", "Home", "End", "Enter"].includes(e.key))
          return;
        e.preventDefault();
        if (e.key === "Home") {
          maximize(false);
          expand(false);
        } else if (e.key === "End") {
          expand(true);
          maximize(true);
        } else if (e.key === "Enter") toggle();
        else
          resize(
            (open ? (full ? 100 : height) : 10) +
              (e.key === "ArrowUp" ? 5 : -5),
          );
      }}
    />
  );
  const button = open && (
    <button
      title={full ? "Restore console" : "Maximize console"}
      onClick={toggle}
    >
      {full ? <Minimize2 /> : <Maximize2 />}
    </button>
  );
  return {
    grip,
    button,
    style: {
      height: open
        ? full
          ? "100%"
          : "clamp(128px, " + height + "%, 90%)"
        : "54px",
    },
    full: full && open,
    maximize: () => {
      maximize(true);
      expand(true);
    },
    enlarge: () => {
      if (height < 50) resize(55);
    },
    restore: () => maximize(false),
  };
}

export const Output = memo(function Output({
  name,
  time,
  text,
}: {
  name: string;
  time: number;
  text: string;
}) {
  const [copied, set] = useState("");
  useEffect(() => {
    if (copied) {
      const t = setTimeout(() => set(""), 1800);
      return () => clearTimeout(t);
    }
  }, [copied]);
  return (
    <div className="answer">
      <div className="answerHead">
        <strong>{name}</strong>
        <time>{new Date(time).toLocaleTimeString("en-GB")}</time>
        <button
          title="Copy output"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              set("Copied");
            } catch {
              set("Select text to copy");
            }
          }}
        >
          {copied === "Copied" ? <Check /> : <Copy />}
          {copied || "Copy"}
        </button>
      </div>
      <div className="prose">
        <Markdown
          components={{
            img: ({ alt }) => <span>{alt}</span>,
            a: ({ href, children }) =>
              href && /^https?:\/\//i.test(href) ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              ) : (
                <span>{children}</span>
              ),
          }}
        >
          {text}
        </Markdown>
      </div>
    </div>
  );
});
