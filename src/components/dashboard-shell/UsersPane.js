'use client';

import { Users as UsersIcon, Trash2, Link as LinkIcon } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useUsersData } from '@/hooks/useUsersData';
import Pane from './Pane';
import { MONO } from './treatments';
import Avatar from '@/components/ui/Avatar';

const TONE = { mod: '#07fc03', viewer: '#6bb8ff', singer: '#b48cff', denied: '#ff6b6b' };
const ROLES = ['mod', 'viewer', 'singer', 'denied'];
const HEAD = { display: 'flex', alignItems: 'center', gap: 12, height: 32, padding: '0 16px', fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: '#6a6a6a', borderBottom: '1px solid #2c2c2c' };

export default function UsersPane({ t, d, targetUid, preview = false }) {
    const { user } = useAuth();
    const real = useUsersData({ targetUid, user });
    // While the master admin previews another role (lib/previewAs.js), roles can't be changed or removed from here.
    const { effectiveUid, userList, setRole, removePermission } = preview ? { ...real, setRole: () => { }, removePermission: () => { } } : real;
    const icon = <UsersIcon size={18} strokeWidth={1.8} aria-hidden="true" />;

    const copy = () => { if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(`${window.location.origin}/dashboard?host=${effectiveUid}`).catch(() => { }); };

    if (userList.length === 0) {
        return (
            <Pane t={t} d={d} icon={icon} title="Users">
                <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: t.dim, padding: 24 }}>
                    <div>
                        <UsersIcon size={28} strokeWidth={1.8} aria-hidden="true" />
                        <p className="font-display" style={{ fontSize: 24, color: t.text, margin: '10px 0 4px' }}>No users yet</p>
                        <p style={{ margin: 0, fontSize: 14 }}>Share your moderator link to see users here.</p>
                    </div>
                </div>
            </Pane>
        );
    }

    const onlineCount = userList.filter(u => u.isOnline).length;

    return (
        <Pane t={t} d={d} icon={icon} title={`Users · ${userList.length} registered · ${onlineCount} online`} flush
            actions={<button type="button" className="wp-mini" onClick={copy}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><LinkIcon size={14} aria-hidden="true" />Copy dashboard link</span></button>}>
            {/* One wrapper so this is Pane's only flush child — Pane's own content gap would otherwise land between every row. */}
            <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={HEAD}>
                    <span style={{ width: 34 }} /><span style={{ flex: 1 }}>User</span><span style={{ width: 200 }}>Role</span><span style={{ width: 60 }}>Seen</span><span style={{ width: 28 }} />
                </div>
                {userList.map(u => {
                    // displayName falls back to the raw user ID (useUsersData.js) when no presence/permission record ever
                    // set a real name — that's an internal ID, not anything from Twitch, and isn't fit to show as a person's name.
                    const isRawId = u.displayName === u.id;
                    const primary = u.twitchUsername ? `@${u.twitchUsername}` : (isRawId ? 'Unknown user' : u.displayName);
                    const secondary = !isRawId && u.twitchUsername && u.displayName !== u.twitchUsername ? u.displayName : null;
                    return (
                        <div key={u.id} className="wp-msg-row" style={{ alignItems: 'center', minHeight: 52, padding: '6px 16px', boxShadow: u.isOnline ? 'inset 3px 0 0 #07fc03' : 'none' }}>
                            <Avatar photoURL={u.photoURL} username={u.twitchUsername || (isRawId ? undefined : u.displayName)} size={34} />
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 15, fontWeight: 700, color: isRawId ? t.faint : t.text, fontStyle: isRawId ? 'italic' : 'normal', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{primary}</div>
                                {secondary && <div style={{ fontFamily: MONO, fontSize: 12, color: t.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{secondary}</div>}
                            </div>
                            <div style={{ width: 200, flex: 'none' }}>
                                <select className="wp-input" aria-label={`Role of ${primary}`} value={u.role || 'viewer'} onChange={(e) => setRole(u.id, e.target.value)}
                                    style={{ minHeight: 34, cursor: 'pointer', color: TONE[u.role] || t.text, textTransform: 'capitalize' }}>
                                    {ROLES.map(r => <option key={r} value={r} style={{ background: '#151515', color: '#f4f4f2' }}>{r.charAt(0).toUpperCase() + r.slice(1)}</option>)}
                                </select>
                            </div>
                            <span style={{ width: 60, flex: 'none', fontFamily: MONO, fontSize: 12, color: t.faint, fontVariantNumeric: 'tabular-nums' }}>
                                {typeof u.lastSeen?.seconds === 'number' ? new Date(u.lastSeen.seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                            </span>
                            <button type="button" onClick={() => removePermission(u.id)} title="Reset" aria-label="Reset role" style={{ width: 28, height: 28, flex: 'none', display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: t.faint, cursor: 'pointer' }}><Trash2 size={16} strokeWidth={1.8} /></button>
                        </div>
                    );
                })}
            </div>
        </Pane>
    );
}
