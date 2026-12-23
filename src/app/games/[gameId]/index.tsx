import { useLocalSearchParams } from 'expo-router';

import { GAME_DETAIL_TABS, GameDetail } from '@/ui/GameDetail';

export default function GameDetailScreen() {
  const { gameId, finished, tab } = useLocalSearchParams<{ gameId: string; finished?: string; tab?: string }>();
  return (
    <GameDetail
      gameId={gameId}
      justFinished={finished === '1'}
      initialTab={GAME_DETAIL_TABS.find((t) => t === tab)}
    />
  );
}
