import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { getJwtSecret } from "../config/auth.js";
import { parseCredentials } from "../services/credentials.js";

function session(user) {
    const token = jwt.sign({ sub: user.id }, getJwtSecret(), { expiresIn: "1h" });
    return { token, user };
}

export async function signup(req, res) {
    const credentials = parseCredentials(req.body, true);
    if (!credentials) return res.status(400).json({ error: "Invalid name, email or password" });

    const user = await User.create(credentials);
    res.status(201).json(session(user));
}

export async function login(req, res) {
    const credentials = parseCredentials(req.body);
    if (!credentials) return res.status(400).json({ error: "Invalid email or password format" });

    const user = await User.findOne({ email: credentials.email }).select("+password");
    if (!user || !await bcrypt.compare(credentials.password, user.password)) {
        return res.status(401).json({ error: "Invalid credentials" });
    }
    res.json(session(user));
}
