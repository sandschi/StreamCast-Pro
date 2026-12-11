'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

// A one-off overlay dialog rather than the shared ui/Modal.js - that one is
// styled for the older CSS-variable-based UI (see ChangelogModal.js); this
// needs to match the t/d-themed dashboard-shell it lives in instead.
export default function DeleteAccountModal({ t, open, onClose }) {
    const { user, userData, logout } = useAuth();
    const router = useRouter();
    const [confirmText, setConfirmText] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState(null);

    if (!open) return null;

    const expected = (userData?.twitch_username || user?.user_metadata?.name || '').trim();
    const matches = expected.length > 0 && confirmText.trim().toLowerCase() === expected.toLowerCase();

    const handleDelete = async () => {
        if (!matches || deleting || !user) return;
        setDeleting(true);
        setError(null);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            const res = await fetch('/api/delete-account', {
                method: 'POST',
                headers: { Authorization: `Bearer ${session?.access_token}` },
            });
            const json = await res.json();
            if (!res.ok || !json.success) {
                throw new Error(json.error || 'Deletion failed.');
            }
            await logout();
            router.push('/');
        } catch (e) {
            setError(e.message || 'Something went wrong. Your account has not been deleted.');
            setDeleting(false);
        }
    };

    return (
        <div
            role="dialog" aria-modal="true" aria-label="Delete your account"
            onClick={deleting ? undefined : onClose}
            style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,.75)' }}
        >
            <div
                className="wp-card wp-card-dialog"
                onClick={(e) => e.stopPropagation()}
                style={{ width: '100%', maxWidth: 520, maxHeight: '85vh', overflowY: 'auto', padding: 24 }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <span style={{ color: t.danger, display: 'inline-flex' }}><AlertTriangle size={20} strokeWidth={1.8} aria-hidden="true" /></span>
                    <h2 className="font-display" style={{ margin: 0, fontSize: 24, lineHeight: '28px' }}>Delete your account</h2>
                    <span style={{ flex: 1 }} />
                    <button type="button" onClick={deleting ? undefined : onClose} disabled={deleting} aria-label="Close" style={{ appearance: 'none', background: 'transparent', border: 0, color: t.faint, cursor: deleting ? 'default' : 'pointer', display: 'inline-flex' }}>
                        <X size={18} />
                    </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                        <p style={{ fontSize: 14, color: t.text, margin: '0 0 8px' }}>
                            This permanently deletes your WidgetPunk account. Specifically, right now:
                        </p>
                        <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {[
                                'Your account and stored access token are deleted immediately, and we tell Twitch to revoke this app’s authorization on your account too — it won’t just quietly reconnect if you sign in again.',
                                'Your overlay settings, chat message history, and KaraFun queue/request data are permanently erased.',
                                'Any name, photo, or role entry left on other broadcasters’ channels from moderating or appearing there is cleaned up too — not just your own account.',
                                'Moderator or viewer access you were given on other broadcasters’ channels stops working — you won’t be able to sign back in to use it.',
                                'Your username becomes available for someone else to claim.',
                            ].map((line, i) => (
                                <li key={i} style={{ fontSize: 14, color: t.dim, lineHeight: 1.5 }}>{line}</li>
                            ))}
                        </ul>
                    </div>

                    <p role="alert" className="wp-msg wp-msg-error" style={{ margin: 0, fontWeight: 700 }}>
                        This cannot be undone. There is no backup to restore from — once you confirm, this data is gone for good.
                    </p>

                    <label className="wp-field">
                        <span className="wp-label">
                            {expected ? <>Type <strong style={{ color: t.text }}>{expected}</strong> to confirm</> : 'Type your username to confirm'}
                        </span>
                        <input
                            className="wp-input"
                            type="text"
                            value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value)}
                            disabled={deleting}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder={expected}
                            style={{ fontFamily: 'var(--font-mono)' }}
                        />
                    </label>

                    {error && <p role="alert" className="wp-msg wp-msg-error" style={{ margin: 0 }}>{error}</p>}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16 }}>
                        <button type="button" className="wp-btn wp-btn-ghost wp-btn-sm" onClick={onClose} disabled={deleting}>Cancel</button>
                        <button type="button" className="wp-btn wp-btn-danger wp-btn-sm" onClick={handleDelete} disabled={!matches || deleting}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Trash2 size={14} aria-hidden="true" />{deleting ? 'Deleting…' : 'Delete my account'}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
