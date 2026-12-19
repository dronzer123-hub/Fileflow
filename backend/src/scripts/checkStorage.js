/*
 * Checks the cloud-storage settings in .env and tries them for real against the bucket.
 * Run from the backend folder:   npm run check:storage      (or: node scripts/checkStorage.js)
 * It never prints a secret: only the first characters and the length.
 */
import "dotenv/config";

const read = (name) => process.env[name]?.trim();
const mask = (value) => (value ? `${value.slice(0, 4)}... (${value.length} characters)` : "(empty)");
const ok = (text) => console.log(`  OK    ${text}`);
const bad = (text) => console.log(`  FAIL  ${text}`);
const info = (text) => console.log(`        ${text}`);

let problems = 0;
const fail = (text, hint) => {
    problems += 1;
    bad(text);
    if (hint) info(hint);
};

// The first character that is not a plain letter or digit, shown by code so invisible ones can be seen
const oddCharacter = (value) => {
    for (let i = 0; i < value.length; i += 1) {
        if (!/[A-Za-z0-9]/.test(value[i])) {
            const code = value.codePointAt(i).toString(16).toUpperCase().padStart(4, "0");
            return `U+${code} at position ${i + 1}`;
        }
    }
    return null;
};

console.log("\nStorage settings (.env)");
const driver = (read("STORAGE_DRIVER") || "local").toLowerCase();
if (driver !== "s3") {
    console.log(`  STORAGE_DRIVER is "${driver}": files are stored on this computer, nothing to check in the cloud.\n`);
    process.exit(0);
}
ok('STORAGE_DRIVER=s3');

// ---------------------------------------------------------------- read the values
const endpointRaw = read("S3_ENDPOINT");
const bucket = read("S3_BUCKET");
const keyId = read("S3_ACCESS_KEY_ID");
const secret = read("S3_SECRET_ACCESS_KEY");

for (const [name, value] of [["S3_ENDPOINT", endpointRaw], ["S3_BUCKET", bucket], ["S3_ACCESS_KEY_ID", keyId], ["S3_SECRET_ACCESS_KEY", secret]]) {
    if (!value) fail(`${name} is missing or empty`, "Add it to backend/.env (no quotes, no spaces around the = sign), then restart.");
}

// ---------------------------------------------------------------- endpoint and region
let endpoint = endpointRaw;
if (endpoint) {
    if (!/^https?:\/\//.test(endpoint)) endpoint = `https://${endpoint}`;
    endpoint = endpoint.replace(/\/+$/, "");
    const fromEndpoint = endpoint.match(/^https:\/\/s3\.([a-z0-9-]+)\.backblazeb2\.com$/)?.[1];
    if (!/^https?:\/\/[^/\s]+$/.test(endpoint)) {
        fail(`S3_ENDPOINT "${endpointRaw}" is not a valid address`, "It should look like https://s3.us-west-004.backblazeb2.com (copy it from your bucket's page, field 'Endpoint').");
    } else if (!fromEndpoint) {
        ok(`endpoint ${endpoint}`);
        info("This is not a Backblaze address (https://s3.<region>.backblazeb2.com). Fine for another S3 service; if you use Backblaze, copy the endpoint from the bucket's page.");
    } else {
        ok(`endpoint ${endpoint}`);
        const region = read("S3_REGION");
        if (region && region !== fromEndpoint) fail(`S3_REGION is "${region}" but the endpoint says "${fromEndpoint}"`, `Set S3_REGION=${fromEndpoint} (or remove S3_REGION: it is taken from the endpoint).`);
    }
}

// ---------------------------------------------------------------- key id
if (keyId) {
    console.log(`  S3_ACCESS_KEY_ID: ${mask(keyId)}`);
    const odd = oddCharacter(keyId);
    if (odd) {
        const looksLikeName = /[-_ .]/.test(keyId);
        fail(
            `S3_ACCESS_KEY_ID contains a character that is not a letter or digit (${odd})`,
            looksLikeName
                ? "This looks like the key's NAME (the label you typed when creating it), not its keyID. Use the 'keyID' value Backblaze showed (about 25 letters and digits)."
                : "Copying from the web page can bring an invisible space or a quote with it. Delete the line and type or paste the value again, with nothing around it."
        );
    } else if (/^K[0-9A-Za-z]{20,}$/.test(keyId) && keyId.length >= 28) {
        fail("S3_ACCESS_KEY_ID looks like the applicationKey (the long secret starting with K), not the keyID", "The two may be swapped. keyID goes in S3_ACCESS_KEY_ID, applicationKey in S3_SECRET_ACCESS_KEY.");
    } else if (/^[0-9a-f]{12}$/i.test(keyId)) {
        fail("S3_ACCESS_KEY_ID has 12 characters: that looks like your Backblaze account ID, not a key ID", "Create an application key (Application Keys > Add a New Application Key). Its keyID is the 25-character one.");
    } else if (keyId.length !== 25) {
        fail(`S3_ACCESS_KEY_ID has ${keyId.length} characters; a Backblaze application keyID normally has 25`, "Use the 'keyID' value shown when the key was created, not its name and not the applicationKey.");
    } else {
        ok("keyID has the usual shape (25 letters/digits)");
    }
}

// ---------------------------------------------------------------- application key
if (secret) {
    console.log(`  S3_SECRET_ACCESS_KEY: ${mask(secret)}`);
    if (/\s|["'`]/.test(secret)) fail("S3_SECRET_ACCESS_KEY contains a space or a quote", "Remove it: the value must be exactly what Backblaze showed, with nothing around it.");
    else if (secret === keyId) fail("S3_SECRET_ACCESS_KEY is the same as S3_ACCESS_KEY_ID", "The applicationKey is a different, longer value shown only once when the key is created.");
    else if (!/^[A-Za-z0-9/+_-]{20,}$/.test(secret)) fail("S3_SECRET_ACCESS_KEY has an unusual shape", "A Backblaze applicationKey is about 31 characters of letters and digits.");
    else ok("applicationKey has a plausible shape");
}

if (problems > 0) {
    console.log(`\n${problems} problem(s) found in .env. Fix them first, then run this again.\n`);
    process.exit(1);
}

// ---------------------------------------------------------------- real test against the bucket
console.log("\nLive test against Backblaze");
const { S3Client, ListObjectsV2Command, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import("@aws-sdk/client-s3");

const region = read("S3_REGION") || endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/)?.[1];
if (!region) {
    console.log("  FAIL  S3_REGION is missing and cannot be taken from the endpoint. Set S3_REGION in .env (for Backblaze: the part after 's3.' in the endpoint, e.g. us-west-004).\n");
    process.exit(1);
}
const client = new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId: keyId, secretAccessKey: secret },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    maxAttempts: 1,
});

const explain = (error) => {
    const code = error?.Code || error?.code || error?.cause?.code || error?.name;
    const status = error?.$metadata?.httpStatusCode;
    switch (code) {
        case "InvalidAccessKeyId":
            return "Backblaze does not know this keyID. It is mistyped, belongs to a deleted key, or is not a keyID at all. Create a new application key and copy the keyID again.";
        case "SignatureDoesNotMatch":
            return "The keyID exists but the applicationKey is wrong (typo, extra character, or an old value). The applicationKey is shown only once: create a new key if you lost it.";
        case "AccessDenied":
        case "Forbidden":
            return "The key is valid but not allowed to do this. Make sure it has Read and Write access and is allowed for THIS bucket (or all buckets).";
        case "NoSuchBucket":
        case "NotFound":
            return `The bucket "${bucket}" was not found at this endpoint. Check the bucket name and that the endpoint is the one shown on the bucket's page.`;
        case "PermanentRedirect":
        case "AuthorizationHeaderMalformed":
            return "The endpoint/region does not match the bucket's region. Copy the endpoint from the bucket's page.";
        case "ENOTFOUND":
        case "EAI_AGAIN":
            return "The endpoint address could not be found. Check S3_ENDPOINT for typos and that you are online.";
        case "ECONNREFUSED":
        case "ETIMEDOUT":
        case "TimeoutError":
            return "Could not reach Backblaze. Check your internet connection, VPN or firewall.";
        default:
            if (status === 403) return "Backblaze refused the request (HTTP 403): the keyID or applicationKey is wrong, or the key is not allowed to use this bucket.";
            return status ? `Backblaze answered HTTP ${status}.` : "Unexpected error.";
    }
};

const step = async (label, run) => {
    try {
        await run();
        ok(label);
        return true;
    } catch (error) {
        bad(`${label}: ${error?.name || "Error"} - ${error?.message}`);
        info(explain(error));
        return false;
    }
};

const testKey = `fileflow-check/${Date.now()}.txt`;
let allOk = await step(`bucket "${bucket}" is reachable with this key`, () => client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 })));
if (allOk) {
    allOk = await step("can write a test file", () => client.send(new PutObjectCommand({ Bucket: bucket, Key: testKey, Body: "fileflow storage check", ContentType: "text/plain" })));
}
if (allOk) {
    allOk = await step("can read it back", async () => {
        const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: testKey }));
        const text = await out.Body.transformToString();
        if (text !== "fileflow storage check") throw new Error("the content read back is different");
    });
}
if (allOk) {
    allOk = await step("can delete it", () => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: testKey })));
}

console.log(allOk ? "\nStorage works. Uploads will be saved to the bucket.\n" : "\nStorage is NOT working yet. Fix the first FAIL above and run this again.\n");
process.exit(allOk ? 0 : 1);