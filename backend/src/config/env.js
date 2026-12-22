import os from "node:os";

import dotenv from "dotenv";

// Load environment variables
dotenv.config();

// Required string environment variable
const requiredEnv = (name) => {
  const value = process.env[name];

  if (!value || !value.trim()) {
    throw new Error(
      `Missing required environment variable: ${name}`
    );
  }

  return value.trim();
};

// Optional string environment variable
const stringEnv = (name, defaultValue = "") => {
  return process.env[name]?.trim() || defaultValue;
};

// Numeric environment variable
const numberEnv = (name, defaultValue) => {
  const value = process.env[name];

  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    throw new Error(
      `Invalid numeric environment variable: ${name}`
    );
  }

  return parsed;
};

// Boolean environment variable
const booleanEnv = (name, defaultValue = false) => {
  const value = process.env[name];

  if (value === undefined || value.trim() === "") {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();

  if (normalized === "true") return true;
  if (normalized === "false") return false;

  throw new Error(
    `Invalid boolean environment variable: ${name}. Use true or false.`
  );
};

// Required environment variables
const MONGODB_URI = requiredEnv("MONGODB_URI");
const ACCESS_TOKEN_SECRET = requiredEnv("ACCESS_TOKEN_SECRET");
const REFRESH_TOKEN_SECRET = requiredEnv("REFRESH_TOKEN_SECRET");

// Centralized configuration
const env = Object.freeze({
  // Server
  PORT: numberEnv("PORT", 7000),
  CORS_ORIGIN: stringEnv("CORS_ORIGIN", "*"),

  // Database
  MONGODB_URI,

  // Authentication
  ACCESS_TOKEN_SECRET,
  ACCESS_TOKEN_EXPIRY: stringEnv("ACCESS_TOKEN_EXPIRY", "1d"),
  REFRESH_TOKEN_SECRET,
  REFRESH_TOKEN_EXPIRY: stringEnv("REFRESH_TOKEN_EXPIRY", "10d"),

  // OCR Configuration
  OCR_LANGUAGES: stringEnv("OCR_LANGUAGES", "eng"),
  OCR_LANG_PATH: stringEnv("OCR_LANG_PATH", "./lang-data"),
  OCR_TEMP_DIR: stringEnv("OCR_TEMP_DIR", "./tmp"),
  OCR_TIMEOUT_MS: numberEnv("OCR_TIMEOUT_MS", 60000),
  OCR_MAX_PAGES: numberEnv("OCR_MAX_PAGES", 20),
  OCR_RENDER_SCALE: numberEnv("OCR_RENDER_SCALE", 3),
  MIN_TEXT_CHARS_PER_PAGE: numberEnv("MIN_TEXT_CHARS_PER_PAGE", 50),
  OCR_CONFIDENCE_FLOOR: numberEnv("OCR_CONFIDENCE_FLOOR", 0.6),
  OCR_WORKERS: numberEnv("OCR_WORKERS", Math.min(6, Math.max(1, os.availableParallelism() - 1))),
  OCR_RECYCLE_AFTER_PAGES: numberEnv("OCR_RECYCLE_AFTER_PAGES", 50),

  OCR_PREPROCESS_DENOISE: booleanEnv("OCR_PREPROCESS_DENOISE", false),
  OCR_PREPROCESS_SHARPEN: booleanEnv("OCR_PREPROCESS_SHARPEN", false),
  OCR_PREPROCESS_THRESHOLD: booleanEnv("OCR_PREPROCESS_THRESHOLD", false),

  OCR_THRESHOLD_LEVEL: numberEnv("OCR_THRESHOLD_LEVEL", 128),

  // Storage Configuration
  STORAGE_DRIVER: stringEnv("STORAGE_DRIVER", "local"),
  UPLOAD_DIR: stringEnv("UPLOAD_DIR", "uploads"),

  // S3 / Backblaze B2 Configuration
  S3_ENDPOINT: stringEnv("S3_ENDPOINT"),
  S3_REGION: stringEnv("S3_REGION"),
  S3_BUCKET: stringEnv("S3_BUCKET"),
  S3_ACCESS_KEY_ID: stringEnv("S3_ACCESS_KEY_ID"),
  S3_SECRET_ACCESS_KEY: stringEnv("S3_SECRET_ACCESS_KEY"),
});

export default env;
