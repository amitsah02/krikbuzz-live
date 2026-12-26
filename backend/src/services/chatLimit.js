const attempts = new Map();
const windowMs = 10000;

// Reserve synchronously before moderation so simultaneous requests share the same budget.
export function reserveAttempt(userId) {
    const now = Date.now();
    const recent = (attempts.get(userId) ?? []).filter(time => time > now - windowMs);
    if (recent.length >= 5) return Math.ceil((recent[0] + windowMs - now) / 1000);
    recent.push(now);
    attempts.set(userId, recent);
    setTimeout(() => {
        if (attempts.get(userId) === recent) attempts.delete(userId);
    }, windowMs).unref();
    return 0;
}
