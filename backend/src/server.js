import { sendWicket } from "./services/wicketPush.js";
import { matchEvents } from "./simulator/demo.js";
import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import connectDB from "./config/db.js";
import { getJwtSecret } from "./config/auth.js";
import User from "./models/User.js";
import mongoose from "mongoose";
import { attachHub } from "./websocket/hub.js";
import { startSettlement } from "./services/settlement.js";
import { startCommentary } from "./services/commentaryWorker.js";
import { describeProviders } from "./services/aiProvider.js";
import { initializeDemo, startSimulator, stopSimulator } from "./simulator/demo.js";

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);
let hub;
let stopSettlement;
let stopCommentary;

const startServer = async () => {
    try {
        getJwtSecret();
        await connectDB();
        await User.init();
        await initializeDemo();
        hub = attachHub(server);
        matchEvents.on("ball", sendWicket);
        app.locals.broadcast = hub.broadcast;
        stopSettlement = await startSettlement(hub);
        if (process.env.NODE_ENV !== "test") {
            // The simulator never stops, but free AI quota covers under two hours of play a day.
            // By default spend it only while somebody has the match open.
            const isWatched = process.env.COMMENTARY_WATCHED_ONLY === "false" ? undefined : hub.hasViewers;
            stopCommentary = startCommentary(hub, undefined, isWatched);
            console.log(describeProviders());
            startSimulator();
        }

        server.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed. Check JWT_SECRET, simulator, WebSocket and MongoDB configuration.");
        process.exit(1);
    }
};

async function shutdown() {
    const closed = new Promise(resolve => server.close(resolve));
    await Promise.all([stopSimulator(), stopCommentary?.(), hub?.close(), closed]);
    await stopSettlement?.();
    await mongoose.disconnect();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
startServer();
