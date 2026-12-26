import { gemini } from "./gemini.js";
import { groq } from "./groq.js";
import { reserve } from "./aiQuota.js";
import { AiError, Unavailable } from "./providerHttp.js";

// Most important first. Each feature leaves some daily requests for the ones before it.
const features = ["moderation", "ask", "commentary"];

// Groq counts requests separately for each model. Giving commentary its own model means it
// cannot use up the daily requests that chat moderation and questions depend on.
// The larger model writes commentary, because the smaller one often mixed up batter and bowler.
const defaultModels = {
    groq: { moderation: "openai/gpt-oss-20b", ask: "openai/gpt-oss-20b", commentary: "openai/gpt-oss-120b" },
    gemini: { moderation: "gemini-4-hydrogen", ask: "gemini-4-hydrogen", commentary: "gemini-4-hydrogen" }
};

function route(provider, task) {
    if (provider !== "gemini" && provider !== "groq") throw new AiError("unknown provider name");
    const prefix = provider.toUpperCase();
    const key = process.env[prefix + "_API_KEY"]?.trim();
    const model = process.env[`${prefix}_${task.toUpperCase()}_MODEL`] || process.env[prefix + "_MODEL"] || defaultModels[provider][task];
    const timeout = Number(process.env[prefix + "_TIMEOUT_MS"] || (provider === "groq" ? 8000 : 10000));
    const pattern = provider === "groq" ? /^[a-z0-9][a-z0-9._/-]{0,127}$/i : /^gemini-[a-z0-9.-]+$/;
    if (!pattern.test(model) || !Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
        throw new AiError("invalid model name or timeout");
    }
    return { provider, model, prefix, key, timeout, task };
}

// The feature's own provider first, then its backup. If they are the same, the main provider is the backup.
function providerNames(task) {
    const main = process.env.AI_PROVIDER || "gemini";
    const primary = process.env[`AI_${task.toUpperCase()}_PROVIDER`] || main;
    const backup = process.env.AI_FALLBACK_PROVIDER;
    return [...new Set([primary, backup, backup && main].filter(Boolean))].slice(0, 2);
}

function providers(task) {
    return providerNames(task).flatMap((name, index) => {
        try {
            const config = route(name, task);
            return config.key ? [config] : [];
        } catch (error) {
            // A typo in the optional backup must not switch off a working primary.
            if (index === 0) throw error;
            return [];
        }
    });
}

// More important features that draw on the same provider and model as this one.
function sharedWith({ task, provider, model }) {
    return features.slice(0, features.indexOf(task)).filter(other =>
        hasProvider(other) && providers(other).some(config => config.provider === provider && config.model === model));
}

export function hasProvider(task) {
    try { return providers(task).length > 0; }
    catch { return false; }
}

// One line per feature for the startup log. Never shows a key or repeats an invalid setting.
export function describeProviders() {
    return features.map(task => {
        if (!hasProvider(task)) return `AI ${task}: off. Check the provider name, model, timeout and key in .env.`;
        return `AI ${task}: ` + providerNames(task).map(name => {
            try {
                const { model, key } = route(name, task);
                return key ? `${name} ${model}` : `${name} skipped (no API key)`;
            } catch (error) {
                return `backup skipped (${error.message})`;
            }
        }).join(", then ");
    }).join("\n");
}

export async function generateJson(task, instruction, data, schema, beforeAttempt) {
    let failure;
    const routes = providers(task);
    // Leave time for the API to reply before the browser's 20 second timeout.
    const deadline = Date.now() + 18000;
    for (const [index, config] of routes.entries()) {
        let quota;
        try {
            if (routes.length > 1 && task !== "commentary") {
                const remaining = deadline - Date.now();
                if (remaining <= 0) break;
                config.timeout = Math.min(config.timeout, remaining);
            }
            quota = await reserve({ ...config, sharedWith: sharedWith(config) });
            if (beforeAttempt && !await beforeAttempt()) {
                await quota.cancel();
                throw new AiError("COMMENTARY_DAILY_REQUESTS reached");
            }
            const adapter = config.provider === "groq" ? groq : gemini;
            const result = await adapter(config, instruction, data, schema);
            await quota.finish(result).catch(() => console.warn("AI usage reconciliation unavailable"));
            return { value: result.value, provider: config.provider, model: config.model };
        } catch (error) {
            // No connection, a refused key or a rate limit: the provider did no work, so do not count it.
            if (quota && error.status !== 408 && error.status < 500) await quota.cancel();
            // No switching on safety decisions, bad credentials, invalid JSON or schema errors.
            if (!(error instanceof Unavailable)) throw error;
            await quota?.pause(error);
            if (!failure || (error.retryAt ?? 0) < (failure.retryAt ?? 0)) failure = error;
            // Our own limits keep requests free for chat. The next provider is chat's backup, so leave that alone too.
            if (error.local) break;
            if (routes[index + 1]) console.warn(`AI ${task}: ${config.provider} ${error.message}, trying ${routes[index + 1].provider}`);
        }
    }
    throw failure ?? new AiError("no API key set");
}

// Only our own messages are safe to log. Others could quote a user's text or a key.
export function failureReason(error) {
    return error instanceof AiError ? error.message : "unexpected error";
}
