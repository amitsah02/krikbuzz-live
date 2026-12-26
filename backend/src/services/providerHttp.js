export class BlockedPrompt extends Error {}

// The message is always our own short text, never the provider's reply, so it is safe to log.
export class AiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

// A temporary failure. "local" means our own limit refused the call before it was sent.
export class Unavailable extends AiError {
    constructor(status, retryAt, daily = false, local = false) {
        const limit = local ? "local limit" : "HTTP " + status;
        super(daily ? limit + ", daily allowance used up" : local ? "local limit for this minute"
            : status === 408 ? "timed out" : status === 0 ? "no connection" : limit, status);
        this.retryAt = retryAt;
        this.daily = daily;
        this.local = local;
    }
}

export function parseReply(text) {
    try { return JSON.parse(text); }
    catch { throw new AiError("reply is not valid JSON"); }
}

export const pacificDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" });

// Find the next Pacific midnight, including the two daylight-saving transitions.
export function nextPacificDay(now) {
    let low = now, high = now + 26 * 3600000;
    while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        if (pacificDay.format(mid) === pacificDay.format(now)) low = mid;
        else high = mid;
    }
    return high;
}

function retryTime(value, now) {
    if (!value) return 0;
    if (/^\d+(\.\d+)?$/.test(value)) return now + Math.ceil(Number(value) * 1000);
    return Date.parse(value) || 0;
}

async function httpError(response, provider) {
    const { status, headers } = response;
    if (![408, 429].includes(status) && status < 500) return new AiError("HTTP " + status, status);
    const now = Date.now();
    const error = (await response.json().catch(() => null))?.error;
    const details = Array.isArray(error?.details) ? error.details : [];
    // Inspect only for classification. Never forward or persist the upstream body.
    const daily = status === 429 && (/per[ _-]?day|\b[rt]pd\b|daily quota/i.test(
        [error?.message, ...details.flatMap(d => d?.violations?.map?.(v => v.quotaId) ?? [])].join(" "))
        || headers.get("x-ratelimit-remaining-requests") === "0");
    const delay = details.find(d => typeof d?.retryDelay === "string")?.retryDelay;
    let retryAt = Math.max(retryTime(headers.get("retry-after"), now),
        retryTime(delay?.replace(/s$/, ""), now));
    if (daily && provider === "gemini") {
        // The reset can come a little late. Just after midnight, try again soon instead of losing a whole day.
        const justReset = pacificDay.format(now - 900000) !== pacificDay.format(now);
        retryAt = Math.max(retryAt, justReset ? now + 900000 : nextPacificDay(now));
    }
    if (retryAt <= now) retryAt = now + (daily ? 86400000 : status === 429 ? 60000 : 0);
    return new Unavailable(status, retryAt, daily);
}

export async function postJson(config, url, headers, body) {
    let response;
    try {
        response = await fetch(url, {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(config.timeout),
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify(body)
        });
        if (!response.ok) throw await httpError(response, config.provider);
        return { result: await response.json(), headers: response.headers };
    } catch (error) {
        if (error.name === "TimeoutError" || error.name === "AbortError") throw new Unavailable(408);
        // A reply that broke off halfway counts like a timeout, because the provider had already done the work.
        if (error instanceof TypeError) throw new Unavailable(response ? 408 : 0);
        if (error instanceof AiError) throw error;
        throw new AiError("unreadable reply");
    }
}
