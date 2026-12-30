export const releases = "https://github.com/resarytrew/bookworm/releases";
const stable = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function stableVersion(tag: unknown) {
  if (typeof tag !== "string" || tag.length > 64) return "";
  return stable.exec(tag)?.slice(1).join(".") ?? "";
}

// Only stable upstream releases are offered. A stable version succeeds its own prerelease.
export function newer(tag: string, installed: string) {
  const [base] = installed.split("+");
  const current = stableVersion(base.split("-")[0]);
  const candidate = stableVersion(tag);
  if (!candidate || !current) return false;
  const parts = current.split(".");
  for (const [i, n] of candidate.split(".").entries()) {
    if (n !== parts[i]) return n.length === parts[i].length ? n > parts[i] : n.length > parts[i].length;
  }
  return base.includes("-");
}

// Fixed document only. No application data, URL parameters or user input are interpolated.
// Sandbox without allow-same-origin gives the request an opaque Origin even on an intranet.
const probe = `<!doctype html><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; connect-src https://api.github.com">
<script>
addEventListener("message", async event => {
  if (event.source !== parent || !event.ports[0] || self.origin !== "null") return;
  const port = event.ports[0];
  try {
    const response = await fetch("https://api.github.com/repos/resarytrew/bookworm/releases/latest", {
      credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store"
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (data.draft || data.prerelease || typeof data.tag_name !== "string" || data.tag_name.length > 64) throw Error();
    port.postMessage(data.tag_name);
  } catch { port.postMessage(null); }
}, { once: true });
</script>`;

export function latestRelease(signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const frame = document.createElement("iframe");
    if (signal.aborted || !("sandbox" in frame) || !("srcdoc" in frame)) return reject(new Error("Unavailable"));
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.srcdoc = probe;
    const channel = new MessageChannel();
    const cancel = () => finish(null);
    const timer = setTimeout(cancel, 10000);
    function finish(tag: unknown) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      channel.port1.close();
      frame.remove();
      if (typeof tag === "string" && stableVersion(tag)) resolve(tag);
      else reject(new Error("Release unavailable"));
    }
    channel.port1.onmessage = e => finish(e.data);
    frame.onload = () => {
      frame.onload = null;
      // An opaque origin requires "*". The port carries no private data.
      frame.contentWindow?.postMessage(null, "*", [channel.port2]);
    };
    signal.addEventListener("abort", cancel, { once: true });
    document.body.append(frame);
  });
}

export const day = 86400000;
export const due = (last: number, now: number) => !last || now < last || now - last >= day;
