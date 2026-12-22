import { Link } from "react-router-dom";
import Logo from "./Logo.jsx";
import ThemeToggle from "./ThemeToggle.jsx";
import { CheckCircleIcon, GaugeIcon, PencilCheckIcon, ScanIcon } from "./icons.jsx";

const FEATURES = [
    { icon: ScanIcon, title: "Reads any invoice", text: "PDF text and OCR for scans and phone photos." },
    { icon: GaugeIcon, title: "Confidence on every field", text: "Know exactly what to trust and what to check." },
    { icon: PencilCheckIcon, title: "Review and correct", text: "Fix a value once and keep a full audit trail." },
];

/** An illustration of the product: what an extracted invoice looks like. Decorative only. */
function PreviewCard() {
    const rows = [
        ["Invoice number", "INV-2041", "98%"],
        ["Vendor", "Northwind Traders", "96%"],
        ["Total", "$1,284.50", "93%"],
    ];
    return (
        <div aria-hidden="true" className="animate-float w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.06] p-5 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-white">invoice_march.pdf</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Completed
                </span>
            </div>
            <dl className="mt-4 divide-y divide-white/10">
                {rows.map(([k, v, c]) => (
                    <div key={k} className="flex items-center justify-between py-2.5 text-sm">
                        <dt className="text-indigo-200/80">{k}</dt>
                        <dd className="flex items-center gap-3">
                            <span className="font-medium text-white">{v}</span>
                            <span className="w-9 text-right text-xs text-emerald-300">{c}</span>
                        </dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

/**
 * The frame around Login and Register: a brand panel (desktop only) next to the form.
 * `footer` is the "No account yet?" line.
 */
export default function AuthLayout({ title, subtitle, children, footer }) {
    return (
        <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            <aside className="relative hidden overflow-hidden bg-[#0f1020] text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
                <div aria-hidden="true" className="pointer-events-none absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-indigo-600/40 blur-[120px]" />
                <div aria-hidden="true" className="pointer-events-none absolute -right-24 bottom-0 h-[24rem] w-[24rem] rounded-full bg-violet-600/30 blur-[120px]" />
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" />

                <Logo nameClass="text-white" className="relative" />

                <div className="relative">
                    <h2 className="max-w-md text-4xl leading-[1.1] font-semibold tracking-tight xl:text-5xl">
                        Invoices in.
                        <br />
                        <span className="bg-gradient-to-r from-indigo-300 to-violet-300 bg-clip-text text-transparent">Structured data out.</span>
                    </h2>
                    <ul className="mt-10 space-y-5">
                        {FEATURES.map(({ icon: Icon, title: t, text }) => (
                            <li key={t} className="flex gap-4">
                                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-indigo-200 ring-1 ring-white/10">
                                    <Icon className="h-5 w-5" />
                                </span>
                                <span>
                                    <span className="block text-[15px] font-medium text-white">{t}</span>
                                    <span className="block text-sm text-indigo-200/75">{text}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="relative flex items-end justify-between gap-6">
                    <PreviewCard />
                </div>
            </aside>

            <main className="relative flex flex-col bg-canvas">
                <div className="flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-6">
                    <Link to="/login" className="lg:invisible" aria-label="FileFlow">
                        <Logo />
                    </Link>
                    <ThemeToggle />
                </div>

                <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
                    <div className="animate-fade-up w-full max-w-[26rem]">
                        <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-ink">{title}</h1>
                        {subtitle && <p className="mt-2 text-[15px] text-muted">{subtitle}</p>}
                        <div className="mt-8">{children}</div>
                        {footer && <p className="mt-8 text-center text-sm text-muted">{footer}</p>}
                    </div>
                </div>

                <p className="flex items-center justify-center gap-1.5 px-5 pb-6 text-xs text-faint">
                    <CheckCircleIcon className="h-3.5 w-3.5" />
                    Your files are stored privately and only you can open them.
                </p>
            </main>
        </div>
    );
}
