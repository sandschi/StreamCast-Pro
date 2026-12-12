'use client';

import TwitchIcon from '@/components/TwitchIcon';
import useServiceStatus from '@/hooks/useServiceStatus';
import { APP_VERSION } from '@/lib/version';

// Sign-in screen: big WidgetPunk logo with the crest above the lettering, one card, one Twitch button.
// The line under the logo is a placeholder until the product text exists.
export default function LoginWindow({ onLogin }) {
    const status = useServiceStatus();
    const online = status?.status === 'Up';
    return (
        <main className="wp-app" style={{ position: 'fixed', inset: 0, overflowY: 'auto', display: 'grid', placeItems: 'center', padding: 24 }}>
            <div style={{ width: '100%', maxWidth: 500 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/widgetpunk-logo-above.svg" alt="WidgetPunk" style={{ display: 'block', width: 'min(420px, 100%)', height: 'auto', margin: '0 auto 28px' }} />
                <div className="wp-card wp-card-lg wp-glow" style={{ padding: 28 }}>
                    <p style={{ textAlign: 'center', margin: '0 0 18px', fontSize: 14, color: 'var(--muted)' }}>
                        Message overlays for Twitch streamers. Connect your account to open the dashboard.
                    </p>
                    <button type="button" className="wp-btn sp" onClick={onLogin} style={{ width: 'calc(100% - 8px)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, transform: 'skewX(7deg)' }}>
                            <TwitchIcon className="w-[18px] h-[18px]" />Connect with Twitch
                        </span>
                    </button>
                    <p style={{ textAlign: 'center', margin: '18px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                        <span style={{ display: 'inline-block', width: 8, height: 8, marginRight: 6, borderRadius: '50%', background: online ? 'var(--brand)' : 'var(--disabled)', boxShadow: online ? '0 0 8px var(--brand)' : 'none' }} />
                        {online ? 'Service online' : 'Service status unavailable'} · v{APP_VERSION}
                    </p>
                </div>
            </div>
        </main>
    );
}
