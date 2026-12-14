import { createContext } from "react";
import type { SearchLink } from "@/lib/searchLinks";

/** The pages the reply around used, for its citations: their titles, and how to mark in the open
 *  list the ones a citation is about. */
export const ReplySourcesContext = createContext<{ sources: SearchLink[]; mark: (urls: string[]) => void }>({ sources: [], mark: () => {} });
