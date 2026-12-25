import "dotenv/config";
import http from "node:http";
import app from "./app.js";
import connectDB from "./config/db.js";
import { getJwtSecret } from "./config/auth.js";
import User from "./models/User.js";

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

const startServer = async () => {
    try {
        getJwtSecret();
        await connectDB();
        await User.init();

        server.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed. Check JWT_SECRET and MongoDB configuration.");
        process.exit(1);
    }
};

startServer();
