'use client';

import { Clock, ShieldAlert } from 'lucide-react';

// Waiting / denied card: icon box, Punk Kid title, one sentence, a status pill.
export default function ReviewWindow({
    t, d, tone = 'waiting',
    icon,
    title = 'Access pending',
    body = <>Your application is currently under review by <strong style={{ color: t.text }}>Sandschi</strong>. You will get access as soon as it is approved.</>,
    status = 'Waiting for approval',
}) {
    const denied = tone === 'denied';
    const color = denied ? 'var(--danger)' : 'var(--warning)';
    const Icon = icon || (denied ? ShieldAlert : Clock);
    return (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', placeItems: 'center', padding: 24 }}>
            <div className="wp-card wp-card-lg wp-glow" style={{ width: '100%', maxWidth: 380, padding: 28 }}>
                <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
                    <span style={{ width: 56, height: 56, display: 'grid', placeItems: 'center', borderRadius: 12, color, border: `1px solid color-mix(in srgb, ${color} 50%, transparent)` }}>
                        <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <h2 className="font-display" style={{ margin: 0, fontSize: 26, lineHeight: '30px' }}>{title}</h2>
                    <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)' }}>{body}</p>
                    <span className={`wp-pill ${denied ? 'r' : 'y'}`}>{status}</span>
                </div>
            </div>
        </div>
    );
}
