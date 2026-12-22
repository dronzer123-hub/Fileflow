import { passwordStrength } from "../utils/validators.js";

const BAR = ["bg-line", "bg-red-500", "bg-amber-500", "bg-lime-500", "bg-green-500"];

/** Four-segment strength meter. Shows nothing until the user starts typing. */
export default function PasswordStrength({ password }) {
    const { score, label } = passwordStrength(password);
    if (!password) return null;
    return (
        <div className="mt-2" aria-live="polite">
            <div className="flex gap-1.5" aria-hidden="true">
                {[1, 2, 3, 4].map((n) => (
                    <span key={n} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${n <= score ? BAR[score] : "bg-line"}`} />
                ))}
            </div>
            <p className="mt-1 text-xs text-muted">
                Password strength: <span className="font-medium text-ink-2">{label}</span>
            </p>
        </div>
    );
}
