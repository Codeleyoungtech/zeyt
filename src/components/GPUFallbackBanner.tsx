import { useEffect, useState } from 'react';
import { useAppStore } from '../lib/store';

export default function GPUFallbackBanner() {
  const useWebGL = useAppStore((s) => s.settings?.useWebGL ?? true);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const dismissed = sessionStorage.getItem('zeyt:gpuBannerDismissed');
      if (dismissed === '1') return;
    } catch (e) {
      // ignore
    }
    // Show banner only when WebGL is disabled (auto-fallback or user disabled it)
    setVisible(!useWebGL);
  }, [useWebGL]);

  if (!visible) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem('zeyt:gpuBannerDismissed', '1');
    } catch (e) {}
    setVisible(false);
  };

  const reenable = () => {
    // Try to re-enable; TerminalRegistry will test again
    updateSettings({ useWebGL: true });
    // hide banner and let detection run; if it fails it will auto-disable again
    dismiss();
  };

  return (
    <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 max-w-[880px] w-[min(95%,880px)] bg-[var(--bg-surface-2)] border border-[var(--border-color)] rounded px-4 py-2 flex items-center gap-4 shadow-md">
      <div className="flex-1 text-[13px] text-[var(--text-primary)]">GPU acceleration (WebGL) is currently disabled because it appeared unreliable on this machine. Using the DOM renderer improves stability on old integrated GPUs.</div>
      <div className="flex gap-2">
        <button onClick={reenable} className="px-3 py-1.5 bg-[var(--brand)] text-white rounded">Try Enable</button>
        <button onClick={dismiss} className="px-3 py-1.5 bg-transparent border border-[var(--border-highlight)] text-[var(--text-primary)] rounded">Dismiss</button>
      </div>
    </div>
  );
}
