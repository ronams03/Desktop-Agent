import { AgentDeskProvider } from "@/lib/client/store";
import Desktop from "@/components/desktop";

export default function Page() {
  return (
    <AgentDeskProvider>
      <Desktop />
    </AgentDeskProvider>
  );
}
