'use client';

import { X } from 'lucide-react';

// Messages use the one message box of the WidgetPunk canon: error red (role=alert), info pink and success green (role=status).
const ALERTS = {
    'save-failed': { kind: 'error', title: "Couldn't save overlay settings.", body: 'Your last change was not applied to the stream. Retry, or copy your settings before reloading.', action: 'Retry save' },
    'token-expired': { kind: 'note', title: 'Your Twitch token expired.', body: 'Chat is read-only until you reconnect your Twitch account.', action: 'Reconnect Twitch' },
};

export default function AlertBar({ t, d, alert, onAction, onDismiss }) {
    const a = ALERTS[alert];
    if (!a) return null;
    return (
        <div style={{ flex: 'none', margin: `${d.gutter}px ${d.gutter}px 0` }}>
            <div role={a.kind === 'error' ? 'alert' : 'status'} className={`wp-msg wp-msg-${a.kind}`} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ minWidth: 0 }}><b>{a.title}</b> {a.body}</span>
                <span style={{ flex: 1 }} />
                <button type="button" className="wp-mini" onClick={onAction}><span>{a.action}</span></button>
                <button type="button" onClick={onDismiss} aria-label="Dismiss alert" style={{ width: 24, height: 24, display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer' }}><X size={14} /></button>
            </div>
        </div>
    );
}
