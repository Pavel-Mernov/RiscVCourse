/** Server-side Alpha client. Pass a verified subject from Alpha's own authenticated context. */
export function createAlphaClient({ baseUrl, serviceToken, allowInternalHttp = false, fetchImpl = fetch }) {
  const base = new URL(baseUrl ?? "http://127.0.0.1:8010");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  const team = allowInternalHttp && base.hostname === "bravo-api" && base.port === "8000";
  if (base.username || base.password || (base.protocol !== "https:" && !(base.protocol === "http:" && (local || team)))) {
    throw new Error("Use HTTPS, loopback, or the explicitly enabled Bravo Docker endpoint");
  }

  async function request(path, authorization, body) {
    const response = await fetchImpl(new URL(path, base), {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        Authorization: authorization,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw Object.assign(new Error(`Bravo returned HTTP ${response.status}`), { status: response.status });
    }
    return response.json();
  }

  function internal(path, body) {
    if (typeof serviceToken !== "string" || serviceToken.length < 32) {
      throw new Error("Set INTERNAL_SERVICE_TOKEN for Alpha server calls");
    }
    return request(path, `Service ${serviceToken}`, body);
  }

  function buyer(path, accessToken, body) {
    if (!accessToken) throw new Error("A verified Keycloak access token is required");
    return request(path, `Bearer ${accessToken}`, body);
  }

  return {
    // Persist and reuse event.key when retrying after a timeout.
    submitEvent: (event) => internal("/api/internal/events/", event),
    entitlements: (subject, contestId) =>
      internal("/api/internal/licenses/entitlements/", { subject, contest_id: contestId }),
    changeSeat: (orderId, change) =>
      internal(`/api/internal/licenses/${encodeURIComponent(orderId)}/seats/`, change),
    offers: (accessToken) => buyer("/api/offers/", accessToken),
    goal: (accessToken, id) => buyer(`/api/goals/${encodeURIComponent(id)}/`, accessToken),
    explanation: (accessToken, id) => buyer(`/api/goals/${encodeURIComponent(id)}/explanation/`, accessToken),
    order: (accessToken, id) => buyer(`/api/orders/${encodeURIComponent(id)}/`, accessToken),
    licenses: (accessToken) => buyer("/api/licenses/", accessToken),
    acceptOffer: (accessToken, id, consent) => buyer(`/api/offers/${encodeURIComponent(id)}/accept/`, accessToken, consent),
  };
}
