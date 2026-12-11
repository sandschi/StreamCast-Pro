'use client';

export const SETTINGS_SECTIONS = [['overlay', 'Overlay'], ['sound', 'Sound and media'], ['account', 'Account']];

// Sub-tabs of the Settings page: same slanted tab language as the main menu, above the work area.
export default function SectionTabs({ sections = SETTINGS_SECTIONS, active, onChange }) {
    return (
        <div className="wp-tabs" role="tablist" aria-label="Settings sections" style={{ flex: 'none', height: 'auto' }}>
            {sections.map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={active === id} aria-current={active === id ? 'page' : undefined}
                    className="wp-nav-link" onClick={() => onChange(id)}>{label}</button>
            ))}
        </div>
    );
}
