import { Maximize, Minimize } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';

type InterviewBattery = EventTarget & {
  readonly charging: boolean;
  readonly level: number;
};

export function useInterviewBattery() {
  const [status, setStatus] = useState<'unknown' | 'low' | 'okay' | 'unavailable'>('unknown');

  useEffect(() => {
    const device = navigator as Navigator & { getBattery?: () => Promise<InterviewBattery> };
    if (!device.getBattery) {
      setStatus('unavailable');
      return;
    }

    let disposed = false;
    let battery: InterviewBattery | undefined;
    function updateStatus() {
      if (battery) setStatus(!battery.charging && battery.level <= 0.2 ? 'low' : 'okay');
    }

    void device.getBattery().then((manager) => {
      if (disposed) return;
      battery = manager;
      battery.addEventListener('levelchange', updateStatus);
      battery.addEventListener('chargingchange', updateStatus);
      updateStatus();
    }).catch(() => {
      if (!disposed) setStatus('unavailable');
    });

    return () => {
      disposed = true;
      battery?.removeEventListener('levelchange', updateStatus);
      battery?.removeEventListener('chargingchange', updateStatus);
    };
  }, []);

  return status;
}

export function useInterviewWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;

    let disposed = false;
    let pending = false;
    let lock: WakeLockSentinel | undefined;

    async function keepScreenAwake() {
      if (disposed || pending || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      pending = true;
      try {
        const requested = await navigator.wakeLock.request('screen');
        if (disposed || document.visibilityState !== 'visible') {
          await requested.release();
        } else {
          lock = requested;
        }
      } catch {
        // The browser may refuse a wake lock in power-saving mode.
      } finally {
        pending = false;
      }
    }

    void keepScreenAwake();
    document.addEventListener('visibilitychange', keepScreenAwake);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', keepScreenAwake);
      if (lock && !lock.released) void lock.release().catch(() => undefined);
    };
  }, [active]);
}

export function InterviewFullscreen({ targetRef }: { targetRef: RefObject<HTMLDivElement | null> }) {
  const [available, setAvailable] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const target = targetRef.current;
    if (!target || !document.fullscreenEnabled || typeof target.requestFullscreen !== 'function') return;
    setAvailable(true);
    function syncFullscreen() {
      setFullscreen(document.fullscreenElement === target);
      setFailed(false);
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      if (document.fullscreenElement === target) void document.exitFullscreen().catch(() => undefined);
    };
  }, [targetRef]);

  async function toggleFullscreen() {
    const target = targetRef.current;
    if (!target) return;
    setFailed(false);
    try {
      if (document.fullscreenElement === target) await document.exitFullscreen();
      else await target.requestFullscreen();
    } catch {
      setFailed(true);
    }
  }

  if (!available) return null;
  return (
    <div className="interview-fullscreen-control">
      {failed && <span role="status">Couldn’t change fullscreen mode.</span>}
      <button type="button" className="btn-secondary" onClick={() => { void toggleFullscreen(); }}>
        {fullscreen ? <Minimize size={14} aria-hidden="true" /> : <Maximize size={14} aria-hidden="true" />}
        {fullscreen ? 'Exit full screen' : 'Full screen'}
      </button>
    </div>
  );
}
