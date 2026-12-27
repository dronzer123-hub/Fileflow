# FileFlow

FileFlow reads invoices and turns them into structured data you can review, correct, search and export. Upload a PDF, image or CSV; a background worker extracts the fields and line items; anything uncertain is flagged for you to check.

Extraction is rule-based and runs on your own machine using Tesseract OCR.

## Features

- **Uploads:** single files, batches or a ZIP archive (PDF, PNG, JPEG, CSV).
- **Extraction:** invoice number, date, vendor, total, currency, tax, shipping and other fields, plus line items.
- **Review:** confidence scores, math checks, highlighting on the document, and editable fields and line items.
- **Duplicate detection** for identical files and repeated invoices.
- **Search, insights and export** to Excel or CSV.
- **Accounts:** email and password, password reset, and optional Google sign-in.
- **Storage:** local disk or any S3-compatible bucket (Backblaze B2, AWS S3, Cloudflare R2).

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Router |
| API | Node.js, Express, Zod, JWT |
| Worker and queue | BullMQ, Redis |
| Database | MongoDB (Mongoose), BackBlaze |
| Extraction | tesseract.js, pdf-parse, sharp |

## How it works

```
Browser ──> API ──> Redis queue ──> Worker ──> MongoDB
             │                        │
             └──── file storage ──────┘
```

A PDF with a text layer is read directly. Scanned pages and images go through OCR. The result is parsed, validated and scored, then marked **Completed** or **Needs review**.

## Getting started

### Requirements

- Node.js 22 or newer
- Docker (for MongoDB and Redis), or your own instances of both

### 1. Clone and install

```bash
git clone https://github.com/dronzer123-hub/Fileflow.git
cd Fileflow
docker compose up -d

cd backend && npm install
cd ../client && npm install
```

### 2. Add the OCR language data

The data is not stored in the repository. Download `eng.traineddata` from the [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) repository and place it in `backend/lang-data/`.

### 3. Configure the backend

Create `backend/.env`:

```env
PORT=7000
CLIENT_ORIGIN=http://localhost:5173
CLIENT_URL=http://localhost:5173

MONGODB_URI=mongodb://localhost:27017
REDIS_HOST=localhost
REDIS_PORT=6379

# use two different long random strings
ACCESS_TOKEN_SECRET=change-me
REFRESH_TOKEN_SECRET=change-me-too
ACCESS_TOKEN_EXPIRY=1d
REFRESH_TOKEN_EXPIRY=10d

STORAGE_DRIVER=local
```

To generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### 4. Configure the client

Create `client/.env`:

```env
API_PROXY_TARGET=http://localhost:7000
```

### 5. Seed the field definitions

```bash
cd backend
node -r dotenv/config src/scripts/seedFieldDefinitions.js
```

### 6. Run

Use three terminals:

```bash
# API
cd backend && npm run dev

# Worker
cd backend && node src/worker.js

# Frontend
cd client && npm run dev
```

Open http://localhost:5173. Restart the worker after changing extraction code.

## Optional settings

All of these go in `backend/.env`.

| Variables | Purpose |
|---|---|
| `STORAGE_DRIVER=s3`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Store files in an S3-compatible bucket |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Enable Google sign-in |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Send email. Without these, development prints messages to the console |
| `DATE_ORDER` | `DMY` (default) or `MDY` for ambiguous dates |
| `OCR_LANGUAGES` | For example `eng+hin`, with matching files in `lang-data/` |
| `OCR_WORKERS`, `WORKER_CONCURRENCY` | Tune processing throughput |
| `MAX_FILE_SIZE_MB`, `ZIP_MAX_MB`, `MAX_BATCH_FILES` | Upload limits |

## Project structure

```
backend/src
├── pipeline/     extraction, OCR, parsing, validation
├── routes/       API endpoints
├── controllers/
├── services/
├── models/
├── index.js      API entry point
└── worker.js     background processor
client/src        React app
```

## Limitations

- OCR can misread small, cramped or low-resolution text, so check flagged values.
- Unusual invoice layouts may need manual correction.
- Excel (`.xlsx`) files are accepted at upload but cannot be extracted yet.

## Author

Mohammad Roshan
