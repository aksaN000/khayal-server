// The start of a longer text, cut at a word and marked with an ellipsis, for a note or a list line.
export function excerpt(text: string, max = 60) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : clean.slice(0, max)).replace(/[\s,.;:!?-]+$/, "")}…`;
}
