// Device flow for the dedicated, zero-scope GitHub OAuth App.
import { setTimeout as wait } from "node:timers/promises";
const [name, version, commit] = process.argv.slice(2);
const client = process.env.GITHUB_CLIENT_ID;
const base = new URL(process.env.MOIL_REGISTRY);
if (base.protocol !== "https:" || base.pathname.replace(/\/$/, "") !== "/v1" ||
    base.username || base.password || base.search || base.hash || !client ||
    !/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(name ?? "") ||
    !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version ?? "") || !/^[a-f0-9]{40}$/.test(commit ?? ""))
  throw new Error("Set GITHUB_CLIENT_ID and MOIL_REGISTRY=https://host/v1, then pass name version commit");

async function github(endpoint, params) {
  const response = await fetch("https://github.com/login/" + endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/json" },
    body: new URLSearchParams({ client_id: client, ...params }),
  });
  if (!response.ok) throw new Error("GitHub login unavailable");
  return response.json();
}

const device = await github("device/code", {});
if (!device.device_code || !device.user_code || !device.expires_in) throw new Error("Device flow unavailable");
console.log("Open https://github.com/login/device and enter " + device.user_code);
const expiry = Date.now() + device.expires_in * 1000;
let interval = device.interval || 5;
let token;
while (Date.now() < expiry) {
  await wait(interval * 1000);
  const auth = await github("oauth/access_token", {
    device_code: device.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  if (auth.error === "slow_down") { interval += 5; continue; }
  if (auth.error === "authorization_pending") continue;
  if (!auth.access_token || auth.scope) throw new Error("Expected a dedicated GitHub token without scopes");
  token = auth.access_token;
  break;
}
if (!token) throw new Error("Device code expired");
const response = await fetch(base.origin + "/v1/publish/" + name + "/" + version + "/" + commit, {
  method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
  headers: { Authorization: "Bearer " + token },
});
if (response.status !== 202) throw new Error("Publication request failed (" + response.status + ")");
console.log("Queued for review at " + base.origin + ". No public release has been made.");
