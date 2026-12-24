import Card from "./Card.jsx";

/** Does the arithmetic on the invoice add up? Shows nothing when it prints too little to check. */
export default function MathCheck({ checks }) {
    if (!checks?.length) return null;
    const failed = checks.filter((c) => !c.ok).length;
    return (
        <Card>
            <h2 className="text-sm font-semibold text-ink">
                Math check: {failed ? `${failed} ${failed > 1 ? "problems" : "problem"}` : "all adds up"}
            </h2>
            <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
                {checks.map((c, i) => (
                    <li key={i} className="flex gap-2">
                        <span aria-label={c.ok ? "Passed" : "Failed"} className={`font-semibold ${c.ok ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
                            {c.ok ? "✓" : "✗"}
                        </span>
                        <span>{c.message}</span>
                    </li>
                ))}
            </ul>
        </Card>
    );
}
