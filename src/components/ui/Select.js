'use client';

// Optional `t` (treatment object) switches this from the fixed Tailwind dark
// theme to the dashboard-shell's treatment-aware styling.
export default function Select({ label, value, options = [], onChange, className = '', selectClassName = '', t }) {
    const opts = options.map((o) => ({ val: typeof o === 'string' ? o : o.value, lbl: typeof o === 'string' ? o : o.label }));
    if (t) {
        return (
            <label className="wp-field">
                {label && <span className="wp-label">{label}</span>}
                <select
                    className="wp-input"
                    value={value}
                    onChange={(e) => onChange && onChange(e.target.value)}
                    style={{ cursor: 'pointer' }}
                >
                    {/* Chromium/Firefox render the dropdown's own <option> list using
                        OS-native styling and ignore the <select>'s CSS unless each
                        <option> is styled directly — without this the popup list falls
                        back to a light background regardless of the dark theme above it. */}
                    {opts.map(({ val, lbl }) => <option key={val} value={val} style={{ background: t.pane, color: t.text }}>{lbl}</option>)}
                </select>
            </label>
        );
    }
    return (
        <label className={`flex flex-col gap-2 ${className}`}>
            {label && (
                <span className="text-xs font-bold text-zinc-400 uppercase">{label}</span>
            )}
            <select
                value={value}
                onChange={(e) => onChange && onChange(e.target.value)}
                className={`w-full bg-zinc-800 border border-zinc-700/50 rounded-xl px-3 py-2.5 text-zinc-200 outline-none cursor-pointer ${selectClassName}`}
            >
                {opts.map(({ val, lbl }) => <option key={val} value={val} style={{ background: '#27272a', color: '#e4e4e7' }}>{lbl}</option>)}
            </select>
        </label>
    );
}
