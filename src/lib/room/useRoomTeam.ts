import { useMemo, useSyncExternalStore } from "react";
import { subscribeSessionDirectory } from "@/lib/sessionDirectory";
import { roomTeam, type RoomMember } from "./roomPost";

/** A session of the team as the room's view shows it. */
export type TeamMember = Omit<RoomMember, "modifiedAt">;

/** Without the date: one that moved between two reads would never compare equal, and a snapshot that
 *  never does renders forever and takes the app down. */
const snapshot = (workspace: string) => JSON.stringify(roomTeam(workspace).map(({ id, title, working }): TeamMember => ({ id, title, working })));

/** The room's team, kept up to date as sessions start and stop. Its JSON is the snapshot: the list
 *  is made again on every call, and a new object each time would render forever. */
export function useRoomTeam(workspace: string | null): TeamMember[] {
  const json = useSyncExternalStore(subscribeSessionDirectory, () => (workspace ? snapshot(workspace) : "[]"));
  return useMemo(() => JSON.parse(json) as TeamMember[], [json]);
}
