interface OnboardingModalProps {
  onClose: () => void;
}

export function OnboardingModal({ onClose }: OnboardingModalProps) {
  function dismiss() {
    try { localStorage.setItem('plantpad_onboarded', '1'); } catch {}
    onClose();
  }

  const features = [
    {
      icon: '✏️',
      title: 'PlantUML Editor',
      desc: 'Write PlantUML diagrams with syntax highlighting, autocomplete, and live preview.',
    },
    {
      icon: '📁',
      title: 'Projects & Files',
      desc: 'Organise diagrams into projects and folders. Switch projects from the sidebar header.',
    },
    {
      icon: '👥',
      title: 'Collaboration',
      desc: 'Invite teammates to your project as viewers or editors from the project switcher.',
    },
    {
      icon: '⬇️',
      title: 'Export',
      desc: 'Export diagrams as SVG, PNG, PDF, or LaTeX. Press Ctrl+E or use File → Export.',
    },
    {
      icon: '⚡',
      title: 'Keyboard Shortcuts',
      desc: 'Ctrl+S save, Ctrl+N new file, Ctrl+K command palette, Ctrl+B toggle sidebar.',
    },
    {
      icon: '🌱',
      title: 'Planty AI',
      desc: 'Ask Planty to generate or explain diagrams. Toggle with Ctrl+P (if enabled by admin).',
    },
  ];

  return (
    <div className="scrim" onMouseDown={dismiss} style={{ zIndex: 400 }}>
      <div className="modal onboarding-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="modal-hdr">
          <div className="ttl">Welcome to PlantPad 👋</div>
          <button className="modal-close" onClick={dismiss}>×</button>
        </div>
        <p className="onboarding-subtitle">
          A self-hosted PlantUML diagram editor. Here's what you can do:
        </p>
        <div className="onboarding-grid">
          {features.map(f => (
            <div key={f.title} className="onboarding-card">
              <span className="onboarding-icon">{f.icon}</span>
              <div>
                <div className="onboarding-card-title">{f.title}</div>
                <div className="onboarding-card-desc">{f.desc}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn solid" onClick={dismiss}>Got it, let's go!</button>
        </div>
      </div>
    </div>
  );
}
