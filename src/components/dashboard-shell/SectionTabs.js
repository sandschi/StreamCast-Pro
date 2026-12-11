'use client';

export const SETTINGS_SECTIONS = [['overlay', 'Overlay'], ['sound', 'Sound and Media'], ['account', 'Account']];

// Sub-tabs at the top of the Settings panel: pills, the active one outlined in green (per the approved board).
export default function SectionTabs({ sections = SETTINGS_SECTIONS, active, onChange }) {
    return (
        <div role="tablist" aria-label="Settings sections" style={{ flex: 'none', display: 'flex', gap: 8, borderBottom: '1px solid #2c2c2c', paddingBottom: 12 }}>
            {sections.map(([id, label]) => {
                const on = active === id;
                return (
                    <button key={id} type="button" role="tab" aria-selected={on} className="wp-pill" onClick={() => onChange(id)}
                        style={{ cursor: 'pointer', font: 'inherit', fontSize: 13, ...(on ? { borderColor: '#07fc03', color: '#07fc03' } : {}) }}>{label}</button>
                );
            })}
        </div>
    );
}
