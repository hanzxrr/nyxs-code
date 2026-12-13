import { useMemo, useSyncExternalStore } from "react";
import { subscribeSessionDirectory } from "@/lib/sessionDirectory";
import { roomTeam, type RoomMember } from "./roomPost";

/** The room's team, kept up to date as sessions start and stop. Its JSON is the snapshot: the list
 *  is made again on every call, and a new object each time would render forever. */
export function useRoomTeam(workspace: string | null): RoomMember[] {
  const json = useSyncExternalStore(subscribeSessionDirectory, () => (workspace ? JSON.stringify(roomTeam(workspace)) : "[]"));
  return useMemo(() => JSON.parse(json) as RoomMember[], [json]);
}
