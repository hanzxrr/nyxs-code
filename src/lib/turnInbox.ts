import type { ImageAttachment } from "@/lib/ai";

export interface InboxMessage {
  id: string;
  text: string;
  images?: ImageAttachment[];
}

export interface TurnInbox {
  take: () => InboxMessage[];
  /** Only what the project's room has for the session (room/roomMail.ts), not what the user queued. */
  takeRoom?: () => InboxMessage[];
  consumed: (items: InboxMessage[]) => void;
  onArrive: (listener: () => void) => () => void;
  onHurry: (listener: () => void) => () => void;
}
