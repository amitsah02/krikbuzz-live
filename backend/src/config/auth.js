export function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret.trim()) < 32) {
        throw new Error("JWT_SECRET must contain at least 32 bytes");
    }
    return secret;
}
