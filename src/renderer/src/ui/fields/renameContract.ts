/**
 * What a rename in place needs from its owner: the rules for a name, and what
 * happens on commit and close.
 */
export interface RenameContract {
  /**
   * The longest name the file takes; the field stops there and a longer one
   * is refused. Every rename names it, so none can reach main too long.
   */
  readonly maxLength: number;
  /** A rule of its own, such as a name that is taken, before the shared one. */
  readonly validate?: ((value: string) => string | undefined) | undefined;
  readonly onCommit: (name: string) => boolean | Promise<boolean>;
  readonly onClose: () => void;
  /** Keep list shortcuts out of an active name editor. */
  readonly ownKeys?: boolean;
  /** An empty name cancels a rename instead of keeping the field for correction. */
  readonly cancelBlank?: boolean | undefined;
  /** Restores focus when the editor replaces the row itself. */
  readonly onKeyboardClose?: ((name: string) => void) | undefined;
  /** Commits a name equal to the one shown, such as a copy's suggestion. */
  readonly commitsUnchanged?: boolean | undefined;
  /** Keeps the typed name verbatim for a name that is also a disk path. */
  readonly preserveWhitespace?: boolean | undefined;
}
