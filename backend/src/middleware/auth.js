import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { getJwtSecret } from "../config/auth.js";
import User from "../models/User.js";

export async function authenticate(req, res, next) {
    const token = req.get("Authorization")?.match(/^Bearer +(\S+)$/i)?.[1];
    const unauthorized = () => res.status(401).json({ error: "Unauthorized" });
    if (!token) return unauthorized();

    const secret = getJwtSecret();
    let payload;
    try {
        payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch {
        return unauthorized();
    }
    if (!Number.isFinite(payload.exp) || !mongoose.isObjectIdOrHexString(payload.sub)) {
        return unauthorized();
    }

    req.user = await User.findById(payload.sub);
    if (!req.user) return unauthorized();
    next();
}

export function authorize(...roles) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: "Unauthorized" });
        if (!roles.includes(req.user.role)) return res.status(403).json({ error: "Forbidden" });
        next();
    };
}
