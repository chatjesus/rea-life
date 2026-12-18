// Cloudflare Worker for rea-life docs — serves clean Markdown twins to AI agents
// sending `Accept: text/markdown` (inspired by morluto/rea/website/worker.mjs).

function prefersMarkdown(accept) {
  const ranges = (accept ?? "")
    .toLowerCase()
    .split(",")
    .map((range) => {
      const [type, ...params] = range.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const q = qParam === undefined ? 1 : Number(qParam.slice(2));
      return { type: type.trim(), q: q >= 0 && q <= 1 ? q : 0 };
    });
  const best = (types) => {
    const hits = ranges.filter((r) => types.includes(r.type));
    return hits.length ? Math.max(...hits.map((r) => r.q)) : 0;
  };
  const md = best(["text/markdown"]);
  return md > 0 && md > best(["text/html", "text/*", "*/*"]);
}

export default {
  async fetch(request, env) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return env.ASSETS.fetch(request);
    }
    const url = new URL(request.url);
    if (prefersMarkdown(request.headers.get("Accept"))) {
      const mdUrl = new URL(url);
      mdUrl.pathname = url.pathname.endsWith("/")
        ? `${url.pathname}index.md`
        : url.pathname.replace(/\.html$/, ".md");
      const mdResp = await env.ASSETS.fetch(new Request(mdUrl, request));
      if (mdResp.ok) {
        const headers = new Headers(mdResp.headers);
        headers.set("Content-Type", "text/markdown; charset=utf-8");
        headers.set("Vary", "Accept");
        return new Response(mdResp.body, { status: mdResp.status, headers });
      }
    }
    const resp = await env.ASSETS.fetch(request);
    const headers = new Headers(resp.headers);
    headers.set("Vary", "Accept");
    headers.append("Link", `</index.md>; rel="alternate"; type="text/markdown"`);
    return new Response(resp.body, { status: resp.status, headers });
  },
};
