/** Called by team_smoke.py with in-memory fixture tokens over stdin. */
import { readFileSync } from "node:fs";
import { createAlphaClient } from "./alpha_client.mjs";

const data = JSON.parse(readFileSync(0, "utf8"));
const client = createAlphaClient({ baseUrl: data.url, serviceToken: data.serviceToken });
const [step, target] = process.argv.slice(2);
try {
  let result;
  if (step === "signal") result = await client.submitEvent(data.event);
  else if (step === "goal") result = await client.goal(data.token, target);
  else if (step === "explanation") result = await client.explanation(data.token, target);
  else if (step === "offers") result = await client.offers(data.token);
  else if (step === "entitlements") result = await client.entitlements(data.subject);
  else if (step === "accept") result = await client.acceptOffer(data.token, target, data.consent);
  else throw new Error("Unknown smoke action");
  console.log(JSON.stringify({ status: 200, result }));
} catch (error) {
  if (!error.status) throw error;
  console.log(JSON.stringify({ status: error.status }));
}
