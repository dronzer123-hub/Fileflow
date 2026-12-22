/* Quick checks so the user gets feedback before a request is sent. The server validates again and is the authority. */

export const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value ?? "").trim());

export const MIN_PASSWORD_LENGTH = 8;

export function validateLogin({ email, password }) {
    const errors = {};
    if (!String(email ?? "").trim()) errors.email = "Enter your email address.";
    else if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    return errors;
}

export function validateRegister({ name, email, password, confirmPassword }) {
    const errors = {};
    if (String(name ?? "").trim().length < 2) errors.name = "Enter your full name.";
    if (!String(email ?? "").trim()) errors.email = "Enter your email address.";
    else if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Choose a password.";
    else if (password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    if (!confirmPassword) errors.confirmPassword = "Re-enter your password.";
    else if (confirmPassword !== password) errors.confirmPassword = "The passwords do not match.";
    return errors;
}

/** 0..4 plus a label, only a hint for the user (the server's rules decide what is accepted). */
export function passwordStrength(password = "") {
    if (!password) return { score: 0, label: "" };
    let score = 0;
    if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
    if (password.length >= 12) score += 1;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
    if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
    const labels = ["Too weak", "Weak", "Fair", "Good", "Strong"];
    return { score, label: labels[score] };
}
