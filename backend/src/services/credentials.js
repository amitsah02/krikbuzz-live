function validEmail(email) {
    const parts = email.split("@");
    if (parts.length !== 2 || email.length > 254) return false;
    const [local, domain] = parts;
    if (local.length > 64 || !local.split(".").every(part => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/.test(part))) {
        return false;
    }
    const labels = domain.split(".");
    return labels.length >= 2 && /^[a-z]{2,63}$/.test(labels.at(-1)) &&
        labels.every(label => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

export function parseCredentials(body, requireName = false) {
    const { email, password, name } = body ?? {};
    if (typeof email !== "string" || typeof password !== "string") return null;

    const normalized = email.trim().toLowerCase();
    if (!validEmail(normalized)) return null;
    if (Buffer.byteLength(password) > 72 || [...password].length < 8 || !password.trim()) return null;

    const credentials = { email: normalized, password };
    if (requireName) {
        if (typeof name !== "string" || !name.trim()) return null;
        credentials.name = name.trim();
    }
    return credentials;
}
