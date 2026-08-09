import { useState } from 'react';
import { CreateOrJoin, type ActiveList } from './components/CreateOrJoin';
import { ListView } from './components/ListView';

export function App() {
  const [activeList, setActiveList] = useState<ActiveList | null>(null);

  if (!activeList) {
    return <CreateOrJoin onActivate={setActiveList} />;
  }
  return <ListView list={activeList} onDeleted={() => setActiveList(null)} />;
}
