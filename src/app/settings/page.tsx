import { SettingsView } from "@/components/features/SettingsView";
import { requirePageUser } from "@/server/auth/dal";
import { getCachedUnreadNotificationCount } from "@/server/services/cached-queries";
import { countOpenFeedback, listOwnFeedback } from "@/server/services/feedback";
import { getOwnAccountProfileAndPrivacy } from "@/server/services/profile";
import { getUserPushStatus } from "@/server/services/push";
import versionInfo from "../../../version.json";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requirePageUser("/settings");
  const isAdmin = user.role === "ADMIN";
  const [accountData, unreadCount, pushStatus, ownFeedback, openFeedbackCount] = await Promise.all([
    getOwnAccountProfileAndPrivacy(user.id),
    getCachedUnreadNotificationCount(user.id),
    getUserPushStatus(user.id),
    isAdmin ? Promise.resolve([]) : listOwnFeedback(user.id),
    isAdmin ? countOpenFeedback() : Promise.resolve(0),
  ]);

  return (
    <SettingsView
      currentUser={user}
      initialProfile={accountData.profile}
      initialPrivacy={accountData.privacy}
      initialPushStatus={pushStatus}
      initialFeedback={ownFeedback}
      openFeedbackCount={openFeedbackCount}
      unreadNotificationsCount={unreadCount}
      appVersion={versionInfo.version}
    />
  );
}
