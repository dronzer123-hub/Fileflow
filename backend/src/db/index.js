
import mongoose from "mongoose";
import env from "../config/env.js";
import { DB_NAME } from "../constants.js";

const connectDB = async () => {
  try {
    const connectionInstance = await mongoose.connect(
      env.MONGODB_URI,
      {
        dbName: DB_NAME,
      }
    );

    console.log(
      `MongoDB connected successfully. DB Host: ${connectionInstance.connection.host}`
    );

    return connectionInstance;
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
    process.exit(1);
  }
};

const disconnectDB = async () => {
  try {
    await mongoose.disconnect();

    console.log("MongoDB disconnected successfully.");
  } catch (error) {
    console.error("MongoDB disconnection error:", error.message);
    throw error;
  }
};

export { connectDB, disconnectDB };
