"use client";

import { NotificationsList } from "@/components/features/NotificationsList";
import type { NotificationItemDTO } from "@/components/features/types";

interface NotificationsViewProps {
  initialItems: NotificationItemDTO[];
  initialUnreadCount: number;
}

export function NotificationsView({ initialItems, initialUnreadCount }: NotificationsViewProps) {
  return (
    <main className="w-full min-h-[calc(100dvh-3rem)] sm:min-h-dvh">
      <NotificationsList
        initialItems={initialItems}
        initialUnreadCount={initialUnreadCount}
        showPageHeader
      />
    </main>
  );
}
