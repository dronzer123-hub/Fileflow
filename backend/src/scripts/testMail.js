// Checks the SMTP settings in .env and sends one test email: node src/scripts/testMail.js you@example.com
import "dotenv/config";
import nodemailer from "nodemailer";

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const to = process.argv[2] || SMTP_USER;

console.log({ SMTP_HOST: SMTP_HOST || "(empty)", SMTP_PORT: SMTP_PORT || "587 (default)", SMTP_USER: SMTP_USER || "(empty)", SMTP_PASS: SMTP_PASS ? `set, ${SMTP_PASS.length} characters` : "(empty)" });

if (!SMTP_HOST) {
    console.log("SMTP_HOST is empty, so no email is sent: the reset link is printed in the backend terminal instead.");
    process.exit(1);
}

const port = Number(SMTP_PORT) || 587;
const transport = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined });
try {
    await transport.verify();
    const info = await transport.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject: "FileFlow test email", text: "Your mail settings work." });
    console.log(`Sent to ${to}. Server said: ${info.response}`);
} catch (error) {
    console.log(`Failed (${error.code ?? "error"}): ${error.message}`);
    process.exit(1);
}
