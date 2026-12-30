import "dotenv/config";

import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";

import connectDB from "./config/db.js";
import initializeSocket from "./sockets/index.js";
import authRoutes from "./routes/authRoutes.js";

const app = express();
const httpServer = http.createServer(app);

app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  }),
);

app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: true }));

// Health check
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Iron Throne Chess API is running!",
    environment: process.env.NODE_ENV,
  });
});

// Authentication APIs
app.use("/api/auth", authRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

// Socket.IO setup
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Start server
const startServer = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is missing from .env");
    }

    if (
      !process.env.JWT_SECRET ||
      process.env.JWT_SECRET.length < 32 ||
      process.env.JWT_SECRET === "replace_this_with_a_long_random_secret"
    ) {
      throw new Error(
        "Set a unique JWT_SECRET containing at least 32 characters.",
      );
    }

    await connectDB();
    await initializeSocket(io);

    const PORT = process.env.PORT || 5000;

    httpServer.listen(PORT, () => {
      console.log("--------------------------------");
      console.log("THE IRON THRONE - SERVER STARTED");
      console.log("--------------------------------");
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Environment: ${process.env.NODE_ENV}`);
      console.log("Authentication: Ready");
      console.log("Socket.IO: Ready");
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
