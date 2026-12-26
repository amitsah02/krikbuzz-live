import { pushRoutes } from "./services/wicketPush.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./routes/auth.js";
import matchRoutes from "./routes/matches.js";
import { handleError } from "./middleware/errors.js";

const app = express();

app.use(helmet());

app.use(cors({
    origin: process.env.CLIENT_URL
}));

app.use(express.json());

app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

app.use("/api/auth", authRoutes);
app.use("/api/matches", pushRoutes);
app.use("/api/matches", matchRoutes);
app.use((req, res) => res.status(404).json({ error: "Not found" }));
app.use(handleError);

export default app;
