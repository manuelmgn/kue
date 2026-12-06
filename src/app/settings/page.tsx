import { SettingsView } from "@/components/features/SettingsView";
import { requirePageUser } from "@/server/auth/dal";
import { getCachedUnreadNotificationCount } from "@/server/services/cached-queries";
import { getOwnAccountProfileAndPrivacy } from "@/server/services/profile";
import { getUserPushStatus } from "@/server/services/push";
import versionInfo from "../../../version.json";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("/settings");
  const [accountData, unreadCount, pushStatus] = await Promise.all([
    getOwnAccountProfileAndPrivacy(user.id),
    getCachedUnreadNotificationCount(user.id),
    getUserPushStatus(user.id),
  ]);

  return (
    <SettingsView
      currentUser={user}
      initialProfile={accountData.profile}
      initialPrivacy={accountData.privacy}
      initialPushStatus={pushStatus}
      unreadNotificationsCount={unreadCount}
      appVersion={versionInfo.version}
    />
  );
}
