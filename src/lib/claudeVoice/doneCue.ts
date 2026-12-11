/**
 * The "finished" chime of a turn said in a voice call. The turn ends when its text is written, but
 * Claude's voice is still reading it then, so the chime sounded mid-sentence as if the call were
 * over. The call keeps it until the voice has said everything and no newer question is waiting.
 */
export class DoneCue {
  private alert: (() => void) | null = null;

  /** The turn ended: its chime waits for the voice. */
  hold(alert: () => void): void {
    this.alert = alert;
  }

  /** The user said something new: that turn's own end will chime. */
  drop(): void {
    this.alert = null;
  }

  /** Each tick of the call: chimes once nothing is being said and no reply is awaited. */
  tick({ speaking, awaiting }: { speaking: boolean; awaiting: boolean }): void {
    if (!this.alert || speaking || awaiting) return;
    this.flush();
  }

  /** The call ended: a turn that finished still says so. */
  flush(): void {
    const alert = this.alert;
    this.alert = null;
    alert?.();
  }
}
