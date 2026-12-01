import { Screen } from '../components/Screen';
import { AssistantPanel } from '../features/AssistantPanel';

export default function AssistantRoute() {
  return (
    <Screen title="Kaynaklı asistan" titleEn="Assistant">
      <AssistantPanel />
    </Screen>
  );
}
