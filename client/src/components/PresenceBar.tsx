import { useEffect, useState } from 'react';
import type { Awareness } from 'y-protocols/awareness.js';

export function PresenceBar({ awareness }: { awareness: Awareness }) {
  const [nicknames, setNicknames] = useState<string[]>([]);

  useEffect(() => {
    const refresh = () => {
      const states = Array.from(awareness.getStates().values()) as Array<{ nickname?: string }>;
      setNicknames(states.map((state) => state.nickname).filter((name): name is string => Boolean(name)));
    };
    awareness.on('change', refresh);
    refresh();
    return () => awareness.off('change', refresh);
  }, [awareness]);

  return (
    <div>
      <strong>Online:</strong> {nicknames.length > 0 ? nicknames.join(', ') : 'just you'}
    </div>
  );
}
