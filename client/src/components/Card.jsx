/** The standard white panel. `padded={false}` for content that goes edge to edge (tables). */
export default function Card({ as: Tag = "div", padded = true, className = "", children, ...rest }) {
    return (
        <Tag className={`rounded-xl border border-line bg-surface shadow-card ${padded ? "p-5 sm:p-6" : ""} ${className}`} {...rest}>
            {children}
        </Tag>
    );
}
