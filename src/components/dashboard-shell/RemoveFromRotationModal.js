'use client';

import { useEffect } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

// Same one-off overlay pattern as DeleteAccountModal.js, lighter weight: removing someone from the rotation is not
// as destructive as deleting an account, so no type-to-confirm step, just a clear warning of what is about to happen
// (including their queued songs, which get removed too).
export default function RemoveFromRotationModal({ t, open, name, queuedCount, onCancel, onConfirm }) {
    // Escape cancels, like clicking outside the dialog.
    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, onCancel]);

    if (!open) return null;

    return (
        <div
            role="dialog" aria-modal="true" aria-label="Remove from rotation"
            onClick={onCancel}
            style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,.75)' }}
        >
            <div className="wp-card wp-card-dialog" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, padding: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <span style={{ color: t.danger, display: 'inline-flex' }}><AlertTriangle size={20} strokeWidth={1.8} aria-hidden="true" /></span>
                    <h2 className="font-display" style={{ margin: 0, fontSize: 24, lineHeight: '28px' }}>Remove from rotation</h2>
                    <span style={{ flex: 1 }} />
                    <button type="button" onClick={onCancel} aria-label="Close" style={{ appearance: 'none', background: 'transparent', border: 0, color: t.faint, cursor: 'pointer', display: 'inline-flex' }}>
                        <X size={18} />
                    </button>
                </div>

                <p style={{ fontSize: 14, color: t.dim, margin: '0 0 18px' }}>
                    Remove <strong style={{ color: t.text }}>{name}</strong> from the rotation?
                    {queuedCount > 0 && (
                        <> Their {queuedCount} queued song{queuedCount === 1 ? '' : 's'} will also be removed{queuedCount === 1 ? '' : ' (including duets)'}.</>
                    )}
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16 }}>
                    <button type="button" className="wp-btn wp-btn-ghost wp-btn-sm" onClick={onCancel}>Cancel</button>
                    <button type="button" className="wp-btn wp-btn-danger wp-btn-sm" onClick={onConfirm}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Trash2 size={14} aria-hidden="true" />Remove</span>
                    </button>
                </div>
            </div>
        </div>
    );
}
