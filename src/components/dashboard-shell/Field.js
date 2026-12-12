'use client';

export default function Field({ t, label, children, hint }) {
    return (
        <div className="wp-field" style={{ minWidth: 0 }}>
            <span className="wp-label">{label}</span>
            {children}
            {hint && <span className="wp-hint">{hint}</span>}
        </div>
    );
}
