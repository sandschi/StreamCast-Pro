'use client';

import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import Avatar from '@/components/ui/Avatar';
import useServiceStatus from '@/hooks/useServiceStatus';
import { openConsentModal } from '@/lib/cookieConsent';
import { APP_VERSION } from '@/lib/version';
import { NAV } from './nav';

// Below this viewport width the menu keeps its first entries and puts the rest under "More".
const COLLAPSE_BELOW = 1100;
const VISIBLE_WHEN_COLLAPSED = 5;

// Same actions the old menu bar offered (File / Overlay / Chat / Window / Help), now behind the avatar so nothing is lost.
// Labels stay the strings dashboard/page.js's handleMenuSelect switches on.
const ACCOUNT_GROUPS = [
    ['Copy Overlay URL', 'Copy Moderator Link', 'Export Message History…'],
    ['Show Last Message', 'Show Permanently  ∞', 'Hide Overlay', 'Send Test Message'],
    ['Reconnect to Twitch', 'Clear Log', 'Approve All Suggestions', 'Mute Suggestions'],
    ['Full Screen', 'Changelog', 'Terms', 'Privacy', 'About WidgetPunk', 'Cookie preferences'],
    ['Sign Out'],
];
// Master admin on Beta only: the page decides whether these are offered (see lib/previewAs.js).
// These are the roles a signed-in person can have on someone else's channel (permissions.role): mod, viewer, singer.
const PREVIEW_ITEMS = [['mod', 'Preview as Mod'], ['viewer', 'Preview as Viewer'], ['singer', 'Preview as Singer'], ['delete', 'Preview Delete dialog']];
// Waiting / denied people have no Settings tab, so deleting their own account is offered here.
const RESTRICTED_GROUPS = [['Changelog', 'Terms', 'Privacy', 'About WidgetPunk', 'Cookie preferences'], ['Delete Account…'], ['Sign Out']];

function Pill({ tone, children }) {
    return <span className={`wp-pill ${tone}`}>{children}</span>;
}

// linkState is the relay's own state (karafun_state.link_state). 'gave_up' means it stopped contacting KaraFun
// after a few failed attempts and waits for a click on "Reconnect KaraFun" (shown next to the pill).
function karaFunPill(enabled, partyId, connected, linkState) {
    if (!enabled) return { tone: '', label: 'KaraFun off' };
    if (!partyId) return { tone: 'y', label: 'KaraFun: no party ID' };
    if (linkState === 'gave_up') return { tone: 'y', label: 'KaraFun paused', paused: true };
    if (connected) return { tone: 'g', label: 'KaraFun live' };
    if (linkState === 'connecting') return { tone: 'y', label: 'KaraFun connecting…' };
    return { tone: 'r', label: 'KaraFun unreachable' };
}

function NavButton({ item, current, onSelect, className = '' }) {
    const Icon = item.icon;
    return (
        <button type="button" className={`wp-nav-link ${className}`} aria-current={item.id === current ? 'page' : undefined} onClick={() => onSelect(item.id)} title={item.title}>
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />{item.label}
        </button>
    );
}

function useClickAway(ref, onAway, active) {
    useEffect(() => {
        if (!active) return;
        const down = (e) => { if (ref.current && !ref.current.contains(e.target)) onAway(); };
        const key = (e) => { if (e.key === 'Escape') onAway(); };
        document.addEventListener('mousedown', down);
        document.addEventListener('keydown', key);
        return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
    }, [ref, onAway, active]);
}

export default function AppHeader({
    channel, conn, role, isMasterAdmin, tab, allowed, onTab, user, restricted = false,
    onAir, karafunEnabled, partyId, karaFunConnected, karaFunLinkState = null, karaFunReconnecting = false, onKaraFunReconnect,
    onAction, suggestionsMuted = false,
    effRole, previewEnabled = false, previewActive = false, onPreview,
}) {
    const serviceStatus = useServiceStatus();
    const [narrow, setNarrow] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);
    const [accountOpen, setAccountOpen] = useState(false);
    const moreRef = useRef(null);
    const accountRef = useRef(null);

    useEffect(() => {
        const check = () => setNarrow(window.innerWidth < COLLAPSE_BELOW);
        check();
        window.addEventListener('resize', check);
        return () => window.removeEventListener('resize', check);
    }, []);
    useClickAway(moreRef, () => setMoreOpen(false), moreOpen);
    useClickAway(accountRef, () => setAccountOpen(false), accountOpen);

    const items = NAV.filter((n) => allowed.includes(n.id));
    const main = items.filter((n) => n.id !== 'broadcasters');
    const admin = items.find((n) => n.id === 'broadcasters');
    const shown = narrow ? main.slice(0, VISIBLE_WHEN_COLLAPSED) : main;
    const hidden = narrow ? [...main.slice(VISIBLE_WHEN_COLLAPSED), ...(admin ? [admin] : [])] : [];
    const select = (id) => { setMoreOpen(false); onTab(id); };

    const tw = { g: 'g', y: 'y', r: 'r' }[conn === 'connected' ? 'g' : conn === 'reconnecting' ? 'y' : 'r'];
    const twLabel = conn === 'connected' ? 'Twitch connected' : conn === 'reconnecting' ? 'Twitch reconnecting…' : 'Twitch disconnected';
    const kf = karaFunPill(karafunEnabled, partyId, karaFunConnected, karaFunLinkState);
    const groups = restricted ? RESTRICTED_GROUPS : ACCOUNT_GROUPS;
    const roleLabel = role || '';

    return (
        <header className="wp-hdr">
            <div className="wp-hdr-r1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/widgetpunk-logo-beside.svg" alt="WidgetPunk" style={{ height: 34, width: 'auto', display: 'block' }} />
                <span style={{ color: '#6a6a6a' }}>|</span>
                <span style={{ fontSize: 15, color: 'var(--muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {channel ? `#${channel}` : 'Not connected'}
                </span>
                {isMasterAdmin && roleLabel && <span className="wp-badge g">{roleLabel}</span>}
                <span style={{ flex: 1 }} />
                {!restricted && (
                    <>
                        <Pill tone={tw}>{twLabel}</Pill>
                        {/* KaraFun and overlay state belong to the channel owner; other roles only see the Twitch connection. */}
                        {(effRole ? effRole === 'broadcaster' : role !== 'viewer') && (
                            <>
                                <Pill tone={kf.tone}>{kf.label}</Pill>
                                {kf.paused && onKaraFunReconnect && (
                                    <button type="button" className="wp-mini go" onClick={onKaraFunReconnect} disabled={karaFunReconnecting}
                                        title="The relay stopped contacting KaraFun because the party was not reachable. Start your KaraFun party, then reconnect.">
                                        <span>{karaFunReconnecting ? 'Reconnecting…' : 'Reconnect KaraFun'}</span>
                                    </button>
                                )}
                                <Pill tone={onAir ? 'm' : ''}>{onAir ? 'Overlay visible' : 'Overlay hidden'}</Pill>
                            </>
                        )}
                    </>
                )}
                <div ref={accountRef} style={{ position: 'relative' }}>
                    <button type="button" onClick={() => setAccountOpen((o) => !o)} aria-haspopup="menu" aria-expanded={accountOpen} aria-label="Account menu"
                        style={{ display: 'block', padding: 0, border: 0, background: 'none', cursor: 'pointer', borderRadius: '50%' }}>
                        <Avatar photoURL={user?.photoURL} username={user?.username} size={34} />
                    </button>
                    {accountOpen && (
                        <div role="menu" className="wp-more-menu" style={{ minWidth: 250 }}>
                            {previewEnabled && !restricted && (
                                <div style={{ display: 'flex', flexDirection: 'column', paddingBottom: 6, marginBottom: 6, borderBottom: '1px solid var(--border)' }}>
                                    <span style={{ padding: '4px 16px', fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>Preview (Beta only)</span>
                                    {PREVIEW_ITEMS.map(([id, label]) => (
                                        <button key={id} type="button" role="menuitem" className="wp-nav-link" style={{ minHeight: 36, fontSize: 14, justifyContent: 'flex-start' }}
                                            onClick={() => { setAccountOpen(false); onPreview(id); }}>{label}</button>
                                    ))}
                                    {previewActive && (
                                        <button type="button" role="menuitem" className="wp-nav-link" style={{ minHeight: 36, fontSize: 14, justifyContent: 'flex-start', color: 'var(--spark)' }}
                                            onClick={() => { setAccountOpen(false); onPreview('exit'); }}>Exit preview</button>
                                    )}
                                </div>
                            )}
                            {groups.map((group, gi) => (
                                <div key={gi} style={{ display: 'flex', flexDirection: 'column', borderTop: gi ? '1px solid var(--border)' : 'none', marginTop: gi ? 6 : 0, paddingTop: gi ? 6 : 0 }}>
                                    {group.map((item) => (
                                        <button key={item} type="button" role="menuitem" className="wp-nav-link" style={{ minHeight: 36, fontSize: 14, justifyContent: 'flex-start' }}
                                            onClick={() => {
                                                setAccountOpen(false);
                                                if (item === 'Cookie preferences') openConsentModal();
                                                else onAction(item);
                                            }}>
                                            {item === 'Mute Suggestions' && suggestionsMuted ? 'Unmute Suggestions' : item === 'Changelog' ? `Changelog · v${APP_VERSION}` : item}
                                        </button>
                                    ))}
                                </div>
                            ))}
                            {serviceStatus && (
                                <span style={{ marginTop: 6, paddingTop: 8, borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--muted)', paddingLeft: 16 }}>
                                    WidgetPunk {serviceStatus.status}{serviceStatus.ping ? ` · ${serviceStatus.ping}` : ''}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            </div>
            {items.length > 0 && (
                <div className="wp-tabs-wrap">
                    {/* the menu itself scrolls sideways when it still does not fit; the dropdown lives outside it so it is not clipped */}
                    <nav className="wp-tabs" aria-label="Main menu">
                        {shown.map((n) => <NavButton key={n.id} item={n} current={tab} onSelect={select} />)}
                    </nav>
                    {hidden.length > 0 && (
                        <div className="wp-more" ref={moreRef}>
                            <button type="button" className="wp-nav-link" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
                                <MoreHorizontal size={18} strokeWidth={1.8} aria-hidden="true" />More
                            </button>
                            {moreOpen && (
                                <div role="menu" className="wp-more-menu">
                                    {hidden.map((n) => <NavButton key={n.id} item={n} current={tab} onSelect={select} />)}
                                </div>
                            )}
                        </div>
                    )}
                    {!narrow && admin && <NavButton item={admin} current={tab} onSelect={select} className="wp-nav-admin" />}
                </div>
            )}
        </header>
    );
}
