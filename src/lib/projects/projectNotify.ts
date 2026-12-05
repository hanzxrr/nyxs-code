import type { NotificationKind } from "@/lib/notificationPrefs";
import { projectRoleOf } from "./projectDirectory";
import { projectById } from "./projectStore";

/** Whether a notification of `kind` from this session reaches the user under its project's
 *  setting (the Projects page's Notifications menu). Sessions outside a project always pass.
 *  "Needs you" is a question or a permission request: `codePermissionRequests`. */
export function projectAllowsNotification(chatId: string | undefined, kind: NotificationKind): boolean {
  const role = projectRoleOf(chatId);
  if (!role) return true;
  const level = projectById(role.projectId)?.notify ?? "coordinator";
  const needsYou = kind === "codePermissionRequests";
  if (level === "all") return true;
  if (level === "none") return false;
  if (level === "needsYou") return needsYou;
  return role.role === "coordinator" || needsYou;
}
