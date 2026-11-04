import { useCallback, useEffect, useRef, useState } from 'react';

// 일정 간격으로 load()를 다시 부름
// - 탭이 백그라운드면 건너뛰고, 다시 보이면 바로 새로고침 (안 보는 탭이 API를 계속 부르지 않게)
// - 이전 요청이 끝나기 전에는 겹쳐 부르지 않음
export default function usePolling(load, intervalMs) {
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const loadRef = useRef(load);
  const busy = useRef(false);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      await loadRef.current();
      setUpdatedAt(new Date());
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    if (!intervalMs) return undefined;
    const tick = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh, intervalMs]);

  return { updatedAt, loading, refresh };
}
