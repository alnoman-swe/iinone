/**
 * What a server action hands back to the form that called it.
 *
 * Actions in this codebase refuse by returning `{ error }` rather than throwing,
 * so a refusal renders as a message beside the button instead of an error page.
 * Annotating the return type explicitly (rather than letting it be inferred)
 * keeps `useActionState` from narrowing to whichever branch happened to be
 * written first.
 */
export type ActionResult = {
  error?: string;
  ok?: boolean;
  /** Id of the thing just created. */
  created?: string;
  /** ISO timestamp of the last successful save, for the "Saved" flag. */
  saved?: string;
};
