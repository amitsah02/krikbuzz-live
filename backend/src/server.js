import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import connectDB from "./config/db.js";
import { getJwtSecret } from "./config/auth.js";
import User from "./models/User.js";
import mongoose from "mongoose";
import { initializeDemo, startSimulator, stopSimulator } from "./simulator/demo.js";

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const startServer = async () => {
    try {
        getJwtSecret();
        await connectDB();
        await User.init();
        await initializeDemo();
        if (process.env.NODE_ENV !== "test") startSimulator();

        server.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed. Check JWT_SECRET, BALL_INTERVAL_MS and MongoDB configuration.");
        process.exit(1);
    }
};

async function shutdown() {
    const closed = new Promise(resolve => server.close(resolve));
    await stopSimulator();
    await closed;
    await mongoose.disconnect();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
startServer();
