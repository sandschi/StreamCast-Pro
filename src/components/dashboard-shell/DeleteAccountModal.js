'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';

// A one-off overlay dialog rather than the shared ui/Modal.js - that one is
// styled for the older CSS-variable-based UI (see ChangelogModal.js); this
// needs to match the t/d-themed dashboard-shell it lives in instead.
// `preview` (master admin, Beta only): shows the dialog for review. Nothing can be deleted: the confirm button is
// disabled and handleDelete refuses to run.
export default function DeleteAccountModal({ t, open, onClose, preview = false }) {
    const { user, userData, logout } = useAuth();
    const router = useRouter();
    const [confirmText, setConfirmText] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState(null);

    // Escape closes the dialog, except while the deletion request is running.
    useEffect(() => {
        if (!open || deleting) return;
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, deleting, onClose]);

    if (!open) return null;

    const expected = (userData?.twitch_username || user?.user_metadata?.name || '').trim();
    const matches = expected.length > 0 && confirmText.trim().toLowerCase() === expected.toLowerCase();

    const handleDelete = async () => {
        if (preview || !matches || deleting || !user) return;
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
<h2 className="font-display" style={{ margin: 0, fontSize: 26, lineHeight: '30px', color: t.danger }}>Delete account</h2>
                    <span style={{ flex: 1 }} />
                    <button type="button" onClick={deleting ? undefined : onClose} disabled={deleting} aria-label="Close" style={{ appearance: 'none', background: 'transparent', border: 0, color: t.faint, cursor: deleting ? 'default' : 'pointer', display: 'inline-flex' }}>
                        <X size={18} />
                    </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                        <p style={{ fontSize: 14, color: t.text, margin: '0 0 8px' }}>
                            Your Twitch access is revoked and all your data (settings, history, roles) is deleted. This cannot be undone. There is no backup to restore from.
                        </p>
                        <p style={{ fontSize: 13, color: t.dim, margin: '0 0 6px' }}>Specifically, right now:</p>
                        <ul style={{ margin: 0, paddingLeft: 18, listStyle: 'disc', display: 'flex', flexDirection: 'column', gap: 6 }}>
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

                    {preview && <p role="status" className="wp-msg wp-msg-note" style={{ margin: 0 }}><strong>Preview</strong>: this only shows the dialog. Delete forever is disabled and nothing is deleted.</p>}
                    {error && <p role="alert" className="wp-msg wp-msg-error" style={{ margin: 0 }}>{error}</p>}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16 }}>
                        <button type="button" className="wp-btn wp-btn-ghost wp-btn-sm" onClick={onClose} disabled={deleting}>Cancel</button>
                        <button type="button" className="wp-btn wp-btn-danger wp-btn-sm" onClick={handleDelete} disabled={preview || !matches || deleting}>
                            {deleting ? 'Deleting…' : 'Delete forever'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
