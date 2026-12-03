/** A press the user made with the mouse or the keyboard. One a script makes isn't trusted, and
 *  no script can make one that is. */
export const isUserPress = (e: { nativeEvent: Event }): boolean => e.nativeEvent.isTrusted;
