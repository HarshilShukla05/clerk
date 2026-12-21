import { ClerkError } from "./canonical";
import { getUser } from "./db";
import { configured, connect, eligible, enabled, fleetStatus, linkFor } from "./discomp";
import type { Env } from "./env";
import { esc, page } from "./pages";
import { sameOrigin, sessionUserId } from "./session";

// discomp has no return link to apps yet, so the page tells the user to come back here.
const join = "https://discomp.cloud/join";
const machinesPage = "https://discomp.cloud/machines";

export async function ownPage(env: Env, request: Request) {
  const render = (content: string, status = 200) =>
    page(
      "Run Clerk on your computer",
      `<a href="/account">Your account</a><h1>Run Clerk on your computer</h1>${content}`,
      status,
      { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
    );
  if (!configured(env)) return render("<p>Private Fleet is not available yet.</p>", 503);
  const uid = await sessionUserId(env, request);
  const user = uid && (await getUser(env, uid));
  if (!user) return new Response(null, { status: 302, headers: { Location: "/login?next=own", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  if (!enabled(env, user)) return render("<p>Private Fleet is not available yet.</p>", 503);
  const disconnect =
    '<form method="post" action="/own"><button class="btn ghost" name="action" value="disconnect">Disconnect and delete private transcripts</button></form>';
  try {
    if (request.method === "POST") {
      if (!sameOrigin(request, env.PUBLIC_URL)) return render("<p>Invalid request origin.</p>", 403);
      const form = await request.formData();
      if (form.get("action") === "disconnect") {
        await env.DB.prepare("DELETE FROM discomp_links WHERE user_id=?1").bind(user.id).run();
      } else if (form.get("action") === "connect") {
        await connect(env, user, String(form.get("key") ?? "").trim());
      } else return render("<p>Invalid request.</p>", 400);
      return new Response(null, { status: 303, headers: { Location: "/own" } });
    }
    const link = await linkFor(env, user);
    const intro = `<p>Signed in as ${esc(user.email)}. Jobs on your computer have no monthly limit. Your plan’s video length limit still applies. Private transcripts stay in your account.</p>
      <p>If no machine can run a new job, Clerk uses its shared service. That counts against your monthly limit.</p>`;
    if (!link)
      return render(
        intro +
          `<div class="card"><h2>Connect Discomp</h2>
      <ol>
      <li>Open <a href="${esc(join)}" target="_blank" rel="noreferrer">discomp.cloud/join</a> and sign in with Google, <b>with this same Google account</b>.</li>
      <li>Accept the Private Fleet agreement and connect the computer you want Clerk to use. Use a Linux computer. Discomp jobs use its CPU. Macs and GPUs are not supported yet.</li>
      <li>On <a href="${esc(machinesPage)}" target="_blank" rel="noreferrer">discomp.cloud/machines</a>, press <b>Allow internet jobs</b> for that computer. Clerk needs it to download the video.</li>
      <li>Under <b>API keys</b>, create a key just for Clerk. It is shown once. Come back here and paste it below.</li>
      </ol>
      <p class="mute">Videos download through your own internet connection. The key grants general Discomp consumer access, including permission to run jobs on your fleet and read job results. Clerk stores it encrypted and only runs transcript jobs with it. You can revoke it in Discomp at any time.</p>
      <form method="post" action="/own"><label>Discomp API key <input name="key" type="password" autocomplete="off" required maxlength="51"></label>
      <p><button class="btn" name="action" value="connect">Allow Clerk to run jobs on your machines</button></p></form></div>`,
      );
    const fleet = await fleetStatus(env, user, link);
    const machines = fleet.nodes
      .map((n) => {
        const status = !n.online
          ? "offline"
          : eligible(n, env.DISCOMP_IMAGE!)
            ? "online and ready"
            : !n.internet_available
              ? `online, but internet jobs are off. Press Allow internet jobs for it on <a href="${esc(machinesPage)}" target="_blank" rel="noreferrer">discomp.cloud/machines</a>. Mac computers cannot run internet jobs yet`
              : "online, but busy or too small right now: Clerk needs 2 free CPUs, 4 GB of memory and 8 GB of disk";
        // status is our own fixed text; only the machine name comes from Discomp.
        return `<li>${esc(n.name)} is ${status}.</li>`;
      })
      .join("");
    return render(
      intro +
        (machines
          ? `<ul>${machines}</ul><a href="/own">Refresh status</a>`
          : `<p><a class="btn" href="${esc(join)}">Connect a machine</a></p>`) +
        disconnect,
    );
  } catch (error) {
    const detail = error instanceof ClerkError ? error.message : "Cannot check your Discomp connection. Try again.";
    return render(
      `<p>${esc(detail)}</p><a href="/own">Try again</a>` + (request.method === "GET" ? disconnect : ""),
      400,
    );
  }
}
