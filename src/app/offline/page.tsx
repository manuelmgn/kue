import { OfflineFallbackView } from "@/components/features/OfflineFallbackView";

export const dynamic = "force-static";

export default function OfflinePage() {
  return <OfflineFallbackView />;
}
