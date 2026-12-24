import nodemailer from "nodemailer";
import { logger } from "./logger.js";

/** Sends mail through SMTP. Without SMTP_HOST, development prints the message to the console instead. */
export const sendMail = async ({ to, subject, text }) => {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, NODE_ENV } = process.env;
    if (!SMTP_HOST) {
        if (NODE_ENV === "production") throw new Error("SMTP_HOST is not set: no email can be sent.");
        console.log(`\n[mail not configured] To: ${to}\n${subject}\n\n${text}\n`);
        return;
    }
    const port = Number(SMTP_PORT) || 587;
    const transport = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined });
    await transport.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text });
    logger.info({ subject }, "Email sent");
};
