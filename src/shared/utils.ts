//----------------- ERROR MESSAGES ------------

/** Converts application and transport errors into a message for the current view. */
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The arena could not complete that action.';
}
