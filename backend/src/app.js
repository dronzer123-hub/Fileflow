import express from "express"
import cors from "cors"
import cookieParser from "cookie-parser"

import authRoutes from "./routes/auth.routes.js";
import jobRoutes from "./routes/job.routes.js";
import reviewRoutes from "./routes/review.routes.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";
import fieldRoutes from "./routes/field.routes.js";




const app = express()

app.use(cors({
    origin:process.env.CORS_ORIGIN,
    credentials:true
}))

app.use(express.json({limit:"16kb"}))
app.use(express.urlencoded({extended:true,limit:"16kb"}))
app.use(express.static("public"))
app.use(cookieParser())

app.use(notFound);
app.use(errorHandler);
app.use("/api/auth", authRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/jobs", reviewRoutes);
app.use("/api/fields", fieldRoutes);

//routes


export {app}