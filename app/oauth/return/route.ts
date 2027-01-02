// Optional HTTPS callback bridge for providers requiring an HTTPS redirect.
// Return only the authorization response to this machine's fixed studio URL.
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const url = new URL("http://127.0.0.1:3000/oauth");
  const result = new URLSearchParams();
  for (const key of ["state", "code", "error"])
    if (params.has(key)) result.set(key, params.get(key)!);
  url.hash = result.toString();
  return new Response(null, {
    status: 303,
    headers: {
      Location: url.href,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
