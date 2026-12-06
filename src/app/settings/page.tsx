import { SettingsView } from "@/components/features/SettingsView";
import { requirePageUser } from "@/server/auth/dal";
import { getCachedUnreadNotificationCount } from "@/server/services/cached-queries";
import { getOwnAccountProfileAndPrivacy } from "@/server/services/profile";
import packageJson from "../../../package.json";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("/settings");
  const [accountData, unreadCount] = await Promise.all([
    getOwnAccountProfileAndPrivacy(user.id),
    getCachedUnreadNotificationCount(user.id),
  ]);

  return (
    <SettingsView
      currentUser={user}
      initialProfile={accountData.profile}
      initialPrivacy={accountData.privacy}
      unreadNotificationsCount={unreadCount}
      appVersion={packageJson.version}
    />
  );
}
