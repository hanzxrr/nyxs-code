import { userInitials, type AuthUser } from "@/lib/auth";
import { chosenAvatarUrl, useChosenAvatar } from "@/lib/userAvatar";
import { cn } from "@/lib/utils";

/** The user's picture: the avatar or photo chosen in Settings › Account, else the account's own
 *  picture, else the initials (or `fallback`) on the accent colour. */
export function UserAvatar({ user, className, fallback = "?" }: { user: AuthUser | null; className?: string; fallback?: string }) {
  const chosen = chosenAvatarUrl(useChosenAvatar());
  const src = chosen ?? user?.picture;
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={cn("shrink-0 rounded-full object-cover", className)}
        referrerPolicy="no-referrer"
        draggable={false}
      />
    );
  }
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-[450] text-white", className)}>
      {user ? userInitials(user) : fallback}
    </span>
  );
}
