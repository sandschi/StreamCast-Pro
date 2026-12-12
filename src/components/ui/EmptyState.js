'use client';

// WidgetPunk empty / info state: icon, title, one hint line. `lg` is the full-pane version with the Punk Kid title
// (disabled / no party ID / unreachable); `md` is the compact version for small panels, with a plain bold title.
export default function EmptyState({ icon, title, hint, size = 'md', className = '' }) {
    const large = size === 'lg';
    return (
        <div className={className} style={{ padding: large ? '48px 24px' : '20px 16px', textAlign: 'center', color: '#b0b0aa', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: large ? 12 : 6 }}>
            {icon && <div style={{ display: 'flex' }}>{icon}</div>}
            {large
                ? <p className="font-display" style={{ margin: 0, fontSize: 24, lineHeight: '28px', color: '#f4f4f2' }}>{title}</p>
                : <p style={{ margin: 0, fontSize: 15, fontWeight: 600, color: '#f4f4f2' }}>{title}</p>}
            {hint && <p style={{ margin: 0, fontSize: 14, maxWidth: 420 }}>{hint}</p>}
        </div>
    );
}
