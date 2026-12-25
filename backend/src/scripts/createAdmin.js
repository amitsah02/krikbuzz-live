import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import User from "../models/User.js";
import { parseCredentials } from "../services/credentials.js";

const credentials = parseCredentials({
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD
}, true);

if (!credentials) {
    console.error("Check ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD");
    process.exitCode = 1;
} else {
    try {
        await connectDB();
        await User.init();
        await User.create({ ...credentials, role: "admin" });
        console.log("Admin created");
    } catch (error) {
        console.error(error.code === 11000 ? "Email already registered" : "Admin creation failed");
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
}
