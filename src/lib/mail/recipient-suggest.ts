// Decides whether Tab or Enter may fill in the highlighted recipient suggestion.
// Filling in an address the person never typed sends mail to the wrong person,
// so the suggestion has to belong to what is in the field right now.

interface SuggestionLike {
  email: string;
  name: string;
  members?: string[];
}

const COMPLETE_ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>.]{2,}$/;

export function mayAcceptSuggestion(token: string, suggestion: SuggestionLike, choseWithArrows: boolean): boolean {
  if (choseWithArrows) return true;
  const typed = token.trim().toLowerCase();
  if (!typed || COMPLETE_ADDRESS.test(typed)) return false;
  return [suggestion.email, suggestion.name, ...(suggestion.members || [])].some((v) =>
    (v || "").toLowerCase().includes(typed)
  );
}
