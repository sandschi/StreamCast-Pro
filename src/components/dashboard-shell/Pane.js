'use client';

// `fixed`: take the height of the content instead of stretching (for panes stacked in a scrolling column).
export default function Pane({ t, d, title, icon, actions, children, scroll = true, flush = false, fixed = false }) {
    return (
        <section className="wp-pane" style={{ flex: fixed ? 'none' : 1 }}>
            <div className="wp-pane-h">
                {icon && <span style={{ color: 'var(--muted)', display: 'inline-flex' }}>{icon}</span>}
                <h3>{title}</h3>
                <span style={{ flex: 1 }} />
                {actions}
            </div>
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, overflowY: scroll ? 'auto' : 'hidden', overflowX: 'hidden', padding: flush ? 0 : d.pad, display: 'flex', flexDirection: 'column', gap: d.gap, boxSizing: 'border-box' }}>{children}</div>
        </section>
    );
}
